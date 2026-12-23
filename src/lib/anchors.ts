// Heure de se lever / Heure de se coucher : deux tâches quotidiennes gérées par l'app (ids fixes, couleurs réservées).
// Elles s'affichent comme les autres tâches mais ne colorent jamais les points du calendrier.
// Créées avec une version très ancienne (1) : la moindre version déjà synchronisée (modif ou suppression) l'emporte,
// donc une nouvelle installation ne fait plus réapparaître ce qu'on avait supprimé ou modifié.
import type { TaskItem } from '@/types';
import { db } from '@/lib/db';

export type Anchor = 'wake' | 'sleep';
export const ANCHOR_COLORS: Record<Anchor, string> = { wake: '#FB7A3C', sleep: '#6366F1' };
export const ANCHOR_ID: Record<Anchor, string> = { wake: 'anchor-wake', sleep: 'anchor-sleep' };
const RESERVED = new Set(Object.values(ANCHOR_COLORS).map(c => c.toLowerCase()));
/** Couleur réservée au réveil / coucher : pas proposée aux autres tâches */
export const isReservedColor = (c: string) => RESERVED.has(c.toLowerCase());

/** Anciennes tâches d'exemple, recréées à chaque installation avant cette version */
const LEGACY = { wake: 'demo-wake-up', relax: 'demo-relax' };

/** Tâche qui revient (presque) tous les jours : pas de point dans le calendrier, sauf réglage */
export function isRoutine(t: TaskItem): boolean {
  if (t.anchor) return true;
  if (t.recurrence === 'daily' || t.recurrence === 'weekdays') return true;
  return t.recurrence === 'custom' && (t.recurrenceDays?.length ?? 0) >= 5;
}

/** Couleurs des points d'un jour (3 au plus) */
export function dotColors(dayTasks: TaskItem[], withRoutines: boolean | undefined): string[] {
  return [...new Set(dayTasks.filter(t => !t.anchor && (withRoutines || !isRoutine(t))).map(t => t.color))].slice(0, 3);
}

const addMin = (hhmm: string, min: number) => {
  const [h, m] = hhmm.split(':').map(Number);
  const t = (h * 60 + m + min) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

function anchorTask(kind: Anchor, time: string): TaskItem {
  return {
    id: ANCHOR_ID[kind], anchor: kind,
    title: kind === 'wake' ? 'Heure de se lever' : 'Heure de se coucher', notes: '',
    date: '2026-01-01', startTime: time, durationMinutes: 15, isAllDay: false,
    completed: false, completedDates: [], color: ANCHOR_COLORS[kind], icon: kind === 'wake' ? 'AlarmClock' : 'Moon',
    recurrence: 'daily', alerts: [0], energyLevel: kind === 'wake' ? 1 : -1, subtasks: [], source: 'user',
    fixedTime: true, createdAt: 1, updatedAt: 1,
  };
}

/**
 * Remplace les anciennes tâches d'exemple (heure reprise) et crée le réveil / coucher s'ils n'existent pas
 * et n'ont jamais été supprimés. Renvoie true si quelque chose a changé.
 */
export async function ensureAnchors(): Promise<boolean> {
  let changed = false;
  await db.transaction('rw', db.tasks, db.deletions, async () => {
    const [oldWake, oldRelax] = await Promise.all([db.tasks.get(LEGACY.wake), db.tasks.get(LEGACY.relax)]);
    const wakeTime = oldWake?.startTime ?? '07:30';
    const sleepTime = oldRelax?.startTime ? addMin(oldRelax.startTime, oldRelax.durationMinutes || 60) : '23:00';
    for (const [kind, time] of [['wake', wakeTime], ['sleep', sleepTime]] as [Anchor, string][]) {
      const id = ANCHOR_ID[kind];
      const cur = await db.tasks.get(id);
      const gone = await db.deletions.get(id);
      if (!cur && !gone) { await db.tasks.add(anchorTask(kind, time)); changed = true; }
      // Jamais modifié (version 1) et l'ancienne tâche avait une heure : on la reprend
      else if (cur && (cur.updatedAt ?? 0) <= 2 && (kind === 'wake' ? oldWake : oldRelax) && cur.startTime !== time) {
        await db.tasks.update(id, { startTime: time, updatedAt: 2 }); changed = true;
      }
    }
    // Anciennes tâches d'exemple : supprimées partout (la suppression part au serveur à la prochaine synchro)
    for (const id of [LEGACY.wake, LEGACY.relax]) {
      if (await db.tasks.get(id)) {
        await db.tasks.delete(id);
        await db.deletions.put({ id, deletedAt: Date.now() });
        changed = true;
      }
    }
  });
  return changed;
}
