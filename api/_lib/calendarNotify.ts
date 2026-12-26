// Notifications des calendriers partagés.
//
// À chaque écriture dans un calendrier suivi, on garde l'état d'AVANT de chaque élément touché (une seule fois),
// et on programme un envoi 2 min plus tard. À l'envoi, on compare cet état à l'actuel : cinq réglages d'affilée
// ne font qu'une ligne, et une tâche ajoutée puis supprimée ne fait rien.
// La nuit (22 h – 8 h chez le destinataire), l'état d'avant est mis de côté jusqu'à 8 h, sauf tâche dans les 12 h.
import { getStore, type SyncRecord } from './store.js';
import { sendPush, type PushPayload } from './push.js';

export const TYPES = ['new', 'time', 'deleted', 'edit', 'member', 'done', 'step', 'all'] as const;
export type NotifType = (typeof TYPES)[number];
export interface Watcher {
  member: string;
  types: NotifType[];
  tz: string;
  at: number;
  target: { sub: string } | { server: string; token: string };
}

export const HEX = /^[0-9a-f]{16,64}$/;
export const MAX_WATCHERS = 60;
export const CALENDAR_TTL = 12 * 3600;
const GROUP_MS = 2 * 60_000;
const RETRY_MS = 5 * 60_000;
const MAX_TRIES = 3;
const FORGET_MS = 45 * 86_400_000; // appareil jamais rouvert : on arrête
const QUIET_FROM = 22, QUIET_TO = 8, URGENT_MS = 12 * 3_600_000;

export const watchersKey = (space: string) => `planneros:calwatch:${space}`;
export const readKey = (space: string) => `planneros:calread:${space}`;
export const relayKey = (token: string) => `planneros:relay:${token}`;
const beforeKey = (space: string) => `planneros:calbefore:${space}`;
const heldKey = (space: string, device: string) => `planneros:calheld:${space}:${device}`;

/** Adresse du serveur d'un ami : un vrai nom de domaine en https, rien d'interne */
export function relayOrigin(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 200) return null;
  try {
    const u = new URL(value);
    if (!process.env.VERCEL && u.hostname === 'localhost') return u.origin; // tests locaux
    return u.protocol === 'https:' && !u.port && /^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname) && !/\.(local|internal|localhost)$/i.test(u.hostname) ? u.origin : null;
  } catch {
    return null;
  }
}
export function validZone(tz: unknown): string {
  try {
    if (typeof tz !== 'string' || tz.length > 60) return 'Europe/Paris';
    new Intl.DateTimeFormat('fr-FR', { timeZone: tz });
    return tz;
  } catch {
    return 'Europe/Paris';
  }
}

// ───────── Ce qui a changé ─────────

interface TaskData {
  id: string; title: string; by: string; date: string; startTime: string | null; isAllDay: boolean; durationMinutes: number; notes: string;
  recurrence: string; recurrenceDays: number[]; recurrenceEnd?: string; excludedDates: string[]; subtasks: { id: string; title: string }[];
  log: { by: string; at: number; k: string }[]; deleted?: { by: string; at: number };
}
interface MemberData { name: string; left?: number }
interface Marks { done: number; dates: Record<string, number>; subs: Record<string, number>; subDates: Record<string, Record<string, number>> }
/** État d'avant ; v null : l'élément n'existait pas */
type Before = { v: unknown };
type Records = Record<string, SyncRecord>;

const dataOf = (r: SyncRecord | undefined): unknown => r?.task?.v ?? null;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const marksOnly = (m: Marks | null) => (m ? [!!m.done, Object.keys(m.dates ?? {}), Object.keys(m.subs ?? {}), Object.entries(m.subDates ?? {}).map(([d, s]) => [d, Object.keys(s)])] : [false, [], [], []]);

/** Pendant la synchro : garde l'état d'avant des éléments modifiés, s'il y a quelqu'un à prévenir */
export async function noteChanges(space: string, existing: Records, accepted: Records, now: number): Promise<void> {
  const before: Record<string, Before> = {};
  for (const [id, r] of Object.entries(accepted)) {
    const a = dataOf(existing[id]), b = dataOf(r);
    if (!b || !/^[tmd]:/.test(id)) continue;
    // Le plus fréquent : fiche ouverte (« vu ») ou rappel réglé, rien à annoncer
    if (id.startsWith('d:') && same(marksOnly(a as Marks | null), marksOnly(b as Marks))) continue;
    before[id] = { v: a };
  }
  if (!Object.keys(before).length) return;
  const store = getStore();
  if (!(await store.hashCount(watchersKey(space)))) return;
  await store.hashSetNew(beforeKey(space), before);
  await store.queueAdd(space, now + GROUP_MS);
}

