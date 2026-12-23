// POST /api/push/relay : le serveur d'un ami, qui héberge un calendrier partagé, demande de prévenir un appareil d'ici.
// Le jeton (créé par relay-open) désigne l'appareil ; 410 : il n'existe plus, l'autre serveur l'oublie.
import { handle, json, readJson, sendPush } from '../push.js';
import { getStore } from '../store.js';
import { CALENDAR_TTL, HEX, relayKey } from '../calendarNotify.js';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export const POST = handle(async (req) => {
  const data = (await readJson(req, 5_000)) as Record<string, unknown> | null;
  if (typeof data?.token !== 'string' || !HEX.test(data.token) || !text(data.title, 1)) return json({ error: 'Requête invalide' }, 400);
  const store = getStore();
  const link = await store.kvGet<{ sub: string }>(relayKey(data.token));
  const subscription = link && (await store.getSubscription(link.sub));
  if (!link || !subscription) return json({ error: 'Appareil inconnu' }, 410);
  const url = text(data.url, 200);
  const result = await sendPush(subscription, {
    title: text(data.title, 60), body: text(data.body, 500), tag: text(data.tag, 100) || undefined,
    url: /^\/[^/\\]/.test(url) ? url : '/', ttl: CALENDAR_TTL, // lien interne à l'app uniquement
  });
  if (result === 'gone') {
    await store.deleteSubscription(link.sub);
    await store.kvDel(relayKey(data.token));
    return json({ error: 'Appareil inconnu' }, 410);
  }
  return result === 'ok' ? json({ ok: true }) : json({ error: 'Envoi impossible' }, 502);
});
