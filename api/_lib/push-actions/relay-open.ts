// POST /api/push/relay-open : autorise les serveurs d'amis à prévenir cet appareil, un jeton secret par calendrier.
// Corps : { subscription, tokens, remove }
import { handle, json, parseSubscription, readJson, subscriptionId } from '../push.js';
import { getStore } from '../store.js';
import { HEX, relayKey } from '../calendarNotify.js';

const tokens = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string' && HEX.test(t)).slice(0, 20) : []);

export const POST = handle(async (req) => {
  const data = (await readJson(req, 20_000)) as { subscription?: unknown; tokens?: unknown; remove?: unknown } | null;
  const store = getStore();
  for (const t of tokens(data?.remove)) await store.kvDel(relayKey(t));
  const add = tokens(data?.tokens);
  if (add.length) {
    const subscription = parseSubscription(data?.subscription);
    if (!subscription) return json({ error: 'Abonnement invalide' }, 400);
    const sub = subscriptionId(subscription.endpoint);
    await store.saveSubscription(sub, subscription);
    for (const t of add) await store.kvSet(relayKey(t), { sub });
  }
  return json({ ok: true });
});
