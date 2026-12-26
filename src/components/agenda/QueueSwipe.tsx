// Glisser une tâche de l'agenda vers la droite : dans la file (ou retirée de la file si elle y est déjà),
// comme dans la Boîte. La tâche reste à sa place dans l'agenda.
// Une seule écoute pour toute la liste : la ligne vient de `data-pick`, la partie qui bouge de `data-slide`.
// Seul un geste nettement horizontal et vers la droite compte : défiler ne déplace jamais une tâche.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ListMinus, ListPlus } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { useSelection } from '@/lib/selection';
import { copyForQueue, queuedCopy } from '@/lib/queue';
import { EASE_OUT_CSS } from '@/lib/motion';
import type { TaskItem } from '@/types';

const LOCK_PX = 10;   // avant de décider du sens du geste
const RATIO = 1.5;    // l'horizontal doit dominer
const ARM = 0.33;     // part de la ligne à dépasser (comme dans la Boîte)
const GAP = 6;

interface Row { top: number; left: number; height: number; remove: boolean }
interface Toast { key: number; text: string; undo?: () => void }

/** Pourquoi une tâche ne va pas dans la file (null : elle peut) */
function refusal(t: TaskItem, date: string): string | null {
  if (t.source === 'calendar_ics') return 'Un événement importé ne peut pas aller dans la file.';
  if (t.recurrence === 'none' ? t.completed : t.completedDates?.includes(date)) return 'Cette tâche est déjà faite.';
  return null;
}

