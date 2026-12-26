// Calendriers partagés entre amis. Chaque calendrier est un espace de synchro à part (son code = l'invitation),
// échangé par /api/sync avec tous les autres calendriers dans un seul appel.
//
// Éléments d'un espace (« la plus récente gagne », comme les tâches) :
// - meta            nom, couleur
// - m:<membre>      nom d'un membre
// - t:<tâche>       contenu commun (titre, heure, étapes…), qui l'a créée, qui a changé quoi
// - d:<membre>:<tâche>  les coches de CE membre : lui seul l'écrit, deux amis ne s'écrasent jamais
//
// Dans l'app, une tâche partagée est une TaskItem ordinaire : contenu commun + mes coches. On compare
// régulièrement ces tâches à la dernière version connue (reconcile) pour savoir quoi envoyer.
import { create } from 'zustand';
import { db } from './db';
import { generateId, getTasksForDate, toLocalDateStr } from './dateUtils';
import { generateSyncCode, normalizeSyncCode } from './sync';
import { deviceOf, syncWatches } from './calendarPush';
import { MAX_LINK, MAX_LOCATION } from './places';
import { useAppStore } from '@/store/useAppStore';
import type { SharedCalendar, TaskItem, TaskRecurrence } from '@/types';

export interface SharedRow {
  key: string; // <calendrier>|<élément>
  cal: string;
  id: string;
  updatedAt: number;
  data: unknown;
  dirty?: 1;
}

interface Content {
  title: string; notes: string; location?: string; link?: string; date: string | null; startTime: string | null; durationMinutes: number; isAllDay: boolean;
  color: string; icon: string; recurrence: TaskRecurrence; recurrenceDays: number[]; recurrenceEnd?: string; excludedDates: string[];
  fixedTime: boolean; subtasks: { id: string; title: string }[];
}
type ChangeKind = 'title' | 'date' | 'time' | 'duration' | 'steps' | 'notes' | 'recurrence' | 'occurrence' | 'restored';
interface Change { by: string; at: number; k: ChangeKind; from?: string; to?: string }
interface SharedTaskData extends Content { id: string; by: string; createdAt: number; log: Change[]; deleted?: { by: string; at: number } }
interface MemberData { id: string; name: string; joinedAt: number; left?: number }
interface MetaData { id: 'meta'; name: string; color: string }
/** Mes coches (ou celles d'un membre), avec l'heure à laquelle chacune a été faite */
interface Marks {
  id: string;
  done: number;
  dates: Record<string, number>;
  subs: Record<string, number>;
  subDates: Record<string, Record<string, number>>;
  alerts?: number[];
  /** Dernière nouveauté vue de chaque membre, à l'heure de SON téléphone : deux horloges décalées ne
   *  font donc jamais rater une pastille */
  seen?: Record<string, number>;
  /** Suppression par un autre membre acceptée (« OK ») */
  hidden?: number;
}

export interface News {
  by: string; at: number;
  k: ChangeKind | 'new' | 'deleted' | 'done' | 'step';
  from?: string; to?: string;
  /** Occurrence concernée (tâche récurrente) */
  date?: string;
  sub?: string;
}

type Rows = Record<string, SharedRow>;
interface SharedState {
  rows: Record<string, Rows>;
  me: Record<string, string>;
  /** Tâches avec une nouveauté, et jours concernés (jour → calendriers) */
  unreadTasks: Set<string>;
  unreadDates: Map<string, Set<string>>;
  /** Dernière erreur de synchro, par calendrier */
  errors: Record<string, string>;
  /** Inscription aux notifications en échec, par calendrier */
  pushErrors: Record<string, string>;
  /** Tâche à ouvrir (notification touchée) */
  focus: { taskId: string; date: string | null } | null;
  /** Nouveautés de la fiche ouverte (gardées affichées alors qu'elles sont déjà « vues ») */
  opened: { taskId: string; news: News[] } | null;
  sheet: { mode: 'create' } | { mode: 'manage'; cal: string } | { mode: 'join'; code: string; name: string; color: string; by?: string; server?: string; pasted: boolean } | { mode: 'broken' } | null;
}
export const useShared = create<SharedState>()(() => ({
  rows: {}, me: {}, unreadTasks: new Set(), unreadDates: new Map(), errors: {}, pushErrors: {}, focus: null, opened: null, sheet: null,
}));
export const openSharedSheet = (sheet: SharedState['sheet']) => useShared.setState({ sheet });

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const rowKey = (cal: string, id: string) => `${cal}|${id}`;
const emptyMarks = (id: string): Marks => ({ id, done: 0, dates: {}, subs: {}, subDates: {} });

// ───────── Identité ─────────

const meCache = new Map<string, Promise<string>>();
/** Identifiant de membre tiré de mon code de synchro : le même sur tous mes appareils, différent dans chaque
 *  calendrier, et le code de synchro ne peut pas en être retrouvé. */
