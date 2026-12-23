// GET /api/push/public-key : clé publique VAPID nécessaire pour s'abonner côté navigateur
import { getVapidKeys, handle, json } from '../push.js';

export const GET = handle(async () => {
  const { publicKey } = await getVapidKeys();
  return json({ publicKey });
});
