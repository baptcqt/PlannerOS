// /api/push/<action> : une seule fonction Vercel pour toutes les notifications (limite Hobby : 12 fonctions).
// Les adresses n'ont pas changé, y compris /api/push/send-reminders appelée par cron-job.org.
import { json } from '../_lib/push.js';
import * as publicKey from '../_lib/push-actions/public-key.js';
import * as sendReminders from '../_lib/push-actions/send-reminders.js';
import * as sync from '../_lib/push-actions/sync.js';
import * as test from '../_lib/push-actions/test.js';
import * as unsubscribe from '../_lib/push-actions/unsubscribe.js';

type Handler = (req: Request) => Promise<Response>;
const ACTIONS = new Map<string, { GET?: Handler; POST?: Handler }>([
  ['public-key', publicKey],
  ['send-reminders', sendReminders],
  ['sync', sync],
  ['test', test],
  ['unsubscribe', unsubscribe],
]);

async function route(req: Request, method: 'GET' | 'POST'): Promise<Response> {
  const name = new URL(req.url).pathname.replace(/\/+$/, '').split('/').pop() ?? '';
  const action = ACTIONS.get(name);
  if (!action) return json({ error: 'Action inconnue' }, 404);
  const handler = action[method];
  return handler ? handler(req) : json({ error: 'Méthode non autorisée' }, 405);
}

export const GET = (req: Request) => route(req, 'GET');
export const POST = (req: Request) => route(req, 'POST');