function memberId(syncCode: string, calCode: string): Promise<string> {
  const k = `planneros-membre:${normalizeSyncCode(syncCode)}:${calCode}`;
  let p = meCache.get(k);
  if (!p) {
    p = crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)).then(d =>
      [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join(''));
    meCache.set(k, p);
  }
  return p;
}

// ───────── Conversion tâche ↔ éléments partagés ─────────

function contentOf(t: TaskItem): Content {
  return {
    title: t.title, notes: t.notes ?? '', location: t.location || undefined, link: t.link || undefined, date: t.date, startTime: t.isAllDay ? null : t.startTime, durationMinutes: t.durationMinutes, isAllDay: t.isAllDay,
    color: t.color, icon: t.icon, recurrence: t.recurrence, recurrenceDays: t.recurrence === 'custom' ? [...(t.recurrenceDays ?? [])] : [], recurrenceEnd: t.recurrence !== 'none' ? t.recurrenceEnd || undefined : undefined,
    excludedDates: t.excludedDates ? [...t.excludedDates] : [], fixedTime: !!t.fixedTime,
    subtasks: t.subtasks.filter(s => !s.solo).map(s => ({ id: s.id, title: s.title })),
  };
}
const contentFrom = (d: SharedTaskData): Content => ({
  title: d.title, notes: d.notes, location: d.location || undefined, link: d.link || undefined, date: d.date, startTime: d.startTime, durationMinutes: d.durationMinutes, isAllDay: d.isAllDay,
  color: d.color, icon: d.icon, recurrence: d.recurrence, recurrenceDays: d.recurrenceDays, recurrenceEnd: d.recurrenceEnd || undefined, excludedDates: d.excludedDates,
  fixedTime: d.fixedTime, subtasks: d.subtasks,
});
const defaultAlerts = (c: Content) => (c.startTime && !c.isAllDay ? [0] : []);

function changesBetween(a: Content, b: Content, by: string, at: number): Change[] {
  const out: Change[] = [];
  const add = (k: ChangeKind, from?: string, to?: string) => out.push({ by, at, k, from, to });
  if (a.title !== b.title) add('title', a.title.slice(0, 80), b.title.slice(0, 80));
  if (a.date !== b.date) add('date', a.date ?? '', b.date ?? '');
  if (a.startTime !== b.startTime || a.isAllDay !== b.isAllDay) add('time', a.startTime ?? '', b.startTime ?? '');
  if (a.durationMinutes !== b.durationMinutes) add('duration', String(a.durationMinutes), String(b.durationMinutes));
  if (!same(a.subtasks, b.subtasks)) add('steps');
  if (a.notes !== b.notes) add('notes');
  if (a.recurrence !== b.recurrence || !same(a.recurrenceDays, b.recurrenceDays) || a.recurrenceEnd !== b.recurrenceEnd) add('recurrence');
  const gone = b.excludedDates.filter(d => !a.excludedDates.includes(d));
  if (gone.length) add('occurrence', undefined, gone[gone.length - 1]);
  return out; // couleur, icône, horaire fixe : pas une nouveauté
}
const MERGE_MS = 2 * 60_000;
/** Ajoute au journal ; plusieurs réglages d'affilée de la même chose (−15, −15…) ne font qu'une ligne */
function appendLog(log: Change[], more: Change[]): Change[] {
  const out = [...log];
  for (const c of more) {
    const i = out.findIndex(o => o.by === c.by && o.k === c.k && c.at - o.at < MERGE_MS);
    if (i >= 0) c.from = out.splice(i, 1)[0].from;
    if (c.from === undefined || c.from !== c.to) out.push(c);
  }
  return out.slice(-12);
}

/** Mes coches telles qu'elles sont dans la tâche ; l'heure des coches déjà connues est gardée */
function marksOf(t: TaskItem, prev: Marks, c: Content, now: number): Marks {
  const keep = (ids: string[], old: Record<string, number> = {}) => Object.fromEntries([...ids].sort().map(id => [id, old[id] ?? now]));
  const recurring = t.recurrence !== 'none';
  const alerts = [...(t.alerts ?? [])];
  return {
    ...prev,
    done: !recurring && t.completed ? prev.done || now : 0,
    dates: recurring ? keep(t.completedDates ?? [], prev.dates) : {},
    subs: recurring ? {} : keep(t.subtasks.filter(s => s.completed && !s.solo).map(s => s.id), prev.subs),
    subDates: recurring ? Object.fromEntries(Object.keys(t.subtaskDates ?? {}).sort().map(d => [d, keep(t.subtaskDates![d], prev.subDates[d])])) : {},
    alerts: same(alerts, prev.alerts ?? defaultAlerts(c)) ? prev.alerts : alerts,
  };
}

