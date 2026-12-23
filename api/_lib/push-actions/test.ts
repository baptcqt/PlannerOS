// POST /api/push/test : envoie immédiatement une notification de test à l'appareil
import { handle, json, parseSubscription, readJson, sendPush } from '../push.js';

export const POST = handle(async (req) => {
  const data = (await readJson(req)) as { subscription?: unknown } | null;
  const subscription = parseSubscription(data?.subscription);
  if (!subscription) return json({ error: 'Requête invalide' }, 400);

  const result = await sendPush(subscription, {
    title: 'Notifications activées ✅',
    body: 'Tu recevras tes rappels même app fermée.',
    tag: 'planneros-test',
  });
  if (result !== 'ok') return json({ error: `Envoi impossible (${result})` }, 502);
  return json({ ok: true });
});
