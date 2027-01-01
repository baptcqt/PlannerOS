// Routine d'une séance prévue, et séance de musculation du jour (prévue aujourd'hui, ou déplacée à aujourd'hui).
import { parseISO } from 'date-fns';
import type { TaskItem } from '@/types';
import type { HevyWorkout } from '../hevy';
import { plannedType, weekSessions, type Session, type SportPlan } from '../plan';
import { dayRoutine } from './store';
import { isGymType, type Items, type Routine } from './types';

/** Routine du jour prévu. Le type du jour décide : un appareil pas à jour a pu mettre une course à la place */
export const plannedRoutine = (items: Items, plan: SportPlan, date: string | null): Routine | null => {
  const type = date && plannedType(plan, date);
  return type && isGymType(type) ? dayRoutine(items, parseISO(date).getDay()) : null;
};
/** Jour où la séance doit se faire : celui de sa tâche si elle a été déplacée */
export const doDate = (s: Session) => (s.task?.sportFor === s.plannedDate && s.task?.date) || s.plannedDate;

export function todayStrength(plan: SportPlan, units: HevyWorkout[], tasks: TaskItem[], today: string): Session | null {
  const moved = tasks.filter(t => t.date === today && t.sportFor && t.sportFor !== today).map(t => t.sportFor!);
  const list = weekSessions(plan, units, tasks, [...new Set([today, ...moved])], today).filter(s => s.kind === 'planned' && isGymType(s.type));
  return list.find(s => s.state !== 'done' && doDate(s) === today) ?? list.find(s => s.state === 'done' && s.plannedDate === today) ?? null;
}