function taskFrom(cal: string, d: SharedTaskData, m: Marks, old: TaskItem | undefined, deletedBy: string | undefined): TaskItem {
  const oldSubs = new Map(old?.subtasks.map(s => [s.id, s]));
  return {
    ...(old ?? { energyLevel: 1 as const, source: 'user' as const, createdAt: d.createdAt }),
    id: d.id, sharedCal: cal, sharedDeleted: deletedBy,
    title: d.title, notes: d.notes, location: typeof d.location === 'string' ? d.location.slice(0, MAX_LOCATION) || undefined : undefined, link: typeof d.link === 'string' ? d.link.slice(0, MAX_LINK) || undefined : undefined, date: d.date, startTime: d.startTime, durationMinutes: d.durationMinutes, isAllDay: d.isAllDay,
    color: d.color, icon: d.icon, recurrence: d.recurrence, recurrenceDays: d.recurrenceDays.length ? d.recurrenceDays : undefined, recurrenceEnd: typeof d.recurrenceEnd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.recurrenceEnd) && !Number.isNaN(Date.parse(d.recurrenceEnd)) ? d.recurrenceEnd : undefined,
    excludedDates: d.excludedDates.length ? d.excludedDates : undefined, fixedTime: d.fixedTime || undefined,
    subtasks: d.subtasks.map(s => ({ ...oldSubs.get(s.id), id: s.id, title: s.title, completed: !!m.subs[s.id] })),
    completed: !!m.done, completedDates: Object.keys(m.dates),
    subtaskDates: Object.keys(m.subDates).length ? Object.fromEntries(Object.entries(m.subDates).map(([k, v]) => [k, Object.keys(v)])) : undefined,
    alerts: m.alerts ?? defaultAlerts(d),
  } as TaskItem;
}

/** Contenu écrit par un autre appareil : on ignore ce qui n'a pas la bonne forme plutôt que de casser l'agenda */
function validRecord(id: string, v: unknown): boolean {
  if (!v || typeof v !== 'object') return false;
  const d = v as Record<string, unknown>;
  const str = (...ks: string[]) => ks.every(k => typeof d[k] === 'string');
  const map = (...ks: string[]) => ks.every(k => !!d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]));
  if (id === 'meta') return str('name', 'color') && /^#[0-9a-f]{6}$/i.test(d.color as string);
  if (id.startsWith('m:')) return str('name') && typeof d.joinedAt === 'number';
  if (id.startsWith('d:')) return typeof d.done === 'number' && map('dates', 'subs', 'subDates');
  if (id.startsWith('t:')) {
    return id === `t:${d.id}` && str('title', 'notes', 'color', 'icon', 'recurrence', 'by') && /^#[0-9a-f]{6}$/i.test(d.color as string)
      && typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && !Number.isNaN(Date.parse(d.date))
      && (d.startTime === null || (typeof d.startTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.startTime)))
      && typeof d.durationMinutes === 'number' && d.durationMinutes > 0 && d.durationMinutes <= 1440 && typeof d.createdAt === 'number'
      && ['recurrenceDays', 'excludedDates', 'subtasks', 'log'].every(k => Array.isArray(d[k]))
      && (d.subtasks as { id?: unknown; title?: unknown }[]).every(s => typeof s?.id === 'string' && typeof s?.title === 'string');
  }
  return false;
}

// ───────── Synchro ─────────

const calendars = () => useAppStore.getState().settings.sharedCalendars ?? [];

/** Compare les tâches de l'agenda à la dernière version connue, et prépare ce qu'il faut envoyer */
async function reconcile(cal: SharedCalendar, me: string): Promise<void> {
  const [rowList, tasks] = await Promise.all([db.shared.where('cal').equals(cal.id).toArray(), db.tasks.filter(t => t.sharedCal === cal.id).toArray()]);
  const rows = new Map(rowList.map(r => [r.id, r]));
  const out: SharedRow[] = [];
  const now = Date.now();
  const put = (id: string, data: unknown) => {
    const row: SharedRow = { key: rowKey(cal.id, id), cal: cal.id, id, updatedAt: Math.max(now, (rows.get(id)?.updatedAt ?? 0) + 1), data, dirty: 1 };
    rows.set(id, row);
    out.push(row);
  };

  const member = rows.get(`m:${me}`)?.data as MemberData | undefined;
  const name = useAppStore.getState().settings.displayName || 'Sans nom';
  if (!member || member.name !== name || member.left) put(`m:${me}`, { id: `m:${me}`, name, joinedAt: member?.joinedAt ?? now });

  const seen = new Set<string>();
  for (const t of tasks) {
    seen.add(t.id);
    const tid = `t:${t.id}`, did = `d:${me}:${t.id}`;
    const base = rows.get(tid)?.data as SharedTaskData | undefined;
    if (t.sharedDeleted && base?.deleted) continue; // barrée, en attente de « OK » ou « Remettre »
    const content = contentOf(t);
    if (!base) put(tid, { ...content, id: t.id, by: me, createdAt: now, log: [] });
    else if (base.deleted) put(tid, { ...base, ...content, deleted: undefined, log: appendLog(base.log, [{ by: me, at: now, k: 'restored' }]) });
    else if (!same(content, contentFrom(base))) put(tid, { ...base, ...content, log: appendLog(base.log, changesBetween(contentFrom(base), content, me, now)) });
    const prev = (rows.get(did)?.data as Marks | undefined) ?? emptyMarks(did);
    const marks = marksOf(t, prev, content, now);
    if (!same(marks, prev)) put(did, marks);
  }

  // Tâches supprimées ici (la trace de suppression distingue « supprimée » de « pas encore reçue »)
  const missing = rowList.filter(r => r.id.startsWith('t:') && !seen.has(r.id.slice(2)));
  const gone = new Set((await db.deletions.bulkGet(missing.map(r => r.id.slice(2)))).filter(Boolean).map(d => d!.id));
  for (const r of missing) {
    const id = r.id.slice(2);
    if (!gone.has(id)) continue;
    const base = r.data as SharedTaskData;
    if (!base.deleted) { put(r.id, { ...base, deleted: { by: me, at: now } }); continue; }
    const did = `d:${me}:${id}`;
    const prev = (rows.get(did)?.data as Marks | undefined) ?? emptyMarks(did);
    if (base.deleted.by !== me && (prev.hidden ?? 0) < base.deleted.at) put(did, { ...prev, hidden: base.deleted.at });
  }
  if (out.length) await db.shared.bulkPut(out);
}

