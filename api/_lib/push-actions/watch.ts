// POST /api/push/watch : un appareil choisit les notifications qu'il veut pour un calendrier partagé hébergé ici.
// Corps : { items: [{ code, device, member, types, tz, subscription } | { …, server, token }] } ; types vide : on arrête.
// `subscription` : appareil abonné à ce serveur. `server` + `token` : appareil d'un ami, prévenu par son propre serveur.
import { handle, json, parseSubscription, readJson, subscriptionId } from '../push.js';
import { getStore } from '../store.js';
import { spaceId } from '../space.js';
import { open } from '../cors.js';
import { HEX, MAX_WATCHERS, TYPES, readKey, relayOrigin, validZone, watchersKey, type Watcher } from '../calendarNotify.js';

export const POST = async (req: Request) => open(await run(req));

const run = handle(async (req) => {
  const data = (await readJson(req, 60_000)) as { items?: unknown } | null;
  if (!Array.isArray(data?.items) || data.items.length > 20) return json({ error: 'Requête invalide' }, 400);
  const store = getStore();
  for (const item of data.items as (Record<string, unknown> | null)[]) {
    const { code, device, member, types, tz } = item ?? {};
    if (typeof code !== 'string' || !/^CAL[A-Z0-9]{20}$/.test(code) || typeof device !== 'string' || !HEX.test(device) || !Array.isArray(types)) {
      return json({ error: 'Requête invalide' }, 400);
    }
    const space = spaceId(code);
    const wanted = TYPES.filter(t => types.includes(t));
    if (!wanted.length) {
      await store.hashDel(watchersKey(space), [device]);
      await store.hashDel(readKey(space), [device]);
      continue;
    }
    if (typeof member !== 'string' || !HEX.test(member)) return json({ error: 'Requête invalide' }, 400);
    let target: Watcher['target'];
    if (item!.server !== undefined) {
      const server = relayOrigin(item!.server);
      if (!server || typeof item!.token !== 'string' || !HEX.test(item!.token)) return json({ error: 'Serveur invalide' }, 400);
      target = { server, token: item!.token };
    } else {
      const subscription = parseSubscription(item!.subscription);
      if (!subscription) return json({ error: 'Abonnement invalide' }, 400);
      const sub = subscriptionId(subscription.endpoint);
      await store.saveSubscription(sub, subscription);
      target = { sub };
    }
    if (await store.hashCount(watchersKey(space)) >= MAX_WATCHERS) return json({ error: 'Trop d’appareils sur ce calendrier' }, 413);
    const now = Date.now();
    const watcher: Watcher = { member, types: wanted, tz: validZone(tz), at: now, target };
    await store.hashSet(watchersKey(space), { [device]: watcher });
    await store.hashSet(readKey(space), { [device]: now }); // l'app vient de tout lire : rien à annoncer d'avant
  }
  return json({ ok: true });
});