/** L'app de cet appareil vient de tout lire : la pastille rouge suffit pour ce qui précède */
export async function noteRead(space: string, device: unknown, now: number): Promise<void> {
  if (typeof device === 'string' && HEX.test(device)) await getStore().hashSet(readKey(space), { [device]: now });
}

interface Event {
  type: NotifType; by: string; id: string; receivedAt: number;
  title: string;
  /** Moments concernés (« 2026-12-24T22:00 »), pour l'heure tranquille et les dates passées */
  when: string[];
  taskId?: string; day?: string; text?: string; sub?: string; left?: boolean; restored?: boolean; members?: number;
}

const TIME_RE = /^\d{2}:\d{2}$/;
const start = (t: TaskData) => (!t.isAllDay && t.startTime && TIME_RE.test(t.startTime) ? t.startTime : null);
const moment = (t: TaskData) => `${t.date}T${start(t) ?? '23:59'}`;
/** Une tâche qui se répète n'est jamais « passée » */
const whenOf = (...l: TaskData[]) => (l.some(t => t.recurrence !== 'none') ? [] : l.map(moment));

function eventsOf(before: Record<string, Before>, rows: Records): Event[] {
  const out: Event[] = [];
  const active = Object.keys(rows).filter(k => k.startsWith('m:') && dataOf(rows[k]) && !(dataOf(rows[k]) as MemberData).left).map(k => k.slice(2));
  const everyone = new Set<string>();
  for (const [id, { v }] of Object.entries(before)) {
    const now = dataOf(rows[id]);
    if (!now) continue;
    const at = { id, receivedAt: rows[id].receivedAt };
    if (id.startsWith('m:')) {
      const was = !!v && !(v as MemberData).left, is = !(now as MemberData).left;
      if (was !== is) out.push({ ...at, type: 'member', by: id.slice(2), title: '', when: [], left: !is });
    } else if (id.startsWith('t:')) {
      const a = v as TaskData | null, b = now as TaskData;
      const base = { ...at, title: b.title, taskId: b.id };
      const last = (...ks: string[]) => [...(b.log ?? [])].reverse().find(c => !ks.length || ks.includes(c.k))?.by ?? b.by;
      const was = !!a && !a.deleted;
      if (!was) {
        if (!b.deleted) out.push({ ...base, type: 'new', by: a ? last('restored') : b.by, when: whenOf(b), restored: !!a });
      } else if (b.deleted) {
        out.push({ ...base, type: 'deleted', by: b.deleted.by, when: whenOf(a) });
      } else if (a.date !== b.date || start(a) !== start(b)) {
        out.push({ ...base, type: 'time', by: last('date', 'time'), when: whenOf(a, b), text: moved(a, b) });
      } else if (a.recurrence !== b.recurrence || !same(a.recurrenceDays, b.recurrenceDays) || a.recurrenceEnd !== b.recurrenceEnd || !same(a.excludedDates, b.excludedDates)) {
        out.push({ ...base, type: 'time', by: last('recurrence', 'occurrence'), when: [] });
      } else if (a.title !== b.title || a.notes !== b.notes || a.durationMinutes !== b.durationMinutes || !same(a.subtasks, b.subtasks)) {
        out.push({ ...base, type: 'edit', by: last('title', 'notes', 'duration', 'steps'), when: whenOf(b) });
      }
    } else {
      const [, by, ...rest] = id.split(':');
      const taskId = rest.join(':');
      const t = dataOf(rows[`t:${taskId}`]) as TaskData | null;
      if (!t || t.deleted) continue;
      const a = (v ?? { done: 0, dates: {}, subs: {}, subDates: {} }) as Marks, b = now as Marks;
      const base = { ...at, by, title: t.title, taskId, when: [] };
      const done = t.recurrence === 'none' ? (b.done && !a.done ? [''] : []) : Object.keys(b.dates ?? {}).filter(d => !a.dates?.[d]);
      for (const day of done) {
        out.push({ ...base, type: 'done', day });
        const all = active.length > 1 && active.every(m => {
          const x = dataOf(rows[`d:${m}:${taskId}`]) as Marks | null;
          return day ? x?.dates?.[day] : x?.done;
        });
        if (all && !everyone.has(taskId + day)) {
          everyone.add(taskId + day);
          out.push({ ...base, type: 'all', day, members: active.length });
        }
      }
      const step = (sid: string, day: string) => {
        const s = t.subtasks.find(x => x.id === sid);
        if (s && !done.includes(day)) out.push({ ...base, type: 'step', day, sub: s.title });
      };
      if (t.recurrence === 'none') { for (const s of Object.keys(b.subs ?? {})) if (!a.subs?.[s]) step(s, ''); }
      else for (const [d, l] of Object.entries(b.subDates ?? {})) for (const s of Object.keys(l)) if (!a.subDates?.[d]?.[s]) step(s, d);
    }
  }
  return out;
}