interface RemoteRecord { id: string; updatedAt: number; task: Record<string, unknown> | null }
type SpaceResult = { serverTime: number; records: RemoteRecord[] } | { error: string };

/** Range ce que le serveur a renvoyé, puis met à jour les tâches concernées. true si l'agenda a changé */
async function applyRemote(cal: SharedCalendar, me: string, sent: SharedRow[], result: { serverTime: number; records: RemoteRecord[] }): Promise<boolean> {
  const rows = new Map((await db.shared.where('cal').equals(cal.id).toArray()).map(r => [r.id, r]));
  const out: SharedRow[] = [{ key: rowKey(cal.id, '_since'), cal: cal.id, id: '_since', updatedAt: result.serverTime, data: null }];
  const touched = new Set<string>();
  for (const s of sent) {
    const r = rows.get(s.id);
    if (r?.dirty && r.updatedAt === s.updatedAt) { const { dirty: _d, ...clean } = r; rows.set(r.id, clean); out.push(clean); }
  }
  for (const rec of result.records) {
    const cur = rows.get(rec.id);
    if ((cur && cur.updatedAt >= rec.updatedAt) || !validRecord(rec.id, rec.task)) continue;
    const row: SharedRow = { key: rowKey(cal.id, rec.id), cal: cal.id, id: rec.id, updatedAt: rec.updatedAt, data: rec.task };
    rows.set(rec.id, row);
    out.push(row);
    if (rec.id.startsWith('t:')) touched.add(rec.id.slice(2));
    if (rec.id.startsWith(`d:${me}:`)) touched.add(rec.id.slice(3 + me.length));
  }
  await db.shared.bulkPut(out);

  const local = new Map((await db.tasks.filter(t => t.sharedCal === cal.id).toArray()).map(t => [t.id, t]));
  let changed = false;
  for (const r of rows.values()) {
    if (!r.id.startsWith('t:')) continue;
    const id = r.id.slice(2), d = r.data as SharedTaskData, old = local.get(id);
    if (!touched.has(id) && (old || d.deleted)) continue;
    const marks = (rows.get(`d:${me}:${id}`)?.data as Marks | undefined) ?? emptyMarks('');
    if (d.deleted && (!old || d.deleted.by === me || (marks.hidden ?? 0) >= d.deleted.at)) {
      if (old) { await db.tasks.delete(id); changed = true; }
      continue;
    }
    if (!old && !touched.has(id) && await db.deletions.get(id)) continue; // supprimée ici, pas encore envoyée
    const by = d.deleted ? (rows.get(`m:${d.deleted.by}`)?.data as MemberData | undefined)?.name ?? 'un membre' : undefined;
    await db.tasks.put(taskFrom(cal.id, d, marks, old, by));
    await db.deletions.delete(id);
    changed = true;
  }
  return changed;
}

export const hostOf = (server: string) => server.replace(/^https?:\/\//, '');
const TIMEOUT_MS = 12_000;

/** Échange avec un serveur : le mien, ou celui de l'ami qui héberge le calendrier */
async function exchange(server: string | undefined, spaces: { code: string; device?: string; since: number; changes: unknown[] }[]): Promise<SpaceResult[]> {
  let res: Response;
  try {
    res = await fetch(`${server ?? ''}/api/sync`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', signal: AbortSignal.timeout(TIMEOUT_MS), body: JSON.stringify({ spaces }),
    });
  } catch {
    throw new Error(server ? `Le serveur ${hostOf(server)} ne répond pas. Tes changements partiront dès son retour.` : 'Serveur injoignable. Tes changements partiront dès son retour.');
  }
  const data = await res.json().catch(() => null) as { spaces?: SpaceResult[]; error?: string } | null;
  if (!res.ok || !data?.spaces) throw new Error(data?.error ?? `Synchro impossible (${res.status})`);
  return data.spaces;
}

let chain: Promise<unknown> = Promise.resolve();
/** Un seul échange à la fois, dans l'ordre */
function queued<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
}

