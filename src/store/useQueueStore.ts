// État de la file (vue Cockpit) : ouverte en plein écran, filtre, chrono de la micro-tâche en cours,
// mode du minuteur (chrono libre ou pomodoro). Gardé en localStorage : survit à un rechargement.
import { create } from 'zustand';

export interface QueueRun { subId: string; taskId: string; startedAt: number }
/** chrono libre, pomodoro, ou bloc = compte à rebours du créneau de l'agenda (temps restant / durée complète) */
export type TimerMode = 'chrono' | 'pomodoro' | 'bloc';
export interface Pomodoro { work: number; rest: number }
/** Pomodoro en cours : phase, fin prévue (si ça tourne) ou temps restant (en pause) */
export interface PomoState { phase: 'work' | 'rest'; endsAt: number | null; leftMs: number }

interface QueueState {
  open: boolean;
  /** Filtre : id d'une liste (ou null = toute la file) */
  filter: string | null;
  /** Ouverte depuis le Focus d'une tâche de l'agenda : seulement ses étapes */
  onlyTaskId: string | null;
  /** Occurrence ouverte (tâche récurrente : coches par date) */
  onlyDate: string | null;
  /** Bloc en cours : fin visée (ms) et choix fait */
  bloc: { endsAt: number; kind: 'remaining' | 'full'; taskId: string } | null;
  /** Temps qui compte pour l'étape en cours (jamais pendant une pause pomodoro) */
  run: QueueRun | null;
  mode: TimerMode;
  pomo: Pomodoro;
  pomoState: PomoState | null;
  openQueue: (filter?: string | null, onlyTaskId?: string | null, onlyDate?: string | null, timed?: boolean) => void;
  setBloc: (bloc: QueueState['bloc']) => void;
  closeQueue: () => void;
  setFilter: (filter: string | null) => void;
  setRun: (run: QueueRun | null) => void;
  setMode: (mode: TimerMode) => void;
  setPomo: (pomo: Pomodoro) => void;
  setPomoState: (s: PomoState | null) => void;
}

const KEY = 'planneros:queue';
type Saved = Pick<QueueState, 'run' | 'mode' | 'pomo' | 'pomoState' | 'bloc'>;
const read = (): Partial<Saved> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
const saved = read();

export const useQueueStore = create<QueueState>((set, get) => {
  const persist = (patch: Partial<Saved>) => {
    set(patch);
    const { run, mode, pomo, pomoState, bloc } = get();
    try { localStorage.setItem(KEY, JSON.stringify({ run, mode, pomo, pomoState, bloc })); } catch { /* stockage plein ou privé */ }
  };
  return {
    open: false,
    filter: null,
    onlyTaskId: null,
    onlyDate: null,
    bloc: saved.bloc ?? null,
    run: saved.run ?? null,
    mode: saved.mode ?? 'chrono',
    pomo: saved.pomo ?? { work: 25, rest: 5 },
    pomoState: saved.pomoState ?? null,
    openQueue: (filter = null, onlyTaskId = null, onlyDate = null, timed = false) => {
      set({ open: true, filter, onlyTaskId, onlyDate });
      // Lancée depuis un créneau de l'agenda : minuteur du bloc par défaut (sauf pomodoro en cours)
      if (timed && !get().pomoState) persist({ mode: 'bloc' });
      else if (!timed && get().mode === 'bloc') persist({ mode: 'chrono' });
    },
    closeQueue: () => set({ open: false, onlyTaskId: null, onlyDate: null }),
    setBloc: bloc => persist({ bloc }),
    setFilter: filter => set({ filter }),
    setRun: run => persist({ run }),
    setMode: mode => persist({ mode, pomoState: null, bloc: null }),
    setPomo: pomo => persist({ pomo, pomoState: null }),
    setPomoState: pomoState => persist({ pomoState }),
  };
});