// ───────── Textes ─────────

const DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayText = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? DAY.format(new Date(`${d}T12:00:00Z`)) : '');
const whenText = (t: { date: string; startTime: string | null }) => dayText(t.date) + (t.startTime ? ` à ${t.startTime}` : '');
function moved(a: TaskData, b: TaskData): string {
  const from = start(a), to = start(b);
  if (a.date === b.date) return `${from ?? 'journée entière'} → ${to ?? 'journée entière'}`;
  return `${whenText({ date: a.date, startTime: from })} → ${whenText({ date: b.date, startTime: to })}`;
}
const cut = (s: string, n = 50) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const quote = (s: string) => `« ${cut(s.trim() || 'Sans titre')} »`;

function lineOf(list: Event[], name: string, rows: Records): string {
  const e = list[0], n = list.length;
  if (e.type === 'all') return `${e.members}/${e.members} · Tout le monde a fait ${quote(e.title)}`;
  if (e.type === 'member') return `${name} a ${e.left ? 'quitté' : 'rejoint'} le calendrier`;
  if (n > 1) {
    if (e.type === 'step') return list.every(x => x.taskId === e.taskId) ? `${name} a fait ${n} étapes de ${quote(e.title)}` : `${name} a fait ${n} étapes`;
    const verb = { new: 'ajouté', time: 'déplacé', deleted: 'supprimé', edit: 'modifié', done: 'fait' }[e.type];
    return `${name} a ${verb} ${n} tâches`;
  }
  const t = dataOf(rows[e.id]) as TaskData | null;
  switch (e.type) {
    case 'new': return `${name} a ${e.restored ? 'remis' : 'ajouté'} ${quote(e.title)}${t ? `, ${whenText({ date: t.date, startTime: start(t) })}` : ''}`;
    case 'time': return e.text ? `${name} a déplacé ${quote(e.title)} : ${e.text}` : `${name} a changé les dates de ${quote(e.title)}`;
    case 'deleted': return `${name} a supprimé ${quote(e.title)}`;
    case 'edit': return `${name} a modifié ${quote(e.title)}`;
    case 'done': return `${name} a fait ${quote(e.title)}`;
    case 'step': return `${name} a fait ${quote(e.sub ?? '')} (${cut(e.title, 40)})`;
  }
}