const TABLES = () => [db.shared, db.tasks, db.deletions] as const;

/** Serveur d'un ami qui ne répond pas : on attend un peu avant de réessayer, sans ralentir les autres calendriers */
const RETRY_MS = 2 * 60_000;
const retryAt = new Map<string, number>();

async function runSync(only?: SharedCalendar[]): Promise<void> {
  const { settings } = useAppStore.getState();
  const waiting = (c: SharedCalendar) => !!c.server && (retryAt.get(c.server) ?? 0) > Date.now();
  const cals = only ?? calendars().filter(c => !waiting(c));
  // Plus aucun calendrier : dernier désabonnement éventuel
  if (!only && !calendars().length && navigator.onLine) await syncWatches([], () => Promise.resolve('')).catch(() => undefined);
  if (!cals.length || !settings.syncCode || !navigator.onLine) return;
  const mes = await Promise.all(cals.map(c => memberId(settings.syncCode!, c.code)));
  const sinceOf = async (c: SharedCalendar) => (await db.shared.get(rowKey(c.id, '_since')))?.updatedAt ?? 0;
  let changed = false;
  const errors: Record<string, string> = {};

  const round = async (list: number[], pullOnly: boolean) => {
    if (!list.length) return;
    const sent: SharedRow[][] = [];
    for (const i of list) {
      if (!pullOnly) await db.transaction('rw', TABLES(), () => reconcile(cals[i], mes[i]));
      sent.push(pullOnly ? [] : await db.shared.where('cal').equals(cals[i].id).filter(r => !!r.dirty).toArray());
    }
    const spaces = await Promise.all(list.map(async (i, n) => ({
      code: cals[i].code, device: deviceOf(cals[i].id), since: await sinceOf(cals[i]),
      // Le serveur veut task.id identique à l'identifiant de l'élément : le contenu est donc emballé
      changes: sent[n].map(r => ({ id: r.id, updatedAt: r.updatedAt, task: { id: r.id, v: r.data } })),
    })));
    // Un appel par serveur, en parallèle : un serveur en panne n'empêche pas les autres calendriers
    const results: (SpaceResult | undefined)[] = [];
    await Promise.all([...new Set(list.map(i => cals[i].server))].map(async server => {
      const at = list.flatMap((i, n) => (cals[i].server === server ? [n] : []));
      try {
        const got = await exchange(server, at.map(n => spaces[n]));
        at.forEach((n, k) => { results[n] = got[k]; });
      } catch (err) {
        const error = err instanceof Error ? err.message : 'Synchro impossible';
        if (server) retryAt.set(server, Date.now() + RETRY_MS);
        at.forEach(n => { results[n] = { error }; });
      }
    }));
    for (const [n, i] of list.entries()) {
      const r = results[n];
      if (!r || 'error' in r) { errors[cals[i].id] = r?.error ?? 'Réponse incomplète'; continue; }
      const records = r.records.map(x => ({ ...x, task: (x.task?.v ?? null) as Record<string, unknown> | null }));
      const did = await db.transaction('rw', TABLES(), async () => {
        // Modifications faites pendant l'échange : relevées avant d'appliquer, pour ne pas les écraser
        if (!pullOnly) await reconcile(cals[i], mes[i]);
        return applyRemote(cals[i], mes[i], sent[n], { serverTime: r.serverTime, records });
      });
      changed ||= did;
    }
  };
  {
    // Premier échange sur cet appareil : on lit avant d'écrire (je suis peut-être déjà membre depuis un autre)
    const fresh: number[] = [];
    for (let i = 0; i < cals.length; i++) if (!(await sinceOf(cals[i]))) fresh.push(i);
    await round(fresh, true);
    await round(cals.map((_, i) => i).filter(i => !errors[cals[i].id]), false);
  }
  if (changed) await useAppStore.getState().loadTasks();
  await refreshShared();
  // Calendriers en attente : leur dernière erreur reste affichée
  const old = useShared.getState().errors;
  for (const c of calendars()) if (!cals.includes(c) && old[c.id]) errors[c.id] = old[c.id];
  useShared.setState({ errors });
  // Après la lecture : le serveur sait alors que cet appareil est à jour (`only` : calendrier pas encore dans les réglages)
  if (!only) useShared.setState({ pushErrors: await syncWatches(calendars(), c => memberId(settings.syncCode!, c.code)).catch(() => ({})) });
  if (only && errors[only[0].id]) throw new Error(errors[only[0].id]);
}
export const syncShared = () => queued(() => runSync());

