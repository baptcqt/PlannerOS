// POST /api/hevy/webhook — appelé par Hevy quand une séance est enregistrée.
// Le jeton (Authorization) identifie l'espace ; on récupère alors les nouveautés.
import { handle, json } from '../_lib/push.js';
import { pull, spaceForToken } from '../_lib/hevy.js';

export const POST = handle(async (req) => {
  const auth = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!auth) return json({ error: 'unauthorized' }, 401);
  const space = await spaceForToken(auth);
  if (!space) return json({ error: 'unknown' }, 401);
  // Hevy attend une réponse rapide : on ne bloque pas au-delà de quelques secondes
  await Promise.race([pull(space).catch(() => undefined), new Promise(r => setTimeout(r, 4000))]);
  return json({ ok: true });
});
