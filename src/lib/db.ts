// Base de données Dexie.js pour la persistance locale IndexedDB
import { DEFAULT_CATEGORIES } from './categories';
import { DEFAULT_TEMPLATES } from './templates';
import Dexie, { type Table } from 'dexie';
import type { TaskItem, AppSettings } from '@/types';
import { toLocalDateStr } from './dateUtils';

const DEFAULT_SETTINGS: AppSettings = {
  displayName: null,
  sharedCalendars: [],
  accentColor: '#3B82F6',
  customPalette: ['#F27979', '#F59E0B', '#EAB308', '#65A30D', '#3B82F6', '#10B981', '#991B1B'],
  themeMode: 'dark',
  displayDensity: 'complete',
  fontFamily: 'system',
  appIconTheme: 'night',
  soundEnabled: true,
  soundPreset: 'pop',
  hapticsEnabled: true,
  firstDayOfWeek: 'monday',
  language: 'fr',
  morningPlanEnabled: true,
  morningPlanTime: '07:30',
  overdueRemindersEnabled: true,
  pushEnabled: false,
  energyMonitorEnabled: true,
  dailyEnergyBudget: 12,
  nlpEnabled: true,
  smartColorEnabled: true,
  smartIconsEnabled: true,
  smartSuggestionsEnabled: true,
  aiAssistantVisible: true,
  rescheduleReminderTime: '21:00',
  includeRecurringInReschedule: false,
  includeAllDayInReschedule: false,
  apiKey: '',
  aiProfile: '',
  apiProvider: 'gemini',
  cycleEnabled: false,
  cycleLastPeriodStart: null,
  cycleLength: 28,
  periodLength: 5,
  calendarFeeds: [],
  syncCode: null,
  categories: DEFAULT_CATEGORIES,
  agendaFilter: [],
  agendaHidden: [],
  templates: DEFAULT_TEMPLATES,
  labsEnabled: false,
};

/** Trace d'une tâche supprimée, pour propager la suppression aux autres appareils. */
export interface TaskDeletion {
  id: string;
  deletedAt: number;
}

class RoutineDB extends Dexie {
  tasks!: Table<TaskItem>;
  settings!: Table<AppSettings & { id: number }>;
  deletions!: Table<TaskDeletion>;
  /** Séances importées de Hevy */
  workouts!: Table<import('@/sport/hevy').StoredWorkout, string>;
  /** Journal du temps réellement travaillé en mode Focus */
  focusLogs!: Table<import('./focusLogs').FocusLog, string>;
  /** Calendriers partagés : dernière version connue de chaque élément */
  shared!: Table<import('./shared').SharedRow, string>;

  constructor() {
    super('RoutineDB');
    this.version(1).stores({
      tasks: 'id, date, startTime, recurrence, completed, source',
      settings: 'id',
    });
    this.version(2).stores({
      tasks: 'id, date, startTime, recurrence, completed, source',
      settings: 'id',
      deletions: 'id',
    });

    this.version(3).stores({
      tasks: 'id, date, startTime, recurrence, completed, source',
      settings: 'id',
      deletions: 'id',
      workouts: 'id, start_time',
    });

    // Journal Focus (table dédiée, sans toucher au schéma des tâches)
    this.version(4).stores({
      tasks: 'id, date, startTime, recurrence, completed, source',
      settings: 'id',
      deletions: 'id',
      workouts: 'id, start_time',
      focusLogs: 'id, taskId, occurrenceDate, endedAt',
    });

    this.version(5).stores({
      tasks: 'id, date, startTime, recurrence, completed, source',
      settings: 'id',
      deletions: 'id',
      workouts: 'id, start_time',
      focusLogs: 'id, taskId, occurrenceDate, endedAt',
      shared: 'key, cal',
    });

    // Horodatage de chaque modification (synchro entre appareils : la plus
    // récente l'emporte). Une écriture qui fournit déjà updatedAt (données
    // reçues d'un autre appareil) le conserve.
    this.tasks.hook('creating', (_key, obj) => {
      if (obj.updatedAt === undefined) obj.updatedAt = Date.now();
    });
    this.tasks.hook('updating', (mods) => {
      if ((mods as Partial<TaskItem>).updatedAt === undefined) return { updatedAt: Date.now() };
      return undefined;
    });
  }
}

export const db = new RoutineDB();

// Initialise les données de démo au tout premier lancement uniquement.
// Les paramètres sont créés au premier lancement : s'ils existent, l'utilisateur
// a déjà utilisé l'app, et une base vide signifie qu'il a tout supprimé.

// Récupère ou crée les paramètres par défaut (fusionne avec les nouveaux champs)
export async function getSettings(): Promise<AppSettings> {
  const record = await db.settings.get(1);
  if (!record) {
    await db.settings.add({ ...DEFAULT_SETTINGS, id: 1 });
    return DEFAULT_SETTINGS;
  }
  const { id: _id, ...stored } = record;
  return { ...DEFAULT_SETTINGS, ...stored } as AppSettings;
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await db.settings.put({ ...settings, id: 1 });
}

export { DEFAULT_SETTINGS };