/** Relit la base et recalcule les nouveautés */
export async function refreshShared(): Promise<void> {
  const { syncCode } = useAppStore.getState().settings;
  const rows: Record<string, Rows> = {};
  const me: Record<string, string> = {};
  for (const c of calendars()) {
    rows[c.id] = {};
    if (syncCode) me[c.id] = await memberId(syncCode, c.code);
  }
  for (const r of await db.shared.toArray()) if (rows[r.cal]) rows[r.cal][r.id] = r;
  const unreadTasks = new Set<string>();
  const unreadDates = new Map<string, Set<string>>();
  const today = toLocalDateStr();
  for (const cal of Object.keys(rows)) {
    if (!me[cal]) continue;
    const news = newsByTask(rows[cal], me[cal]);
    for (const [taskId, list] of news) {
      const d = rows[cal][`t:${taskId}`].data as SharedTaskData;
      if (d.deleted && !useAppStore.getState().tasks.some(t => t.id === taskId)) continue; // jamais affichée ici
      unreadTasks.add(taskId);
      for (const n of list) {
        const date = n.date ?? (d.recurrence === 'none' ? d.date : nextOccurrence(d, today));
        if (!date) continue;
        const set = unreadDates.get(date) ?? new Set<string>();
        set.add(cal);
        unreadDates.set(date, set);
      }
    }
  }
  useShared.setState({ rows, me, unreadTasks, unreadDates });
}

function nextOccurrence(d: SharedTaskData, today: string): string | null {
  const t = taskFrom('', d, emptyMarks(''), undefined, undefined);
  const start = new Date(`${d.date! > today ? d.date : today}T12:00:00`);
  for (let i = 0; i < 62; i++) {
    const s = toLocalDateStr(new Date(start.getTime() + i * 86_400_000));
    if (getTasksForDate([t], s).length) return s;
  }
  return d.date;
}

/** Nouveautés des autres membres, par tâche, depuis ma dernière ouverture de la fiche (ou mon arrivée) */
function newsByTask(rows: Rows, me: string): Map<string, News[]> {
  const out = new Map<string, News[]>();
  const joined = (rows[`m:${me}`]?.data as MemberData | undefined)?.joinedAt ?? Date.now();
  const seen = (id: string, by: string) => (rows[`d:${me}:${id}`]?.data as Marks | undefined)?.seen?.[by] ?? joined;
  const add = (id: string, n: News) => {
    if (n.by === me || n.at <= seen(id, n.by)) return;
    const l = out.get(id);
    if (l) l.push(n); else out.set(id, [n]);
  };
  for (const r of Object.values(rows)) {
    if (r.id.startsWith('t:')) {
      const d = r.data as SharedTaskData;
      if (d.deleted) { add(d.id, { by: d.deleted.by, at: d.deleted.at, k: 'deleted' }); continue; }
      add(d.id, { by: d.by, at: d.createdAt, k: 'new' });
      for (const c of d.log) add(d.id, c);
    } else if (r.id.startsWith('d:')) {
      const [, by, ...rest] = r.id.split(':');
      const id = rest.join(':');
      const t = rows[`t:${id}`]?.data as SharedTaskData | undefined;
      if (!t || t.deleted || by === me) continue;
      const m = r.data as Marks;
      const step = (s: string) => t.subtasks.some(x => x.id === s);
      if (m.done) add(id, { by, at: m.done, k: 'done' });
      for (const [date, at] of Object.entries(m.dates)) add(id, { by, at, k: 'done', date });
      for (const [sub, at] of Object.entries(m.subs)) if (step(sub)) add(id, { by, at, k: 'step', sub });
      for (const [date, subs] of Object.entries(m.subDates)) for (const [sub, at] of Object.entries(subs)) if (step(sub)) add(id, { by, at, k: 'step', sub, date });
    }
  }
  return out;
}

/** Fiche ouverte : renvoie les nouveautés à montrer et éteint la pastille (sur tous mes appareils) */
export function openShared(taskId: string, cal: string): void {
  const st = useShared.getState();
  const rows = st.rows[cal], me = st.me[cal];
  if (!rows || !me) return;
  const fresh = newsByTask(rows, me).get(taskId) ?? [];
  const kept = st.opened?.taskId === taskId ? st.opened.news : [];
  useShared.setState({ opened: { taskId, news: [...kept, ...fresh].sort((a, b) => a.at - b.at) } });
  if (!fresh.length) return;
  const did = `d:${me}:${taskId}`;
  void queued(async () => {
    const prev = await db.shared.get(rowKey(cal, did));
    const seen = { ...(prev?.data as Marks | undefined)?.seen };
    for (const n of fresh) seen[n.by] = Math.max(seen[n.by] ?? 0, n.at);
    await db.shared.put({
      key: rowKey(cal, did), cal, id: did, updatedAt: Math.max(Date.now(), (prev?.updatedAt ?? 0) + 1),
      data: { ...((prev?.data as Marks | undefined) ?? emptyMarks(did)), seen }, dirty: 1,
    });
    await refreshShared();
  }).then(() => syncShared());
}
/** Notification touchée : la fiche s'ouvre dès que la tâche est là (elle arrive peut-être avec la synchro) */
export function focusTask(taskId: string, day: string | null): void {
  const run = () => {
    const task = useAppStore.getState().tasks.find(t => t.id === taskId);
    if (!task) return false;
    const st = useShared.getState();
    const d = Object.values(st.rows).map(r => r[`t:${taskId}`]?.data as SharedTaskData | undefined).find(Boolean);
    const date = day ?? (task.recurrence === 'none' || !d ? task.date : nextOccurrence(d, toLocalDateStr()));
    useAppStore.getState().setActiveTab('agenda');
    useShared.setState({ focus: { taskId, date } });
    return true;
  };
  // La synchro d'abord (la tâche a peut-être changé de jour), sans attendre plus de 3 s un serveur lent
  const synced = syncShared().catch(() => undefined);
  void Promise.race([synced, new Promise(r => setTimeout(r, 3_000))]).then(() => run() || synced.then(run));
}
export const closeShared = () => useShared.setState({ opened: null });

