// File ↔ agenda : une tâche mise dans la file depuis l'agenda y est une copie, liée à sa tâche (et à son jour,
// pour une tâche qui se répète). Finir l'une coche l'autre, étape par étape aussi. La tâche ne quitte jamais l'agenda.
import type { SubTask, TaskItem } from '@/types';

type Patch = { id: string; updates: Partial<TaskItem> };
const base = (id: string) => id.split('__')[0];

export const doneOn = (t: TaskItem, day: string) => (t.recurrence !== 'none' ? (t.completedDates ?? []).includes(day) : t.completed);
export const stepDoneOn = (t: TaskItem, s: SubTask, day: string) => (t.recurrence !== 'none' ? (t.subtaskDates?.[day] ?? []).includes(s.id) : s.completed);

/** Tâche de l'agenda d'où vient une copie, et le jour à cocher */
function originOf(tasks: TaskItem[], copy: TaskItem): { task: TaskItem; day: string } | null {
  if (!copy.fromTaskId) return null;
  const task = tasks.find(t => t.id === base(copy.fromTaskId!));
  const day = task && (task.recurrence === 'none' ? task.date ?? copy.fromDate : copy.fromDate);
  return task && day ? { task, day } : null;
}
export const copiesOf = (tasks: TaskItem[], task: TaskItem, day: string) =>
  tasks.filter(t => t.fromTaskId && base(t.fromTaskId) === base(task.id) && t.date === null && t.queued && (task.recurrence === 'none' || t.fromDate === day));

function withDone(t: TaskItem, day: string, done: boolean): Partial<TaskItem> {
  const completionTimes = { ...(t.completionTimes ?? {}) };
  if (done) completionTimes[day] = Date.now(); else delete completionTimes[day];
  return t.recurrence === 'none' ? { completed: done, completionTimes }
    : { completionTimes, completedDates: done ? [...(t.completedDates ?? []), day] : (t.completedDates ?? []).filter(d => d !== day) };
}

/** Tâche cochée ou décochée : ce qui change de l'autre côté */
export function mirrorDone(tasks: TaskItem[], id: string, day: string, done: boolean): Patch[] {
  const me = tasks.find(t => t.id === id);
  if (!me) return [];
  const from = originOf(tasks, me);
  if (from) return doneOn(from.task, from.day) === done ? [] : [{ id: from.task.id, updates: withDone(from.task, from.day, done) }];
  return copiesOf(tasks, me, day)
    // Décochée dans l'agenda : la copie ne revient que s'il lui reste des étapes à faire
    .filter(c => c.completed !== done && (done || c.subtasks.some(s => !s.completed)))
    .map(c => ({ id: c.id, updates: withDone(c, day, done) }));
}

/** Étapes cochées ou décochées (`before` → `after`) : les mêmes de l'autre côté */
export function mirrorSteps(tasks: TaskItem[], before: TaskItem, after: TaskItem): Patch[] {
  const from = originOf(tasks, after);
  if (from) {
    const changed = after.subtasks.filter(s => !s.solo && s.completed !== !!before.subtasks.find(b => b.id === s.id)?.completed);
    if (!changed.length) return [];
    const { task, day } = from;
    const want = new Map(changed.flatMap(s => { const o = task.subtasks.find(x => x.id === s.fromId); return o ? [[o.id, s.completed] as const] : []; }));
    if (!want.size) return [];
    if (task.recurrence === 'none') return [{ id: task.id, updates: { subtasks: task.subtasks.map(s => (want.has(s.id) ? { ...s, completed: want.get(s.id)! } : s)) } }];
    const ids = new Set(task.subtaskDates?.[day] ?? []);
    want.forEach((on, sid) => { if (on) ids.add(sid); else ids.delete(sid); });
    return [{ id: task.id, updates: { subtaskDates: { ...(task.subtaskDates ?? {}), [day]: [...ids] } } }];
  }
  return tasks.filter(c => c.fromTaskId && base(c.fromTaskId) === after.id && c.date === null && c.queued && !c.completed).flatMap(c => {
    const day = after.recurrence === 'none' ? after.date ?? '' : c.fromDate ?? '';
    let touched = false;
    const subtasks = c.subtasks.map(s => {
      const o = after.subtasks.find(x => x.id === s.fromId), b = before.subtasks.find(x => x.id === s.fromId);
      if (!o || !b) return s;
      const now = stepDoneOn(after, o, day);
      if (now === stepDoneOn(before, b, day) || now === s.completed) return s;
      touched = true;
      return { ...s, completed: now };
    });
    return touched ? [{ id: c.id, updates: { subtasks } }] : [];
  });
}
