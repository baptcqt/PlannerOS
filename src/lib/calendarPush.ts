// Notifications des calendriers partagés : choix par calendrier, et inscription de cet appareil auprès du serveur
// qui héberge le calendrier. Si c'est celui d'un ami, il passe par le nôtre (relais) : lui seul peut nous notifier.
import { getPushSubscription } from './push';
import { useAppStore } from '@/store/useAppStore';
import type { CalendarNotif, SharedCalendar } from '@/types';

export const NOTIFS: { id: CalendarNotif; label: string; hint?: string }[] = [
  { id: 'new', label: 'Nouvelle tâche' },
  { id: 'time', label: "Changement de date ou d'heure" },
  { id: 'deleted', label: 'Tâche supprimée' },
  { id: 'member', label: 'Nouvelle personne', hint: 'Quelqu’un rejoint ou quitte le calendrier' },
  { id: 'all', label: 'Tout le monde a fini', hint: 'La tâche est cochée par tous les membres' },
  { id: 'done', label: 'Tâche cochée', hint: 'Par n’importe quel membre' },
  { id: 'step', label: 'Sous-tâche cochée', hint: 'Par n’importe quel membre' },
  { id: 'edit', label: 'Autre modification', hint: 'Titre, notes, durée ou sous-tâches' },
];
const DEFAULT: CalendarNotif[] = ['new', 'time', 'deleted', 'member'];
export const notifsOf = (cal: SharedCalendar): CalendarNotif[] => cal.notifs ?? DEFAULT;

export async function setNotifs(cal: string, notifs: CalendarNotif[]): Promise<void> {
  const { settings, updateSettings } = useAppStore.getState();
  await updateSettings({ sharedCalendars: settings.sharedCalendars.map(c => (c.id === cal ? { ...c, notifs } : c)) });
}

/** Inscriptions faites depuis cet appareil, par calendrier */
interface Watch { code: string; server?: string; device: string; token?: string; sig: string; at: number }
const KEY = 'planneros.calendarWatches';
const load = (): Record<string, Watch> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Watch>; } catch { return {}; } };
const save = (w: Record<string, Watch>) => { try { localStorage.setItem(KEY, JSON.stringify(w)); } catch { /* privé */ } };
const REFRESH_MS = 24 * 3_600_000;
const RETRY_MS = 10 * 60_000;
const failedAt = new Map<string, number>();

/** Identifiants tirés de l'abonnement (secret) : les mêmes à chaque fois, sans lien visible entre calendriers */
async function idFor(kind: string, endpoint: string, code: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`planneros-${kind}:${endpoint}:${code}`));
  return [...new Uint8Array(d)].slice(0, 20).map(b => b.toString(16).padStart(2, '0')).join('');
}
export const deviceOf = (cal: string): string | undefined => load()[cal]?.device;

async function post(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', signal: AbortSignal.timeout(12_000), body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => null) as { error?: string } | null)?.error ?? `Erreur ${res.status}`);
}

/** Met les inscriptions en accord avec les réglages. Renvoie les calendriers pour lesquels ça n'a pas marché. */
export async function syncWatches(cals: SharedCalendar[], memberOf: (c: SharedCalendar) => Promise<string>): Promise<Record<string, string>> {
  const watches = load();
  const errors: Record<string, string> = {};
  const enabled = useAppStore.getState().settings.pushEnabled;
  const subscription = enabled ? await getPushSubscription() : null;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const attempt = async (id: string, sig: string, run: () => Promise<void>, server?: string) => {
    if (Date.now() - (failedAt.get(id + sig) ?? -Infinity) < RETRY_MS) { errors[id] = problem(server); return; }
    try { await run(); failedAt.delete(id + sig); }
    catch { failedAt.set(id + sig, Date.now()); errors[id] = problem(server); }
    save(watches);
  };

  const stop = (id: string, w: Watch) => attempt(id, 'stop', async () => {
    if (w.token) await post('/api/push/relay-open', { remove: [w.token] });
    delete watches[id]; // le jeton n'existe plus : même si l'autre serveur ne répond pas, plus rien n'arrive
    await post(`${w.server ?? ''}/api/push/watch`, { items: [{ code: w.code, device: w.device, types: [] }] }).catch(err => { if (!w.token) { watches[id] = w; throw err; } });
  }, w.server);

  for (const [id, w] of Object.entries(watches)) {
    const cal = cals.find(c => c.id === id);
    if (!cal || !subscription || !notifsOf(cal).length) await stop(id, w);
  }
  if (!subscription) return errors;
  for (const cal of cals) {
    const types = notifsOf(cal);
    if (!types.length) continue;
    const [device, member] = await Promise.all([idFor('appareil', subscription.endpoint, cal.code), memberOf(cal)]);
    const sig = [device, member, tz, ...types].join('|');
    const old = watches[cal.id];
    if (old?.sig === sig && Date.now() - old.at < REFRESH_MS) continue;
    await attempt(cal.id, sig, async () => {
      const item = { code: cal.code, device, member, types, tz };
      let token: string | undefined;
      if (cal.server) {
        token = await idFor('relais', subscription.endpoint, cal.code);
        await post('/api/push/relay-open', { subscription: subscription.toJSON(), tokens: [token] });
      }
      await post(`${cal.server ?? ''}/api/push/watch`, { items: [cal.server ? { ...item, server: window.location.origin, token } : { ...item, subscription: subscription.toJSON() }] });
      // Abonnement renouvelé par le téléphone : l'ancien est oublié tout seul au premier envoi refusé
      watches[cal.id] = { code: cal.code, server: cal.server, device, token, sig, at: Date.now() };
    }, cal.server);
  }
  return errors;
}
const problem = (server?: string) => (server
  ? `Notifications en attente : ${server.replace(/^https?:\/\//, '')} ne répond pas ou n'a pas encore la mise à jour.`
  : 'Notifications en attente : serveur injoignable.');