// ───────── Lecture pour l'affichage ─────────

export interface Person { id: string; name: string; me: boolean }
export function membersOf(rows: Rows | undefined, me: string | undefined): Person[] {
  return Object.values(rows ?? {}).filter(r => r.id.startsWith('m:') && !(r.data as MemberData).left)
    .sort((a, b) => (a.data as MemberData).joinedAt - (b.data as MemberData).joinedAt)
    .map(r => ({ id: r.id.slice(2), name: (r.data as MemberData).name, me: r.id === `m:${me}` }));
}
export const nameOf = (rows: Rows | undefined, id: string): string => (rows?.[`m:${id}`]?.data as MemberData | undefined)?.name ?? 'Quelqu’un';
export function metaOf(cal: SharedCalendar, rows: Rows | undefined): { name: string; color: string } {
  const m = rows?.meta?.data as MetaData | undefined;
  return { name: m?.name ?? cal.name, color: m?.color ?? cal.color };
}
export const creatorOf = (rows: Rows | undefined, taskId: string): string | undefined => (rows?.[`t:${taskId}`]?.data as SharedTaskData | undefined)?.by;

/** Qui a fait la tâche (ou une étape). Ma propre coche vient de l'agenda : elle compte tout de suite */
export function progressOfAll(rows: Rows | undefined, me: string | undefined, task: TaskItem, date: string, mine: boolean, sub?: string): { done: Person[]; todo: Person[] } {
  const id = task.id.split('__')[0];
  const done: Person[] = [], todo: Person[] = [];
  for (const p of membersOf(rows, me)) {
    const m = rows?.[`d:${p.id}:${id}`]?.data as Marks | undefined;
    const ok = p.me ? mine : !m ? false : task.recurrence === 'none' ? !!(sub ? m.subs[sub] : m.done) : !!(sub ? m.subDates[date]?.[sub] : m.dates[date]);
    (ok ? done : todo).push(p);
  }
  return { done, todo };
}

// ───────── Créer, inviter, rejoindre, quitter ─────────

const HASH_KEY = 'calendrier';
const INVITE_RE = /#calendrier=([A-Za-z0-9_-]{20,2000})/;
export const hasInvite = (text: string) => INVITE_RE.test(text);

export function inviteLink(cal: SharedCalendar, meta: { name: string; color: string }, by: string): string {
  // o : adresse du serveur qui héberge le calendrier (la personne invitée a peut-être sa propre installation)
  const raw = new TextEncoder().encode(JSON.stringify({ c: cal.code, n: meta.name, k: meta.color, p: by || undefined, o: cal.server ?? window.location.origin }));
  const code = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${window.location.origin}/#${HASH_KEY}=${code}`;
}
/** Adresse d'un autre serveur, ou undefined si c'est le mien ; lève une erreur si elle est suspecte */
function foreignServer(o: unknown): string | undefined {
  if (typeof o !== 'string') return undefined;
  const u = new URL(o);
  if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw new Error('serveur');
  return u.origin === window.location.origin ? undefined : u.origin;
}
/** `pasted` : collée dans l'app (sinon, lien ouvert dans le navigateur) */
export function openInvite(text: string, pasted: boolean): void {
  try {
    const raw = atob(text.match(INVITE_RE)![1].replace(/-/g, '+').replace(/_/g, '/'));
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, c => c.charCodeAt(0)))) as Record<string, unknown>;
    if (typeof o.c !== 'string' || !/^CAL[A-Z0-9]{20}$/.test(o.c)) throw new Error('code');
    openSharedSheet({
      mode: 'join', code: o.c, name: typeof o.n === 'string' && o.n.trim() ? o.n.trim().slice(0, 40) : 'Calendrier partagé',
      color: typeof o.k === 'string' && /^#[0-9a-f]{6}$/i.test(o.k) ? o.k : '#3B82F6', by: typeof o.p === 'string' ? o.p.slice(0, 30) : undefined,
      server: foreignServer(o.o), pasted,
    });
  } catch {
    openSharedSheet({ mode: 'broken' });
  }
}
export function readInviteHash(): void {
  const hash = window.location.hash;
  if (!hash.startsWith(`#${HASH_KEY}=`)) return;
  window.history.replaceState({}, '', window.location.pathname + window.location.search);
  openInvite(hash, false);
}