export function QueueSwipe({ listRef, date }: { listRef: RefObject<HTMLElement | null>; date: string }) {
  const accent = useAppStore(s => s.settings.accentColor);
  const { vibrateLight, vibrateMedium, vibrateSuccess } = useHaptics();
  const [row, setRow] = useState<Row | null>(null);
  const [armed, setArmed] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const revealRef = useRef<HTMLDivElement>(null);
  const live = useRef({ date, vibrateMedium, vibrateSuccess });
  useEffect(() => { live.current = { date, vibrateMedium, vibrateSuccess }; });

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), toast.undo ? 7000 : 4000);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let mode: 'idle' | 'pending' | 'slide' = 'idle';
    let x0 = 0, y0 = 0, dx = 0, width = 1, over = false, noClickUntil = 0, clear = 0;
    let line: HTMLElement | null = null, body: HTMLElement | null = null;
    let task: TaskItem | null = null, why: string | null = null;

    // `translate` et non `transform` : framer-motion se sert déjà de transform sur ces éléments
    const move = (px: number, animate: boolean) => {
      const t = animate ? `.22s ${EASE_OUT_CSS}` : '';
      if (body) { body.style.transition = animate ? `translate ${t}` : 'none'; body.style.translate = px ? `${px}px 0` : ''; }
      const r = revealRef.current;
      if (r) { r.style.transition = animate ? `width ${t}` : 'none'; r.style.width = `${Math.max(0, px - GAP)}px`; }
    };
    const finish = () => {
      mode = 'idle';
      const b = body;
      move(0, true);
      window.clearTimeout(clear);
      clear = window.setTimeout(() => { if (b) b.style.transition = ''; setRow(null); setArmed(false); }, 240);
    };

    const onStart = (e: TouchEvent) => {
      if (mode === 'slide') finish();
      mode = 'idle';
      if (e.touches.length !== 1 || useSelection.getState().on) return;
      line = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]');
      if (!line) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0;
      mode = 'pending';
    };

    const onMove = (e: TouchEvent) => {
      if (mode === 'idle' || !line) return;
      const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
      if (mode === 'pending') {
        if (Math.abs(mx) < LOCK_PX && Math.abs(my) < LOCK_PX) return;
        // L'appui long a pu démarrer la sélection entre-temps
        if (mx <= Math.abs(my) * RATIO || useSelection.getState().on) { mode = 'idle'; return; }
        const tasks = useAppStore.getState().tasks;
        const id = line.dataset.pick!.slice(0, line.dataset.pick!.lastIndexOf('|'));
        task = tasks.find(t => t.id === id) ?? null;
        body = line.matches('[data-slide]') ? line : line.querySelector<HTMLElement>('[data-slide]');
        if (!task || !body) { mode = 'idle'; return; }
        mode = 'slide';
        over = false;
        why = refusal(task, live.current.date);
        window.clearTimeout(clear);
        setArmed(false);
        const b = body.getBoundingClientRect(), l = list.getBoundingClientRect();
        width = b.width;
        setRow(why ? null : { top: b.top - l.top + list.scrollTop, left: b.left - l.left, height: b.height, remove: !!queuedCopy(tasks, task, live.current.date) });
      }
      if (e.cancelable) e.preventDefault(); // un seul sens à la fois : la liste ne défile plus
      dx = Math.max(0, mx - LOCK_PX);
      const past = dx > width * ARM;
      if (past !== over) { over = past; if (!why) { setArmed(past); if (past) live.current.vibrateMedium(); } }
      move(why ? Math.min(28, dx * 0.2) : Math.min(dx, width), false); // refusée : elle résiste
    };

    const onEnd = (e: TouchEvent) => {
      if (mode !== 'slide') { mode = 'idle'; return; }
      noClickUntil = Date.now() + 350;
      const t = task, ok = over && e.type === 'touchend';
      finish();
      if (!t || !ok) return;
      if (why) { setToast({ key: Date.now(), text: why }); return; }
      const store = useAppStore.getState();
      live.current.vibrateSuccess();
      const copy = queuedCopy(store.tasks, t, live.current.date);
      if (copy) {
        void store.deleteTasks([copy.id]);
        setToast({ key: Date.now(), text: 'Retirée de la file', undo: () => void useAppStore.getState().restoreTasks([copy]) });
      } else {
        const added = copyForQueue(t, live.current.date);
        void store.importTasksBulk([added]);
        setToast({ key: Date.now(), text: 'Ajoutée à la file', undo: () => void useAppStore.getState().deleteTasks([added.id]) });
      }
    };
    // Relever le doigt après un glissement n'ouvre pas la fiche
    const onClick = (e: MouseEvent) => { if (Date.now() < noClickUntil) { e.stopPropagation(); e.preventDefault(); } };

    list.addEventListener('touchstart', onStart, { passive: true });
    list.addEventListener('touchmove', onMove, { passive: false });
    list.addEventListener('touchend', onEnd);
    list.addEventListener('touchcancel', onEnd);
    list.addEventListener('click', onClick, true);
    return () => {
      window.clearTimeout(clear);
      list.removeEventListener('touchstart', onStart);
      list.removeEventListener('touchmove', onMove);
      list.removeEventListener('touchend', onEnd);
      list.removeEventListener('touchcancel', onEnd);
      list.removeEventListener('click', onClick, true);
    };
  }, [listRef]);

  const Icon = row?.remove ? ListMinus : ListPlus;
  return (
    <>
      {row && (
        <div ref={revealRef} aria-hidden data-queue-reveal className="pointer-events-none absolute z-[2] flex items-center overflow-hidden rounded-2xl"
          style={{ top: row.top, left: row.left, height: row.height, width: 0, backgroundColor: row.remove ? '#6E6E73' : accent, color: row.remove ? '#FFFFFF' : 'var(--on-accent)' }}>
          <span className={`flex flex-shrink-0 items-center gap-1 whitespace-nowrap pl-4 transition-transform ${row.height >= 56 ? 'flex-col' : 'gap-2'}`} style={{ transform: armed ? 'scale(1.08)' : 'none' }}>
            <Icon size={20} />
            <span className="text-xs font-semibold">{row.remove ? 'Retirer' : 'Dans la file'}</span>
          </span>
        </div>
      )}
      {createPortal(
        <AnimatePresence>
          {toast && (
            <motion.div key={toast.key} initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} role="status"
              className="fixed left-4 right-4 z-[45] mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl px-4 py-1.5 shadow-xl"
              style={{ bottom: 'calc(env(safe-area-inset-bottom) + 104px)', backgroundColor: '#2C2C2E' }}>
              <span className="py-2 text-sm text-white">{toast.text}</span>
              {toast.undo && <button type="button" onClick={() => { vibrateLight(); toast.undo?.(); setToast(null); }} className="min-h-[44px] flex-shrink-0 px-2 text-sm font-bold" style={{ color: 'var(--accent-ink)' }}>Annuler</button>}
            </motion.div>
          )}
        </AnimatePresence>, document.body)}
    </>
  );
}
