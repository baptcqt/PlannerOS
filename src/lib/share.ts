// Partage d'une ou plusieurs tâches par lien : tout est dans le lien, après « # ». Cette partie n'est jamais
// envoyée au serveur : aucune fonction Vercel, rien de stocké. La personne qui l'ouvre en reçoit une copie.
import { create } from 'zustand';
import { parseISO, isValid, format } from 'date-fns';
import { fr } from 'date-fns/locale';
import type { TaskItem, TaskRecurrence } from '@/types';
import { DEFAULT_CATEGORIES } from '@/lib/categories';
import { MAX_LINK, MAX_LOCATION, safeLink } from '@/lib/places';
import { isReservedColor } from '@/lib/anchors';
import { generateId, toLocalDateStr } from '@/lib/dateUtils';

const HASH_KEY = 'tache';
const LINK_RE = /#tache=([zj][A-Za-z0-9_-]+)/;
const MAX_CODE = 40_000;
const MAX_JSON = 60_000;
const MAX = { title: 200, notes: 5000, steps: 60, step: 200 };
const RECURRENCES: TaskRecurrence[] = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'custom'];

/** Ce qui voyage dans le lien : jamais les coches, les rappels, l'énergie ni les identifiants */
export interface SharedTask {
  title: string;
  notes: string;
  location?: string;
  link?: string;
  date: string | null;
  startTime: string | null;
  durationMinutes: number;
  isAllDay: boolean;
  color: string;
  icon: string;
  recurrence: TaskRecurrence;
  recurrenceDays?: number[];
  recurrenceEnd?: string;
  steps: string[];
  /** Seulement une catégorie fournie par l'app (les autres n'existent pas chez la personne) */
  categoryId?: string;
  /** Nom choisi par la personne qui partage (déclaratif, pas de compte) */
  by?: string;
}

export const MAX_NAME = 30;
export const cleanName = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

// ───────── Encodage ─────────

