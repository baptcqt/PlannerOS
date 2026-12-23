// GET /api/push/send-reminders : envoie les rappels arrivés à échéance.
// À appeler chaque minute par un service de cron externe (cron-job.org) :
// le cron de Vercel gratuit ne tourne qu'une fois par jour.
// Sans risque si appelé plus souvent : seuls les rappels dus partent, une fois.
import { handle, json, sendPush, subscriptionId } from '../push.js';
import { getStore } from '../store.js';
import { flushCalendars } from '../calendarNotify.js';

// Un rappel en retard de plus de 15 min (panne, cron arrêté) n'est plus utile
const MAX_LATENESS_MS = 15 * 60_000;

async function run(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const url = new URL(req.url);
    const provided = url.searchParams.get('key') ?? req.headers.get('authorization')?.replace(/^Bearer /, '');
    if (provided !== secret) return json({ error: 'Non autorisé' }, 401);
  }

  const store = getStore();
  const now = Date.now();
  const due = await store.claimDue(now, 200);
  let sent = 0;
  let skipped = 0;
  const goneSubs = new Set<string>();

  for (const { subId, subscription, reminder } of due) {
    if (!subscription || !reminder || goneSubs.has(subId)) {
      skipped++;
      continue;
    }
    if (now - reminder.fireAt > MAX_LATENESS_MS) {
      skipped++;
      continue;
    }
    const result = await sendPush(subscription, {
      title: reminder.title,
      body: reminder.body,
      tag: reminder.id,
      url: reminder.url ?? '/',
    });
    if (result === 'ok') sent++;
    if (result === 'gone') {
      goneSubs.add(subId);
      await store.deleteSubscription(subscriptionId(subscription.endpoint));
    }
  }

  // Calendriers partagés : une panne ici ne doit jamais bloquer les rappels
  const calendars = await flushCalendars(now).catch(err => { console.error('Notifications de calendriers', err); return -1; });

  return json({ ok: true, calendars, due: due.length, sent, skipped, removedSubscriptions: goneSubs.size });
}

export const GET = handle(run);
export const POST = handle(run);
