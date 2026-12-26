// Ouvrir Paramètres directement sur une page (ex. Calendriers › Abonnement, depuis l'agenda)
import { useAppStore } from '@/store/useAppStore';

let wanted: 'calendars' | null = null;
export function openSettingsPage(page: 'calendars') { wanted = page; useAppStore.getState().setActiveTab('settings'); }
/** Lue une seule fois, à l'ouverture de l'écran */
export function takeSettingsPage() { const p = wanted; if (p) queueMicrotask(() => { wanted = null; }); return p; }
