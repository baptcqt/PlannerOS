// POST /api/push/unsubscribe : supprime l'abonnement et les rappels d'un appareil
import { handle, json, readJson, subscriptionId } from '../push.js';
import { getStore } from '../store.js';

export const POST = handle(async (req) => {
  const data = (await readJson(req)) as { endpoint?: unknown } | null;
  if (typeof data?.endpoint !== 'string') return json({ error: 'Requête invalide' }, 400);
  await getStore().deleteSubscription(subscriptionId(data.endpoint));
  return json({ ok: true });
});