function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64Url(code: string): Uint8Array<ArrayBuffer> {
  const s = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
/** Lit un flux en s'arrêtant au-delà de `max` octets (lien piégé) */
async function readAll(stream: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { void reader.cancel().catch(() => undefined); throw new Error('trop long'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** Tâche → contenu du lien. `occurrence` : une seule date d'une tâche récurrente */
export function toShared(task: TaskItem, by: string, occurrence?: string): SharedTask {
  const single = occurrence !== undefined || task.recurrence === 'none';
  return {
    title: task.title.slice(0, MAX.title),
    notes: (task.notes ?? '').slice(0, MAX.notes),
    location: task.location?.slice(0, MAX_LOCATION) || undefined, link: task.link?.slice(0, MAX_LINK) || undefined,
    date: occurrence ?? task.date,
    startTime: task.isAllDay ? null : task.startTime,
    durationMinutes: task.durationMinutes,
    isAllDay: task.isAllDay,
    color: task.color,
    icon: task.icon,
    recurrence: single ? 'none' : task.recurrence,
    recurrenceDays: single ? undefined : task.recurrenceDays,
    recurrenceEnd: single ? undefined : task.recurrenceEnd,
    steps: task.subtasks.filter(s => !s.solo).slice(0, MAX.steps).map(s => s.title.slice(0, MAX.step)),
    categoryId: DEFAULT_CATEGORIES.some(c => c.id === task.categoryId) ? task.categoryId : undefined,
    by: cleanName(by) || undefined,
  };
}

/** Au plus dans un lien */
const MAX_TASKS = 50;

// Clés courtes et valeurs par défaut omises : lien plus court
const pack = (t: SharedTask) => ({
    t: t.title, n: t.notes || undefined, o: t.location, u: t.link, d: t.date ?? undefined, h: t.startTime ?? undefined, m: t.durationMinutes,
    a: t.isAllDay ? 1 : undefined, c: t.color, i: t.icon, r: t.recurrence === 'none' ? undefined : t.recurrence,
    j: t.recurrenceDays, e: t.recurrenceEnd, s: t.steps.length ? t.steps : undefined, k: t.categoryId, p: t.by,
});

/** Une tâche : l'objet seul (lisible par les versions précédentes) ; plusieurs : { l: [...], p: nom }. null : trop long */
export async function buildShareLink(list: SharedTask[]): Promise<string | null> {
  if (!list.length || list.length > MAX_TASKS) return null;
  const compact = list.length === 1 ? pack(list[0]) : { l: list.map(t => ({ ...pack(t), p: undefined })), p: list[0].by };
  const raw = new TextEncoder().encode(JSON.stringify(compact));
  if (raw.length > MAX_JSON) return null;
  let code = `j${toBase64Url(raw)}`;
  if (typeof CompressionStream !== 'undefined') {
    try {
      const zipped = await readAll(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw')), MAX_JSON);
      const z = `z${toBase64Url(zipped)}`;
      if (z.length < code.length) code = z;
    } catch { /* navigateur sans deflate-raw : lien non compressé */ }
  }
  return code.length > MAX_CODE ? null : `${window.location.origin}/#${HASH_KEY}=${code}`;
}

// ───────── Lecture (contenu venu de l'extérieur : tout est vérifié) ─────────

export const hasShareLink = (text: string) => LINK_RE.test(text);

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

function unpack(x: unknown, by: unknown): SharedTask | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const title = str(o.t, MAX.title).trim();
  if (!title) return null;
  const date = typeof o.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.d) && isValid(parseISO(o.d)) ? o.d : null;
  const isAllDay = date !== null && o.a === 1;
  const time = date && !isAllDay && typeof o.h === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(o.h) ? o.h : null;
  const days = Array.isArray(o.j) ? [...new Set(o.j.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
  let recurrence = date ? RECURRENCES.find(r => r === o.r) ?? 'none' : 'none';
  if (recurrence === 'custom' && !days.length) recurrence = 'none';
  const until = recurrence !== 'none' && typeof o.e === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.e) && isValid(parseISO(o.e)) && o.e >= date! ? o.e : undefined;
  const color = typeof o.c === 'string' && /^#[0-9a-f]{6}$/i.test(o.c) && !isReservedColor(o.c) ? o.c : '#3B82F6';
  return {
    title, date, isAllDay, startTime: time, color, recurrence,
    notes: str(o.n, MAX.notes),
    location: str(o.o, MAX_LOCATION).trim() || undefined, link: safeLink(o.u) ?? undefined,
    durationMinutes: typeof o.m === 'number' && o.m >= 1 && o.m <= 1440 ? Math.round(o.m) : 30,
    icon: typeof o.i === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(o.i) ? o.i : 'CheckCircle2',
    recurrenceDays: recurrence === 'custom' ? days : undefined,
    recurrenceEnd: until,
    steps: Array.isArray(o.s) ? o.s.slice(0, MAX.steps).map(s => str(s, MAX.step).trim()).filter(Boolean) : [],
    categoryId: DEFAULT_CATEGORIES.find(c => c.id === o.k)?.id,
    by: cleanName(str(by, 200)) || undefined,
  };
}

export async function parseShareLink(text: string): Promise<SharedTask[] | null> {
  const code = text.match(LINK_RE)?.[1];
  if (!code || code.length > MAX_CODE) return null;
  try {
    const bytes = fromBase64Url(code.slice(1));
    const raw = code[0] === 'z'
      ? await readAll(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')), MAX_JSON)
      : bytes;
    const o = JSON.parse(new TextDecoder().decode(raw)) as Record<string, unknown> | null;
    const many = Array.isArray(o?.l) ? o.l.slice(0, MAX_TASKS) as unknown[] : [o];
    const list = many.flatMap(x => unpack(x, o?.p) ?? []);
    return list.length ? list : null;
  } catch {
    return null;
  }
}

/** Empreinte du contenu : reconnaît une tâche déjà ajoutée depuis le même lien */
export function shareKey(t: SharedTask): string {
  const s = JSON.stringify([t.title, t.notes, t.date, t.startTime, t.durationMinutes, t.recurrence, t.recurrenceDays, t.steps, ...(t.recurrenceEnd ? [t.recurrenceEnd] : [])]);
  let h1 = 5381, h2 = 52711;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = (h1 * 33) ^ c; h2 = (h2 * 31) ^ c; }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

/** Contenu du lien → nouvelle tâche, dans l'agenda ou dans la boîte */
export function fromShared(t: SharedTask, to: 'agenda' | 'inbox', categoryIds: string[]): TaskItem {
  const planned = to === 'agenda' && t.date !== null;
  return {
    id: generateId(), title: t.title, notes: t.notes, location: t.location, link: t.link,
    date: planned ? t.date : null, startTime: planned ? t.startTime : null, isAllDay: planned && t.isAllDay,
    durationMinutes: t.durationMinutes, completed: false, completedDates: [], color: t.color, icon: t.icon,
    recurrence: planned ? t.recurrence : 'none', recurrenceDays: planned ? t.recurrenceDays : undefined, recurrenceEnd: planned ? t.recurrenceEnd : undefined,
    alerts: planned && t.startTime ? [0] : [], energyLevel: 1,
    subtasks: t.steps.map(title => ({ id: generateId(), title, completed: false })),
    categoryId: t.categoryId && categoryIds.includes(t.categoryId) ? t.categoryId : undefined,
    sharedKey: shareKey(t), sharedBy: t.by, source: 'user', createdAt: Date.now(),
  };
}

/** « mar. 23 décembre · 14:00 » ; `absolute` : jamais « Aujourd'hui » (message lu un autre jour) */
export function sharedWhen(t: SharedTask, absolute = false): string {
  if (!t.date) return 'Sans date';
  const day = !absolute && t.date === toLocalDateStr() ? "Aujourd'hui" : format(parseISO(t.date), 'EEE d MMMM', { locale: fr });
  return `${day} · ${t.isAllDay ? 'journée entière' : t.startTime ?? 'sans heure'}`;
}

/** Ouvre le partage du téléphone, ou copie le lien. 'cancelled' : la personne a refermé le menu */
export async function shareTasks(list: SharedTask[]): Promise<'shared' | 'copied' | 'cancelled' | 'error' | 'toolong'> {
  const url = await buildShareLink(list);
  if (!url) return 'toolong';
  const line = (t: SharedTask) => (t.date ? `${t.title} (${sharedWhen(t, true)})` : t.title);
  const text = list.length === 1 ? line(list[0])
    : `${list.length} tâches :\n${list.slice(0, 5).map(t => `• ${line(t)}`).join('\n')}${list.length > 5 ? `\n… et ${list.length - 5} autre${list.length > 6 ? 's' : ''}` : ''}`;
  // Ordinateur : copier est plus rapide que le menu de partage du système
  if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: list.length === 1 ? list[0].title : `${list.length} tâches`, text, url });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'error';
  }
}

// ───────── Aperçu d'une tâche reçue ─────────

interface ShareState {
  /** null : fermé ; tasks null : lien illisible */
  incoming: { tasks: SharedTask[] | null; link: string; pasted: boolean } | null;
  /** `pasted` : collé dans l'app (sinon, lien ouvert dans le navigateur) */
  open: (text: string, pasted?: boolean) => Promise<void>;
  close: () => void;
}
export const useShare = create<ShareState>()(set => ({
  incoming: null,
  open: async (text, pasted = false) => {
    const code = text.match(LINK_RE)?.[1] ?? '';
    set({ incoming: { tasks: await parseShareLink(text), link: `${window.location.origin}/#${HASH_KEY}=${code}`, pasted } });
  },
  close: () => set({ incoming: null }),
}));

/** Lien ouvert dans l'app : affiche l'aperçu et nettoie l'adresse (recharger ne le rouvre pas) */
export function readShareHash(): void {
  const hash = window.location.hash;
  if (!hash.startsWith(`#${HASH_KEY}=`)) return;
  window.history.replaceState({}, '', window.location.pathname + window.location.search);
  void useShare.getState().open(hash);
}
