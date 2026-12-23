// Sélection multiple dans l'agenda : appui long sur une tâche, puis un toucher ajoute ou retire.
// La sélection survit au changement de jour : on peut réunir des tâches de jours différents.
import { useEffect, type RefObject } from 'react';
import { create } from 'zustand';
import type { TaskItem } from '@/types';

/** Une tâche choisie ; `date` : le jour affiché (l'occurrence, pour une tâche qui se répète) */
export interface Pick { id: string; date: string }

interface SelectionState {
  on: boolean;
  picks: Record<string, Pick>;
  start: (key?: string) => void;
  toggle: (key: string) => void;
  /** Ajoute (ou retire) plusieurs tâches d'un coup */
  setMany: (keys: string[], on: boolean) => void;
  keep: (ok: (p: Pick) => boolean) => void;
  stop: () => void;
}
const parse = (key: string): Pick => { const i = key.lastIndexOf('|'); return { id: key.slice(0, i), date: key.slice(i + 1) }; };

export const useSelection = create<SelectionState>()(set => ({
  on: false,
  picks: {},
  start: key => set({ on: true, picks: key ? { [key]: parse(key) } : {} }),
  toggle: key => set(s => {
    const picks = { ...s.picks };
    if (picks[key]) delete picks[key]; else picks[key] = parse(key);
    return { picks };
  }),
  setMany: (keys, on) => set(s => {
    const picks = { ...s.picks };
    for (const k of keys) if (on) picks[k] = parse(k); else delete picks[k];
    return { picks };
  }),
  keep: ok => set(s => {
    const left = Object.entries(s.picks).filter(([, p]) => ok(p));
    return left.length === Object.keys(s.picks).length ? {} : { picks: Object.fromEntries(left) };
  }),
  stop: () => set({ on: false, picks: {} }),
}));

/** Lever / coucher : gérés par l'app. Tâche supprimée par un ami : elle attend « OK » ou « Remettre ». */
export const selectable = (t: TaskItem) => !t.anchor && !t.sharedDeleted;
export const pickKey = (t: TaskItem, date: string) => `${t.id.split('__')[0]}|${t.recurrence === 'none' ? t.date ?? date : date}`;

/** null : pas de sélection en cours ; 'no' : ne se sélectionne pas ; sinon choisie ou non */
export type PickState = null | 'no' | boolean;
export function usePick(t: TaskItem, date: string): PickState {
  return useSelection(s => (!s.on ? null : !selectable(t) ? 'no' : !!s.picks[pickKey(t, date)]));
}
/** À poser sur la ligne d'une tâche : c'est ce que l'appui long reconnaît */
export const pickAttrs = (t: TaskItem, date: string) => (selectable(t) ? { 'data-pick': pickKey(t, date) } : {});

const HOLD_MS = 450;
const MOVE_PX = 8;

/** Gestes sur toute la liste (une seule écoute, pas une par tuile). Bouger ou défiler annule l'appui long. */
export function usePickGestures(ref: RefObject<HTMLElement | null>, onHold: () => void, onTap: () => void) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer = 0, x = 0, y = 0, fired = false;
    const row = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('[data-pick]')?.dataset.pick;
    const cancel = () => { window.clearTimeout(timer); timer = 0; };
    const down = (e: PointerEvent) => {
      cancel();
      fired = false;
      if (useSelection.getState().on || !e.isPrimary || e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button')) return; // le rond « fait » garde son rôle
      const key = row(e);
      if (!key) return;
      x = e.clientX; y = e.clientY;
      timer = window.setTimeout(() => { timer = 0; fired = true; useSelection.getState().start(key); onHold(); }, HOLD_MS);
    };
    const move = (e: PointerEvent) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > MOVE_PX) cancel(); };
    // En sélection, toucher une ligne la choisit : ni fiche, ni « fait », ni « + » par erreur
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented) return; // fin d'un glissement vers un autre jour
      if (!fired && !useSelection.getState().on) return;
      e.stopPropagation();
      e.preventDefault();
      if (fired) { fired = false; return; } // le doigt se relève après l'appui long
      const key = row(e);
      if (key) { useSelection.getState().toggle(key); onTap(); }
    };
    const menu = (e: Event) => { if (row(e)) e.preventDefault(); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('scroll', cancel, { passive: true });
    el.addEventListener('contextmenu', menu);
    el.addEventListener('click', click, true);
    return () => {
      cancel();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', cancel);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('scroll', cancel);
      el.removeEventListener('contextmenu', menu);
      el.removeEventListener('click', click, true);
    };
  }, [ref, onHold, onTap]);
}
