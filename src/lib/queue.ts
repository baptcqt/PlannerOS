// File de micro-tâches (inspirée du Cockpit EDN) : une seule file, ordonnée, de toutes les étapes pas faites
// des « listes » (tâches à étapes de la boîte, ou en retard). On ne voit que la tâche en cours et les suivantes.
// L'ordre est porté par SubTask.rank (synchronisé avec la tâche) ; sans rang : ordre de création des listes
// puis ordre des étapes.
import { generateId } from './dateUtils';
import { copiesOf, stepDoneOn } from './queueLink';
import type { SubTask, TaskItem } from '@/types';

export interface QueueItem { task: TaskItem; sub: SubTask; rank: number }

/** Tâche à étapes de la boîte (sans date) ou d'un jour passé, pas récurrente, pas faite */
export function isStepTask(t: TaskItem, today: string): boolean {
  return t.source === 'user' && t.recurrence === 'none' && !t.completed && t.subtasks.length > 0 && (t.date === null || t.date < today);
}
/** Mise dans la file : choisi en glissant (queued) ; sans choix, une liste déjà commencée ou reprise d'un jour passé */
export function isQueued(t: TaskItem, today: string): boolean {
  if (t.queued !== undefined) return t.queued;
  return (t.date !== null && t.date < today) || t.subtasks.some(s => s.completed || s.rank !== undefined || (s.timeMs ?? 0) > 0);
}
/** Liste = tâche à étapes dans la file */
export function isList(t: TaskItem, today: string): boolean {
  return isStepTask(t, today) && isQueued(t, today);
}

/** Tâche sans étapes mise dans la file : une seule étape « solo » qui porte son nom */
export const isSolo = (t: TaskItem) => t.subtasks.length === 1 && !!t.subtasks[0].solo;
export const soloStep = (t: TaskItem, id: string): SubTask => ({ id, title: t.title, completed: false, solo: true });

export function listsOf(tasks: TaskItem[], today: string): TaskItem[] {
  return tasks.filter(t => isList(t, today)).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

export function progressOf(t: TaskItem): { done: number; total: number; pct: number; timeMs: number } {
  const total = t.subtasks.length;
  const done = t.subtasks.filter(s => s.completed).length;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0, timeMs: t.subtasks.reduce((a, s) => a + (s.timeMs ?? 0), 0) };
}

/** File ordonnée : étapes pas faites de toutes les listes (ou d'une seule tâche) */
export function queueOf(lists: TaskItem[]): QueueItem[] {
  const out: QueueItem[] = [];
  lists.forEach((task, li) => {
    task.subtasks.forEach((sub, si) => {
      if (sub.completed) return;
      out.push({ task, sub, rank: sub.rank ?? li * 1000 + si });
    });
  });
  // Égalité : ordre des listes puis des étapes (stable)
  return out.sort((a, b) => a.rank - b.rank);
}

/**
 * Nouvel ordre d'un sous-ensemble (vue filtrée) : on redistribue les rangs que ce sous-ensemble occupait déjà,
 * dans le nouvel ordre. Les autres listes gardent leur place entre elles.
 * Renvoie les tâches modifiées (étapes avec nouveau rang).
 */
export function reorderUpdates(all: QueueItem[], subsetNewOrder: QueueItem[]): Map<string, SubTask[]> {
  const ids = new Set(subsetNewOrder.map(x => x.sub.id));
  // Rangs explicites pour toute la file (évite les égalités entre rangs implicites)
  const full = all.map((x, i) => ({ ...x, rank: i * 10 }));
  const slots = full.filter(x => ids.has(x.sub.id)).map(x => x.rank).sort((a, b) => a - b);
  const newRank = new Map<string, number>();
  full.forEach(x => { if (!ids.has(x.sub.id)) newRank.set(x.sub.id, x.rank); });
  subsetNewOrder.forEach((x, i) => newRank.set(x.sub.id, slots[i]));
  return withRanks(all, newRank);
}

/** Rang pour une nouvelle étape ajoutée à la file */
export function rankFor(all: QueueItem[], where: 'now' | 'next' | 'end'): number {
  if (!all.length) return 0;
  if (where === 'now') return all[0].rank - 5;
  if (where === 'next') return all.length > 1 ? (all[0].rank + all[1].rank) / 2 : all[0].rank + 5;
  return all[all.length - 1].rank + 10;
}

function withRanks(all: QueueItem[], ranks: Map<string, number>): Map<string, SubTask[]> {
  const out = new Map<string, SubTask[]>();
  const tasks = new Map(all.map(x => [x.task.id, x.task]));
  for (const t of tasks.values()) {
    let changed = false;
    const subs = t.subtasks.map(s => {
      const r = ranks.get(s.id);
      if (r === undefined || r === s.rank) return s;
      changed = true;
      return { ...s, rank: r };
    });
    if (changed) out.set(t.id, subs);
  }
  return out;
}

export function fmtMs(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 1) return ms > 0 ? '< 1 min' : '0 min';
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
}

// ───────── Depuis l'agenda ─────────
// La tâche garde sa place et son horaire : la file reçoit une copie sans date.

/** Copie encore à faire dans la file pour ce jour-là, s'il y en a une */
export const queuedCopy = (tasks: TaskItem[], task: TaskItem, day: string): TaskItem | undefined =>
  copiesOf(tasks, task, day).find(t => !t.completed && t.subtasks.some(x => !x.completed));

export function copyForQueue(task: TaskItem, day: string): TaskItem {
  const now = Date.now();
  return {
    ...task, id: generateId(), date: null, startTime: null, isAllDay: false, recurrence: 'none', recurrenceDays: undefined, recurrenceEnd: undefined,
    alerts: [], completed: false, completedDates: [], completionTimes: undefined, subtaskDates: undefined, excludedDates: undefined, fixedTime: undefined, anchor: undefined, sharedCal: undefined, sharedDeleted: undefined,
    externalId: undefined, feedId: undefined, focusMode: undefined, queued: true, fromTaskId: task.id.split('__')[0], fromDate: day, source: 'user',
    // Avec étapes : les mêmes, déjà cochées si elles le sont dans l'agenda ; sans étapes : une seule, au nom de la tâche
    subtasks: task.subtasks.length ? task.subtasks.map(x => ({ id: generateId(), title: x.title, completed: stepDoneOn(task, x, day), fromId: x.id })) : [soloStep(task, generateId())],
    createdAt: now, updatedAt: now,
  };
}
