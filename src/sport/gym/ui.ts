// Où l'on est dans l'onglet Sport (page de la bulle, sous-onglet du Carnet) et ce que le bouton + ou un autre onglet
// demande d'ouvrir. Léger exprès : lu par la barre du bas et l'Agenda, sans charger le catalogue.
import { create } from 'zustand';
import { primeKeyboard } from '@/lib/keyboard';
import { useAppStore } from '@/store/useAppStore';
import { useSportStore } from '../useSportStore';

export type SportPage = 'calendar' | 'train' | 'book';
export type BookTab = 'stats' | 'routines' | 'exos' | 'measures';
/** Séance à lancer : routine (null : libre), type, et jour à rattraper pour une séance passée */
export interface StartRequest { rt: string | null; type: 'gym' | 'street' }

interface SportUI {
  page: SportPage;
  tab: BookTab;
  /** Feuille à créer demandée par le bouton + */
  create: 'routine' | 'exo' | 'measures' | null;
  start: StartRequest | null;
  /** Calendrier de la flamme (rond en bas à gauche) */
  flame: boolean;
  setFlame: (open: boolean) => void;
  /** Fiche d'un exercice ouverte */
  exo: string | null;
  /** Séance ouverte par-dessus (historique d'un exercice) */
  view: string | null;
  go: (page: SportPage, tab?: BookTab) => void;
  /** Bouton + : ajoute ce que montre la page */
  plus: () => void;
  done: () => void;
  openExo: (id: string | null) => void;
  openView: (workoutId: string | null) => void;
  /** Lance une séance depuis n'importe quel onglet */
  launch: (r: StartRequest) => void;
}

export const useSportUI = create<SportUI>((set, get) => ({
  page: 'calendar', tab: 'routines', create: null, start: null, flame: false, exo: null, view: null,
  setFlame: (flame) => set(s => ({ flame, page: flame ? 'calendar' : s.page })),
  go: (page, tab) => set(s => ({ page, tab: tab ?? s.tab, create: null })),
  plus: () => {
    const { page, tab } = get();
    if (page === 'train') set({ start: { rt: null, type: 'gym' } });
    else if (page === 'book' && tab !== 'stats') {
      if (tab === 'exos') primeKeyboard('text');
      set({ create: tab === 'routines' ? 'routine' : tab === 'exos' ? 'exo' : 'measures' });
    } else useSportStore.getState().openActivityForm(null);
  },
  done: () => set({ create: null, start: null }),
  openExo: (exo) => set({ exo, view: null }),
  openView: (view) => set({ view }),
  launch: (start) => { set({ start }); useAppStore.getState().setActiveTab('sport'); },
}));
/** Ce que dit le bouton + au lecteur d'écran */
export const plusLabel = (s: Pick<SportUI, 'page' | 'tab'>) =>
  s.page === 'train' ? 'Commencer un entraînement libre'
    : s.page === 'book' && s.tab !== 'stats' ? { routines: 'Créer une routine', exos: 'Créer un exercice', measures: 'Ajouter des mesures' }[s.tab]
    : 'Ajouter une activité';
