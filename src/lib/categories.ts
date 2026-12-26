// Catégories (labels) des tâches : celles par défaut et celles créées pour un projet.
// Une catégorie donne la couleur et l'icône par défaut d'une tâche, et sert au filtre de l'agenda.
import type { AppSettings, TaskCategory, TaskItem } from '@/types';

export const DEFAULT_CATEGORIES: TaskCategory[] = [
  { id: 'travail', name: 'Travail', color: '#3B82F6', icon: 'Briefcase', builtin: true },
  { id: 'etudes', name: 'Études', color: '#A78BFA', icon: 'GraduationCap', builtin: true },
  { id: 'sport', name: 'Sport', color: '#65A30D', icon: 'Dumbbell', builtin: true },
  { id: 'sante', name: 'Santé', color: '#10B981', icon: 'HeartPulse', builtin: true },
  { id: 'perso', name: 'Perso', color: '#F59E0B', icon: 'User', builtin: true },
  { id: 'social', name: 'Social', color: '#F27979', icon: 'Users', builtin: true },
  { id: 'maison', name: 'Maison', color: '#EAB308', icon: 'Home', builtin: true },
  { id: 'loisirs', name: 'Loisirs', color: '#EC4899', icon: 'Gamepad2', builtin: true },
  { id: 'admin', name: 'Administratif', color: '#94A3B8', icon: 'FileText', builtin: true },
];

/** Valeur du filtre pour les tâches sans catégorie */
export const NO_CATEGORY = 'none';

/** Valeur du filtre pour un calendrier partagé */
export const calFilterId = (cal: string) => `cal:${cal}`;
/** … pour un abonnement (Google, iCloud) */
export const feedFilterId = (feed: string) => `feed:${feed}`;

/** La tâche est-elle affichée (`hidden` : calendriers décochés ; vide = tout) ? */
export function isShown(task: TaskItem, hidden: string[] | undefined): boolean {
  if (!hidden?.length) return true;
  if (task.sharedCal) return !hidden.includes(calFilterId(task.sharedCal));
  if (task.source === 'calendar_ics' && task.feedId) {
    return !hidden.includes(feedFilterId(task.feedId)) && !(task.categoryId && hidden.includes(task.categoryId));
  }
  return !hidden.includes(task.categoryId ?? NO_CATEGORY);
}

/** Ancien réglage (liste de ce qui est affiché) → calendriers décochés */
export function hiddenFromFilter(s: AppSettings): string[] {
  const all = [...(s.categories ?? []).map(c => c.id), NO_CATEGORY, ...s.sharedCalendars.map(c => calFilterId(c.id)), ...(s.calendarFeeds ?? []).map(f => feedFilterId(f.id))];
  return all.filter(id => !s.agendaFilter.includes(id));
}

/** Catégorie des séances de sport (celle par défaut, même renommée ; sinon une catégorie nommée « Sport ») */
export function sportCategory(categories: TaskCategory[] | undefined): TaskCategory | undefined {
  return categories?.find(c => c.id === 'sport') ?? categories?.find(c => c.name.trim().toLowerCase() === 'sport');
}