function payloadOf(events: Event[], rows: Records, space: string, now: number): PushPayload {
  const groups = new Map<string, Event[]>();
  for (const e of [...events].sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type))) {
    const k = e.type === 'all' || e.type === 'member' ? `${e.type}|${e.id}|${e.taskId}|${e.day}` : `${e.type}|${e.by}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const name = (m: string) => cut((dataOf(rows[`m:${m}`]) as MemberData | null)?.name || 'Quelqu’un', 30);
  const all = [...groups.values()], shown = all.length > 4 ? all.slice(0, 3) : all;
  const rest = all.slice(shown.length).reduce((n, g) => n + g.length, 0);
  const lines = shown.map(g => lineOf(g, name(g[0].by), rows));
  if (rest) lines.push(`et ${rest} autre${rest > 1 ? 's' : ''} nouveauté${rest > 1 ? 's' : ''}`);
  // Une seule tâche concernée : la notification l'ouvre
  const ids = new Set(events.map(e => e.taskId)), first = events.find(e => e.taskId);
  const url = ids.size === 1 && first?.taskId ? `/?tache=${encodeURIComponent(first.taskId)}${first.day ? `&jour=${first.day}` : ''}` : '/';
  return {
    title: cut((dataOf(rows.meta) as { name?: string } | null)?.name || 'Calendrier partagé', 40),
    body: lines.join('\n'), url: url.length <= 200 ? url : '/', tag: `cal-${space.slice(0, 8)}-${now}`, ttl: CALENDAR_TTL,
  };
}

// ───────── Envoi (appelé chaque minute par le cron) ─────────

/** Heure locale du destinataire, écrite comme si elle était en UTC : comparable aux heures des tâches */
function localNow(now: number, tz: string): Date {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(now).map(x => [x.type, x.value]));
  return new Date(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
}

async function deliver(target: Watcher['target'], payload: PushPayload): Promise<'ok' | 'gone' | 'error'> {
  if ('sub' in target) {
    const store = getStore();
    const subscription = await store.getSubscription(target.sub);
    if (!subscription) return 'gone';
    const result = await sendPush(subscription, payload);
    if (result === 'gone') await store.deleteSubscription(target.sub);
    return result;
  }
  try {
    const { title, body, url, tag } = payload;
    const res = await fetch(`${target.server}/api/push/relay`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ token: target.token, title, body, url, tag }),
    });
    return res.ok ? 'ok' : res.status === 410 ? 'gone' : 'error';
  } catch {
    return 'error';
  }
}

/** Envoie ce qui est prêt ; renvoie le nombre de notifications parties */
export async function flushCalendars(now: number): Promise<number> {
  const store = getStore();
  const due = await store.queueClaim(now, 50);
  let sent = 0;
  for (const entry of due) {
    // « espace » : tous les appareils ; « espace|appareil|essai » : ce qui avait été mis de côté pour lui
    const [space, device, tries] = entry.split('|');
    const [before, watchers, reads, rows] = await Promise.all([
      store.hashTake<Before>(device ? heldKey(space, device) : beforeKey(space)),
      store.hashGetAll<Watcher>(watchersKey(space)), store.hashGetAll<number>(readKey(space)), store.syncGetAll(space),
    ]);
    const events = eventsOf(before, rows);
    if (!events.length) continue;
    const targets = Object.entries(watchers).filter(([d]) => !device || d === device);
    const results = await Promise.all(targets.map(([d, w]) => notifyOne(space, d, w, before, events, rows, reads[d] ?? 0, now, Number(tries) || 0)));
    sent += results.filter(Boolean).length;
  }
  return sent;
}

async function notifyOne(space: string, device: string, w: Watcher, before: Record<string, Before>, events: Event[], rows: Records, readAt: number, now: number, tries: number): Promise<boolean> {
  const store = getStore();
  const forget = async () => { await store.hashDel(watchersKey(space), [device]); await store.hashDel(readKey(space), [device]); };
  const me = dataOf(rows[`m:${w.member}`]) as MemberData | null;
  if (now - w.at > FORGET_MS || me?.left) { await forget(); return false; }

  const local = localNow(now, w.tz), today = local.toISOString().slice(0, 10), hour = local.getUTCHours();
  const mine = events.filter(e => w.types.includes(e.type) && e.by !== w.member && e.receivedAt >= readAt
    && (!e.when.length || e.when.some(x => x.slice(0, 10) >= today))
    // « Tout le monde a fait » dit déjà que la dernière personne a fini
    && !(e.type === 'done' && w.types.includes('all') && events.some(o => o.type === 'all' && o.taskId === e.taskId && o.day === e.day)));
  if (!mine.length) return false;

  const later = async (list: Event[], at: number, n: number) => {
    await store.hashSetNew(heldKey(space, device), Object.fromEntries(list.map(e => [e.id, before[e.id]])));
    await store.queueAdd(`${space}|${device}|${n}`, at);
  };
  let ready = mine;
  if (hour >= QUIET_FROM || hour < QUIET_TO) {
    const soon = (e: Event) => e.when.some(x => { const d = Date.parse(`${x}:00Z`) - local.getTime(); return d >= 0 && d <= URGENT_MS; });
    ready = mine.filter(soon);
    const wait = mine.filter(e => !ready.includes(e));
    const minutes = ((QUIET_TO + 24 - hour) % 24) * 60 - local.getUTCMinutes();
    if (wait.length) await later(wait, now + minutes * 60_000, 0);
    if (!ready.length) return false;
  }
  const result = await deliver(w.target, payloadOf(ready, rows, space, now));
  if (result === 'gone') await forget();
  if (result === 'error' && tries + 1 < MAX_TRIES) await later(ready, now + RETRY_MS, tries + 1);
  return result === 'ok';
}