const addCalendar = async (cal: SharedCalendar) => {
  await useAppStore.getState().updateSettings({ sharedCalendars: [...calendars(), cal] });
};
const putMeta = (cal: string, name: string, color: string) => db.shared.get(rowKey(cal, 'meta')).then(prev => db.shared.put({
  key: rowKey(cal, 'meta'), cal, id: 'meta', updatedAt: Math.max(Date.now(), (prev?.updatedAt ?? 0) + 1), data: { id: 'meta', name, color }, dirty: 1,
}));

export async function createCalendar(name: string, color: string): Promise<SharedCalendar> {
  const cal: SharedCalendar = { id: `s${generateId()}`, code: `CAL${normalizeSyncCode(generateSyncCode())}`, name, color };
  await queued(async () => { await putMeta(cal.id, name, color); await runSync([cal]); });
  await addCalendar(cal);
  await refreshShared();
  return cal;
}
export const updateCalendar = (cal: SharedCalendar, name: string, color: string) =>
  queued(() => putMeta(cal.id, name, color).then(refreshShared)).then(syncShared);

export async function joinCalendar(code: string, color: string, server: string | undefined): Promise<SharedCalendar> {
  const known = calendars().find(c => c.code === code);
  if (known) return known;
  const [r] = await exchange(server, [{ code, since: 0, changes: [] }]);
  if ('error' in r) throw new Error(r.error);
  const meta = r.records.find(x => x.id === 'meta')?.task?.v as MetaData | undefined;
  if (!meta) throw new Error('Calendrier introuvable. Demande une nouvelle invitation.');
  const cal: SharedCalendar = { id: `s${generateId()}`, code, name: meta.name, color: meta.color ?? color, ...(server ? { server } : {}) };
  await addCalendar(cal);
  await syncShared();
  return cal;
}

export async function leaveCalendar(cal: SharedCalendar): Promise<void> {
  await queued(async () => {
    const { syncCode } = useAppStore.getState().settings;
    if (syncCode) {
      const id = `m:${await memberId(syncCode, cal.code)}`;
      const prev = await db.shared.get(rowKey(cal.id, id));
      const member = { ...(prev?.data as MemberData | undefined), id, name: (prev?.data as MemberData | undefined)?.name ?? '', joinedAt: (prev?.data as MemberData | undefined)?.joinedAt ?? Date.now(), left: Date.now() };
      try {
        const [r] = await exchange(cal.server, [{ code: cal.code, since: Date.now(), changes: [{ id, updatedAt: Math.max(Date.now(), (prev?.updatedAt ?? 0) + 1), task: { id, v: member } }] }]);
        if ('error' in r) throw new Error(r.error);
      } catch (err) {
        if (!cal.server) throw err; // serveur d'un ami disparu : on doit pouvoir partir quand même
      }
    }
    const s = useAppStore.getState();
    await s.updateSettings({
      sharedCalendars: calendars().filter(c => c.id !== cal.id),
      agendaHidden: (s.settings.agendaHidden ?? []).filter(f => f !== `cal:${cal.id}`),
    });
    await cleanup();
  });
}

/** Retire de l'appareil les calendriers quittés (ici ou sur un autre de mes appareils) */
async function cleanup(): Promise<void> {
  const ids = new Set(calendars().map(c => c.id));
  const [tasks, rows] = await Promise.all([db.tasks.filter(t => !!t.sharedCal && !ids.has(t.sharedCal)).toArray(), db.shared.filter(r => !ids.has(r.cal)).toArray()]);
  if (tasks.length) { await db.tasks.bulkDelete(tasks.map(t => t.id)); await useAppStore.getState().loadTasks(); }
  if (rows.length) await db.shared.bulkDelete(rows.map(r => r.key));
  await refreshShared();
}

const PERIODIC_MS = 60_000;
const AFTER_CHANGE_MS = 2_000;
/** À lancer une fois, quand les tâches et les réglages sont chargés */
export function startShared(): void {
  void queued(cleanup).then(syncShared);
  let timer = 0;
  const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void syncShared(), AFTER_CHANGE_MS); };
  useAppStore.subscribe((st, prev) => {
    const ids = (l: SharedCalendar[] = []) => l.map(c => c.id).join();
    if (ids(st.settings.sharedCalendars) !== ids(prev.settings.sharedCalendars) || st.settings.syncCode !== prev.settings.syncCode) void queued(cleanup).then(syncShared);
    else if (st.settings.sharedCalendars !== prev.settings.sharedCalendars || st.settings.displayName !== prev.settings.displayName || st.settings.pushEnabled !== prev.settings.pushEnabled) soon();
    else if (st.tasks !== prev.tasks && calendars().length) {
      // Seulement si une tâche partagée a changé (ajout, modification ou suppression)
      const pick = (l: TaskItem[]) => l.filter(t => t.sharedCal);
      const a = pick(st.tasks), b = pick(prev.tasks);
      if (a.length !== b.length || a.some((t, i) => t !== b[i])) soon();
    }
  });
  const visible = () => { if (document.visibilityState === 'visible') void syncShared(); };
  window.setInterval(visible, PERIODIC_MS);
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('online', visible);
}
