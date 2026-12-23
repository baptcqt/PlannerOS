// POST /api/push/sync : enregistre l'abonnement push d'un appareil et remplace
// la liste de ses rappels à venir (l'app la renvoie à chaque modification).
import { handle, json, parseSubscription, readJson, subscriptionId } from '../push.js';
import { getStore, type StoredReminder } from '../store.js';

const MAX_REMINDERS = 500;

function parseReminders(value: unknown, now: number): StoredReminder[] | null {
  if (!Array.isArray(value) || value.length > MAX_REMINDERS) return null;
  const minFireAt = now - 60 * 60_000;
  const maxFireAt = now + 31 * 86_400_000;
  const result: StoredReminder[] = [];

  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const { id, fireAt, title, body, url } = item as Record<string, unknown>;
    if (typeof id !== 'string' || id.length === 0 || id.length > 200) return null;
    if (typeof fireAt !== 'number' || !Number.isFinite(fireAt)) return null;
    if (typeof title !== 'string' || typeof body !== 'string') return null;
    if (fireAt < minFireAt || fireAt > maxFireAt) continue;
    // Lien interne à l'app uniquement
    const safeUrl = typeof url === 'string' && /^\/[^/]/.test(url) && url.length <= 100 ? url : '/';
    result.push({ id, fireAt, title: title.slice(0, 120), body: body.slice(0, 200), url: safeUrl });
  }
  return result;
}

export const POST = handle(async (req) => {
  const data = (await readJson(req)) as { subscription?: unknown; reminders?: unknown } | null;
  const subscription = parseSubscription(data?.subscription);
  const reminders = parseReminders(data?.reminders, Date.now());
  if (!subscription || !reminders) return json({ error: 'Requête invalide' }, 400);

  const store = getStore();
  const subId = subscriptionId(subscription.endpoint);
  await store.saveSubscription(subId, subscription);
  await store.replaceReminders(subId, reminders);

  return json({ ok: true, scheduled: reminders.length });
});
