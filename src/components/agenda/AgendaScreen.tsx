// Écran principal Agenda – timeline heure par heure avec Drag & Drop et sélecteur mensuel
import { EASE_OUT_CSS } from '@/lib/motion';
import { onColor } from '@/lib/contrast';
import { useShared } from '@/lib/shared';
import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback, forwardRef, Fragment } from 'react';
import { useDaySwipe } from '@/hooks/useDaySwipe';
import { motion, AnimatePresence } from 'framer-motion';
import {
  format, parseISO, startOfMonth, endOfMonth, startOfWeek,
  endOfWeek, eachDayOfInterval, isSameMonth, addMonths, subMonths, addDays
} from 'date-fns';
import { fr, enUS } from 'date-fns/locale';
import {
  AlignJustify, ListFilter, Minus, ChevronRight, ChevronLeft, Hourglass,
  ArrowUpRight, X, CalendarDays, Snowflake, Flower2, Sun, Leaf, Sparkles
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import {
  getTasksForDate, computeFreeSlots, getCyclePhase,
  timeToMinutes, minutesToTime, toLocalDateStr
} from '@/lib/dateUtils';
import { WeekStrip } from './WeekStrip';
import { TaskCard } from './TaskCard';
import { FreeTimeGap } from './FreeTimeGap';
import { OverlapGroup } from './OverlapGroup';
import { NowRail } from './NowRail';
import { TaskDetailSheet } from './TaskDetailSheet';
import { EnergyMonitor } from './EnergyMonitor';
import type { TaskItem, DisplayDensity } from '@/types';
import { isOverdue, replannedElsewhere } from '@/lib/reminders';
import { passesFilter } from '@/lib/categories';
import { FilterSheet } from './FilterSheet';
import { OverflowSheet } from './OverflowSheet';
import { AllDayRow } from './AllDayRow';
import { useOverflow } from '@/lib/overflow';
import { MonthCalendar } from './MonthCalendar';
import { FreezeLayout } from './freeze';
import { SelectionBar } from './SelectionBar';
import { pickKey, selectable, usePickGestures, useSelection } from '@/lib/selection';
import { useHaptics } from '@/hooks/useHaptics';

const ASKED_KEY = 'planneros:overflow:asked';

// Horloge partagée : se met à jour toutes les 30 s et au retour sur l'app
// (sur mobile, les minuteurs sont suspendus quand l'écran est verrouillé).
function useNow(intervalMs = 30000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const tick = () => setNow(new Date());
    const interval = setInterval(tick, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', tick);
    };
  }, [intervalMs]);

  return now;
}

// Indicateur de l'heure courante, placé à sa position réelle dans la timeline
const CurrentTimeIndicator = forwardRef<HTMLDivElement, { accentColor: string; now: Date }>(
  function CurrentTimeIndicator({ accentColor, now }, ref) {
  const currentStr = format(now, 'HH:mm');

  return (
    <div ref={ref} className="flex items-center gap-2 px-3 py-1 pointer-events-none opacity-80">
      <span className="w-11 text-right text-[11px] font-bold tabular-nums" style={{ color: 'var(--accent-ink)' }}>
        {currentStr}
      </span>
      <div className="w-11 flex justify-center">
        <div className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: accentColor }} />
      </div>
      <div className="flex-1 h-[1.5px]" style={{ backgroundColor: accentColor }} />
    </div>
  );
});

const CYCLE_PHASE_CONFIG = {
  menstrual: { Icon: Snowflake, label: 'Phase menstruelle', color: '#60A5FA' },
  follicular: { Icon: Flower2, label: 'Phase folliculaire', color: '#34D399' },
  ovulatory: { Icon: Sun, label: 'Phase ovulatoire', color: '#F5B731' },
  luteal: { Icon: Leaf, label: 'Phase lutéale', color: '#FB923C' },
};

function DensitySelector({
  density,
  onChange,
  accentColor,
  filterCount,
  onFilter,
  calendar,
  onCalendar,
}: {
  density: DisplayDensity;
  onChange: (d: DisplayDensity) => void;
  accentColor: string;
  /** Nombre de catégories filtrées (0 = tout affiché) */
  filterCount: number;
  onFilter: () => void;
  /** Vue calendrier (mois qui défilent) : bouton à gauche des deux vues */
  calendar: boolean;
  /** Absent sur iPhone : on y glisse la poignée de la feuille */
  onCalendar?: () => void;
}) {
  const options: { value: DisplayDensity; label: string; icon: React.ComponentType<{ size?: number; color?: string }> }[] = [
    { value: 'complete', label: 'Complet', icon: AlignJustify },
    { value: 'minimal', label: 'Minimaliste', icon: Minus },
  ];

  // Nom de la vue affiché brièvement au changement
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 1300);
    return () => window.clearTimeout(id);
  }, [flash]);

  return (
    <div className="relative flex items-center gap-1.5">
      {/* Vue calendrier : dans son propre encart (iPad seulement) */}
      {onCalendar && <motion.button
        type="button"
        whileTap={{ scale: 0.88 }}
        onClick={() => { onCalendar(); setFlash(calendar ? null : 'Calendrier'); }}
        className="tap44 flex h-10 w-10 items-center justify-center rounded-xl"
        style={{ backgroundColor: calendar ? accentColor : 'var(--bg-secondary)' }}
        aria-label="Vue calendrier"
        aria-pressed={calendar}
        title="Vue calendrier"
      >
        <CalendarDays size={16} color={calendar ? 'var(--on-accent)' : 'var(--text-secondary)'} />
      </motion.button>}
      <div className="flex items-center gap-1 rounded-xl p-1" style={{ backgroundColor: 'var(--bg-secondary)' }}>
        {options.map(({ value, label, icon: Icon }) => {
          const active = density === value;
          return (
            <motion.button
              key={value}
              type="button"
              whileTap={{ scale: 0.88 }}
              onClick={() => { onChange(value); setFlash(label); }}
              className="tap44 flex h-8 w-8 items-center justify-center rounded-lg"
              style={{ backgroundColor: active ? accentColor : 'transparent' }}
              aria-label={label}
              title={label}
            >
              <Icon size={14} color={active ? 'var(--on-accent)' : 'var(--text-secondary)'} />
            </motion.button>
          );
        })}
      </div>
      {/* Filtre par catégorie : dans son propre encart, à côté des deux vues (comme l'onglet Sport) */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.88 }}
        onClick={onFilter}
        className="tap44 flex h-10 w-10 items-center justify-center rounded-xl"
        style={{ backgroundColor: filterCount ? accentColor : 'var(--bg-secondary)' }}
        aria-label="Filtrer par catégorie"
        title="Filtrer"
      >
        <ListFilter size={16} color={filterCount ? 'var(--on-accent)' : 'var(--text-secondary)'} />
        {filterCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-xs font-bold"
            style={{ backgroundColor: '#FFFFFF', color: 'var(--accent-ink)' }}>
            {filterCount}
          </span>
        )}
      </motion.button>
      <AnimatePresence>
        {flash && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute right-0 top-full z-20 mt-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold text-[color:var(--on-accent)] shadow-lg"
            style={{ backgroundColor: accentColor }}
          >
            {flash === 'Calendrier' ? 'Vue calendrier' : flash === 'Complet' ? 'Vue complète' : 'Vue minimaliste'}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function AgendaScreen() {
  const {
    tasks, settings, selectedDate, setSelectedDate,
    updateSettings, setRescheduleOpen, toggleTaskComplete,
  } = useAppStore(
    useShallow(state => ({
      tasks: state.tasks,
      settings: state.settings,
      selectedDate: state.selectedDate,
      setSelectedDate: state.setSelectedDate,
      updateSettings: state.updateSettings,
      setRescheduleOpen: state.setRescheduleOpen,
      toggleTaskComplete: state.toggleTaskComplete,
    }))
  );

  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  // Notification touchée : le bon jour, puis la fiche
  const focus = useShared(s => s.focus);
  useEffect(() => {
    if (!focus) return;
    if (focus.date) setSelectedDate(focus.date);
    const task = (focus.date ? getTasksForDate(tasks, focus.date) : tasks).find(t => t.id.split('__')[0] === focus.taskId) ?? tasks.find(t => t.id === focus.taskId);
    if (task) setSelectedTask(task);
    useShared.setState({ focus: null });
  }, [focus, tasks, setSelectedDate]);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerMonth, setPickerMonth] = useState(() => parseISO(selectedDate));
  const [overdueDismissed, setOverdueDismissed] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  // La vue Simplifiée a laissé sa place au filtre : on l'affiche comme la vue complète
  const density: DisplayDensity = settings.displayDensity === 'simplified' ? 'complete' : settings.displayDensity;
  const timelineRef = useRef<HTMLDivElement>(null);
  // Vue calendrier : iPhone = feuille des tâches baissée, mois dessous ; iPad = mois à gauche, tâches à droite
  const [calView, setCalView] = useState(() => { try { return localStorage.getItem('planneros:agenda-cal') === '1'; } catch { return false; } });
  const setCal = (v: boolean) => { setCalView(v); try { localStorage.setItem('planneros:agenda-cal', v ? '1' : '0'); } catch { /* privé */ } };
  const [rail, setRail] = useState(() => window.matchMedia('(min-width: 700px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 700px)');
    const on = () => setRail(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // iPhone : le calendrier prend le haut, la feuille des tâches glisse dessous (par sa poignée uniquement).
  // Pour la fluidité, la feuille ne change jamais de taille : elle se translate (GPU), et pendant le geste
  // on écrit directement dans le style (pas de rendu React à chaque mouvement du doigt).
  const sheetRef = useRef<HTMLDivElement>(null);
  const calBoxRef = useRef<HTMLDivElement>(null);
  const [vh, setVh] = useState(() => window.innerHeight);
  useEffect(() => { const on = () => setVh(window.innerHeight); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  const calTarget = Math.round(vh * 0.47);
  const phoneOpen = calView && !rail;
  // Le calendrier est monté une fois (en tâche de fond) puis gardé : l'ouvrir ne recalcule rien
  const [calMounted, setCalMounted] = useState(calView);
  useEffect(() => {
    if (calMounted || rail) return;
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const id = ric ? ric(() => setCalMounted(true)) : window.setTimeout(() => setCalMounted(true), 800);
    return () => { if (!ric) window.clearTimeout(id); };
  }, [calMounted, rail]);
  // Pendant l'ouverture / la fermeture : pas d'animation de position des cartes
  const [freeze, setFreeze] = useState(false);
  const freezeT = useRef<number | null>(null);
  const freezeFor = (ms = 650) => { setFreeze(true); if (freezeT.current) window.clearTimeout(freezeT.current); freezeT.current = window.setTimeout(() => setFreeze(false), ms); };
  // (iPad seulement : sur iPhone la feuille ne change pas de taille, rien à geler — et ça éviterait un rendu de toutes les cartes)
  const toggleCal = (v: boolean) => { if (rail) freezeFor(); if (v) setCalMounted(true); setCal(v); };
  const EASE = EASE_OUT_CSS;
  // Position de la feuille (et fondu du calendrier) écrite directement dans le DOM
  const place = (y: number, animate: boolean) => {
    const sh = sheetRef.current, cb = calBoxRef.current;
    if (sh) { sh.style.transition = animate ? `transform .34s ${EASE}` : 'none'; sh.style.transform = `translate3d(0,${y}px,0)`; }
    if (cb) {
      cb.style.transition = animate ? `opacity .3s ${EASE}` : 'none';
      cb.style.opacity = String(Math.min(1, y / (calTarget * 0.7)));
      cb.style.pointerEvents = y > 0 ? 'auto' : 'none';
    }
  };
  useLayoutEffect(() => { if (!rail) place(phoneOpen ? calTarget : 0, true); else if (sheetRef.current) sheetRef.current.style.transform = ''; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phoneOpen, calTarget, rail]);
  const handleDrag = useRef<{ y: number; base: number; moved: boolean; last: number; lastT: number; v: number; cur: number; raf: number } | null>(null);
  const onHandleDown = (e: React.PointerEvent) => {
    if (rail) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const base = phoneOpen ? calTarget : 0;
    handleDrag.current = { y: e.clientY, base, moved: false, last: e.clientY, lastT: e.timeStamp, v: 0, cur: base, raf: 0 };
  };
  const onHandleMove = (e: React.PointerEvent) => {
    const d = handleDrag.current;
    if (!d) return;
    const dy = e.clientY - d.y;
    if (!d.moved) {
      if (Math.abs(dy) < 4) return;
      d.moved = true;
      if (!calMounted) setCalMounted(true);
    }
    // Vitesse (px/ms) lissée, pour les gestes rapides
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.v = 0.7 * ((e.clientY - d.last) / dt) + 0.3 * d.v;
    d.last = e.clientY; d.lastT = e.timeStamp;
    // Au-delà des bornes : résistance élastique
    let y = d.base + dy;
    const max = calTarget + 40;
    if (y < 0) y = y / 4; else if (y > max) y = max + (y - max) / 4;
    d.cur = y;
    if (!d.raf) d.raf = requestAnimationFrame(() => { if (handleDrag.current) { handleDrag.current.raf = 0; place(handleDrag.current.cur, false); } });
  };
  const onHandleUp = () => {
    const d = handleDrag.current;
    handleDrag.current = null;
    if (!d) return;
    if (d.raf) cancelAnimationFrame(d.raf);
    // Appui simple : remonte la feuille si le calendrier est ouvert. Glisser : vitesse d'abord, sinon la moitié du chemin
    const open = !d.moved ? false : Math.abs(d.v) > 0.35 ? d.v > 0 : d.cur > calTarget / 2;
    // L'animation part tout de suite (sur le GPU) ; le rendu React vient deux images plus tard pour ne pas la retarder
    place(open ? calTarget : 0, true);
    if (open !== phoneOpen) requestAnimationFrame(() => requestAnimationFrame(() => toggleCal(open)));
  };
  const nowIndicatorRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Swipe gauche/droite sur la timeline : jour suivant / précédent
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const handleDaySwipe = useCallback((direction: 1 | -1) => {
    setSelectedDate(toLocalDateStr(addDays(parseISO(selectedDateRef.current), direction)));
    timelineRef.current?.scrollTo({ top: 0 });
  }, [setSelectedDate]);
  useDaySwipe(timelineRef, handleDaySwipe);
  // Appui long : sélection de plusieurs tâches (vues complète, minimaliste et calendrier)
  const { vibrateMedium, vibrateLight } = useHaptics();
  usePickGestures(timelineRef, vibrateMedium, vibrateLight);
  const selecting = useSelection(s => s.on);
  const now = useNow();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const isTodaySelectedEarly = selectedDate === toLocalDateStr(now);
  const openOverflow = useOverflow(st => st.open);


  // Tâches passées non terminées pour la bannière Replanifier
  // Recalculé avec l'horloge : reste juste si l'app reste ouverte après minuit
  const todayStr = toLocalDateStr(now);
  // Tâches à replanifier : jours passés + tâches d'aujourd'hui déjà terminées (heure de fin passée)
  const overdueCount = useMemo(
    () => tasks.filter(t => isOverdue(t, now, settings) && !replannedElsewhere(t, tasks)).length,
    [tasks, now, settings]
  );

  // Tâches du jour sélectionné
  const dayTasks = useMemo(
    () =>
      getTasksForDate(tasks, selectedDate).sort((a, b) => {
        if (!a.startTime) return 1;
        if (!b.startTime) return -1;
        return a.startTime.localeCompare(b.startTime);
      }),
    [tasks, selectedDate]
  );

  // Créneaux libres entre la première et dernière tâche (ou toute la journée si < 2 tâches)
  const scheduledTasks = useMemo(
    () => dayTasks.filter(t => t.startTime !== null && !t.isAllDay),
    [dayTasks]
  );

  // Tâche cochée en avance aujourd'hui : tant que son heure de fin prévue n'est
  // pas atteinte, elle ne « bloque » plus que jusqu'à l'heure où elle a été
  // finie, et le temps gagné redevient du temps libre.
  const earlyDoneUntil = useMemo(() => {
    const map = new Map<string, number>(); // id → minute de fin effective
    const isDone = (t: TaskItem) => (t.recurrence !== 'none' ? t.completedDates?.includes(selectedDate) : t.completed);
    const range = (t: TaskItem) => {
      const s = timeToMinutes(t.startTime!);
      return { s, e: s + t.durationMinutes };
    };
    // Tâche faite contenue dans une tâche plus longue pas encore faite : elle reste
    // réduite au-dessus tant que l'autre n'est pas cochée (au lieu d'un groupe côte à côte)
    for (const t of scheduledTasks) {
      if (!isDone(t)) continue;
      const { s, e } = range(t);
      const container = scheduledTasks.some(o => {
        if (o.id === t.id || isDone(o)) return false;
        const r = range(o);
        return r.s <= s && r.e >= e; // vraiment contenue (commence avant ou en même temps, finit après)
      });
      if (container) map.set(t.id, e);
    }
    if (selectedDate !== todayStr) return map;
    for (const t of scheduledTasks) {
      const done = t.recurrence !== 'none' ? t.completedDates?.includes(selectedDate) : t.completed;
      const doneAt = t.completionTimes?.[selectedDate];
      if (!done || !doneAt) continue;
      const start = timeToMinutes(t.startTime!);
      const plannedEnd = start + t.durationMinutes;
      const d = new Date(doneAt);
      const doneMinutes = Math.max(start, d.getHours() * 60 + d.getMinutes());
      if (toLocalDateStr(d) === selectedDate && doneMinutes < plannedEnd && nowMinutes < plannedEnd) {
        map.set(t.id, doneMinutes);
      }
    }
    return map;
  }, [scheduledTasks, selectedDate, todayStr, nowMinutes]);

  // Tâches encore « actives » dans la journée (hors finies en avance) : ce sont
  // elles qui occupent le temps. Les tâches finies en avance ne bloquent plus
  // rien : elles s'affichent réduites, et leur créneau redevient libre en entier.
  const activeTasks = useMemo(
    () => scheduledTasks.filter(t => !earlyDoneUntil.has(t.id)),
    [scheduledTasks, earlyDoneUntil]
  );

  const dayBounds = useMemo(() => {
    if (scheduledTasks.length === 0) return null;
    const start = Math.min(...scheduledTasks.map(t => timeToMinutes(t.startTime!)));
    const end = Math.max(...scheduledTasks.map(t => timeToMinutes(t.startTime!) + t.durationMinutes));
    return { start, end: Math.max(end, 22 * 60) };
  }, [scheduledTasks]);

  const freeSlots = useMemo(
    () => (dayBounds ? computeFreeSlots(activeTasks, dayBounds.start, dayBounds.end) : []),
    [activeTasks, dayBounds]
  );

  // Tâches qui se chevauchent : regroupées pour être affichées côte à côte
  type TimelineItem =
    | { type: 'task'; task: TaskItem; collapsed?: boolean }
    | { type: 'group'; tasks: TaskItem[]; start: number }
    | { type: 'free'; slot: (typeof freeSlots)[0] };

  const timelineItems = useMemo(() => {
    const items: TimelineItem[] = [];
    if (!dayBounds) return items;

    const groups: TaskItem[][] = [];
    let current: TaskItem[] | null = null;
    let groupEnd = -1;
    for (const task of activeTasks) {
      const start = timeToMinutes(task.startTime!);
      const end = start + Math.max(task.durationMinutes, 1);
      // Côte à côte seulement si le chevauchement est réel : plus de 30 min, ou plus de la moitié
      // de la plus courte des deux tâches. Sinon elles se suivent (petite mention sur la seconde).
      const prev = current?.[current.length - 1];
      const overlap = Math.min(groupEnd, end) - start;
      const shorter = prev ? Math.min(prev.durationMinutes, task.durationMinutes) : task.durationMinutes;
      if (current && overlap > 0 && (overlap > 30 || overlap > shorter / 2)) {
        current.push(task);
        groupEnd = Math.max(groupEnd, end);
      } else {
        current = [task];
        groups.push(current);
        groupEnd = end;
      }
    }

    let cursor = dayBounds.start;
    for (const group of groups) {
      const groupStart = timeToMinutes(group[0].startTime!);
      const slot = freeSlots.find(s => s.startMinutes === cursor && s.endMinutes === groupStart);
      if (slot) items.push({ type: 'free', slot });
      if (group.length === 1) items.push({ type: 'task', task: group[0] });
      else items.push({ type: 'group', tasks: group, start: groupStart });
      cursor = Math.max(cursor, ...group.map(t => timeToMinutes(t.startTime!) + t.durationMinutes));
    }
    const trailingSlot = freeSlots.find(s => s.startMinutes === cursor);
    if (trailingSlot && trailingSlot.durationMinutes >= 15) {
      items.push({ type: 'free', slot: trailingSlot });
    }

    // Tâches finies en avance : insérées à leur heure, avant le temps libre qui
    // les contient (ce sont des tâches faites, le temps libre vient après)
    const itemEnd = (item: TimelineItem) =>
      item.type === 'group'
        ? Math.max(...item.tasks.map(t => timeToMinutes(t.startTime!) + t.durationMinutes))
        : item.type === 'task'
          ? timeToMinutes(item.task.startTime!) + item.task.durationMinutes
          : item.slot.endMinutes;

    for (const task of scheduledTasks.filter(t => earlyDoneUntil.has(t.id))) {
      const start = timeToMinutes(task.startTime!);
      const plannedEnd = start + task.durationMinutes;
      // Placées au-dessus des tâches restantes de la même heure (le fait d'abord),
      // et au-dessus d'une tâche plus longue qui la chevauche et finit après elle
      const idx = items.findIndex(item => {
        if (item.type === 'free') return item.slot.endMinutes > start;
        const s = item.type === 'group' ? item.start : timeToMinutes(item.task.startTime!);
        if (item.type === 'task' && item.collapsed) return s > start;
        if (s >= start) return true;
        return itemEnd(item) >= plannedEnd; // commence avant, finit après : elle la contient
      });
      const entry: TimelineItem = { type: 'task', task, collapsed: true };
      const host = idx >= 0 ? items[idx] : null;
      if (host?.type === 'free' && host.slot.startMinutes < start) {
        // Le temps libre qui la contient est coupé en deux : libre avant, la tâche, libre après
        const slot = host.slot;
        const piece = (a: number, b: number): TimelineItem[] => (b - a >= 5
          ? [{ type: 'free', slot: { startMinutes: a, endMinutes: b, durationMinutes: b - a, startTime: minutesToTime(a), endTime: minutesToTime(b) } }]
          : []);
        const after = Math.max(start, earlyDoneUntil.get(task.id) ?? start);
        items.splice(idx, 1, ...piece(slot.startMinutes, start), entry, ...piece(after, slot.endMinutes));
      } else if (idx === -1) items.push(entry);
      else items.splice(idx, 0, entry);
    }
    return items;
  }, [activeTasks, scheduledTasks, freeSlots, earlyDoneUntil, dayBounds]);

  // Tâche qui vient de finir (moins d'1 h) sans être cochée : on propose de la rallonger
  const [askedTick, setAskedTick] = useState(0);
  const overflowAsk = useMemo(() => {
    if (!isTodaySelectedEarly) return null;
    let asked: string[] = [];
    try { asked = JSON.parse(localStorage.getItem(ASKED_KEY) ?? '[]') as string[]; } catch { /* rien */ }
    const isDone = (t: TaskItem) => (t.recurrence !== 'none' ? t.completedDates?.includes(selectedDate) : t.completed);
    const cands = scheduledTasks.filter(t => {
      if (isDone(t) || t.source === 'calendar_ics' || t.sharedCal || asked.includes(`${t.id}|${selectedDate}`)) return false;
      const end = timeToMinutes(t.startTime!) + t.durationMinutes;
      return end <= nowMinutes && nowMinutes - end <= 60;
    });
    return cands.sort((a, b) => (timeToMinutes(b.startTime!) + b.durationMinutes) - (timeToMinutes(a.startTime!) + a.durationMinutes))[0] ?? null;
  }, [scheduledTasks, selectedDate, nowMinutes, askedTick, isTodaySelectedEarly]); // eslint-disable-line react-hooks/exhaustive-deps
  const dismissAsk = (t: TaskItem) => {
    let asked: string[] = [];
    try { asked = JSON.parse(localStorage.getItem(ASKED_KEY) ?? '[]') as string[]; } catch { /* rien */ }
    localStorage.setItem(ASKED_KEY, JSON.stringify([...asked.slice(-50), `${t.id}|${selectedDate}`]));
    setAskedTick(x => x + 1);
  };

  // Filtre par catégorie : on retire les tâches masquées après la mise en page,
  // pour que le temps libre reste juste (une tâche masquée ne crée pas de « temps libre »)
  const filter = useMemo(() => settings.agendaFilter ?? [], [settings.agendaFilter]);
  const shownItems = useMemo(() => {
    if (!filter.length) return timelineItems;
    return timelineItems.flatMap((item): TimelineItem[] => {
      if (item.type === 'task') return passesFilter(item.task, filter) ? [item] : [];
      if (item.type === 'group') {
        const kept = item.tasks.filter(t => passesFilter(t, filter));
        if (!kept.length) return [];
        return kept.length === 1 ? [{ type: 'task', task: kept[0] }] : [{ ...item, tasks: kept }];
      }
      return [item];
    });
  }, [timelineItems, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const cyclePhase =
    settings.cycleEnabled && settings.cycleLastPeriodStart
      ? getCyclePhase(selectedDate, settings.cycleLastPeriodStart, settings.cycleLength, settings.periodLength)
      : null;

  const locale = settings.language === 'en' ? enUS : fr;
  const selectedDateObj = parseISO(selectedDate);
  const dayAndMonth = format(selectedDateObj, 'd MMMM', { locale });
  const weekday = format(selectedDateObj, 'EEEE', { locale });
  const year = format(selectedDateObj, 'yyyy');

  const allDayOrUnscheduled = dayTasks.filter(t => (t.startTime === null || t.isAllDay) && passesFilter(t, filter));
  const isTodaySelected = selectedDate === todayStr;
  const dayKeys = selecting ? dayTasks.filter(t => selectable(t) && passesFilter(t, filter)).map(t => pickKey(t, selectedDate)) : [];
  // Filtre changé : une tâche qu'on ne voit plus ne doit pas rester sélectionnée
  useEffect(() => {
    if (!filter.length) return;
    useSelection.getState().keep(p => { const t = useAppStore.getState().tasks.find(x => x.id === p.id); return !!t && passesFilter(t, filter); });
  }, [filter]);

  // Aujourd'hui, les créneaux libres s'adaptent à l'heure : un créneau déjà
  // passé disparaît, celui en cours ne compte que le temps qu'il reste.
  const displayItems = useMemo(() => {
    if (!isTodaySelected) return shownItems;
    const fromMinutes = Math.ceil(nowMinutes / 5) * 5; // arrondi aux 5 min suivantes
    return shownItems.flatMap((item): typeof timelineItems => {
      if (item.type !== 'free') return [item];
      const { slot } = item;
      if (slot.endMinutes <= fromMinutes) return [];
      if (slot.startMinutes >= fromMinutes) return [item];
      const durationMinutes = slot.endMinutes - fromMinutes;
      if (durationMinutes < 15) return [];
      return [{
        type: 'free' as const,
        slot: { ...slot, startMinutes: fromMinutes, startTime: minutesToTime(fromMinutes), durationMinutes },
      }];
    });
  }, [shownItems, isTodaySelected, nowMinutes]);

  // Petit chevauchement avec la tâche d'avant (pas assez pour les mettre côte à côte)
  const overlapWithPrevious = (index: number) => {
    const item = displayItems[index];
    if (item?.type !== 'task' || item.collapsed) return undefined;
    const start = timeToMinutes(item.task.startTime!);
    for (let i = index - 1; i >= 0; i--) {
      const p = displayItems[i];
      if (p.type === 'free') return undefined;
      const end = p.type === 'group'
        ? Math.max(...p.tasks.map(t => timeToMinutes(t.startTime!) + t.durationMinutes))
        : timeToMinutes(p.task.startTime!) + p.task.durationMinutes;
      if (p.type === 'task' && p.collapsed) continue;
      return end > start ? end - start : undefined;
    }
    return undefined;
  };

  // Position de la barre « maintenant » : juste avant le premier élément qui
  // commence après l'heure actuelle (ou en fin de liste si tout est passé).
  // Vue minimaliste : une tâche en cours (on est dans son créneau) remplace la barre de l'heure
  // Vue minimaliste : tâches en cours (seules ou dans un groupe qui se chevauche) ; elles remplacent la barre de l'heure
  const currentIds = useMemo(() => {
    const ids = new Set<string>();
    if (density !== 'minimal' || !isTodaySelectedEarly) return ids;
    const running = (t: TaskItem) => {
      const s = timeToMinutes(t.startTime!);
      const done = t.recurrence !== 'none' ? t.completedDates?.includes(selectedDate) : t.completed;
      return !done && s <= nowMinutes && nowMinutes < s + t.durationMinutes;
    };
    for (const item of displayItems) {
      if (item.type === 'task' && !item.collapsed && running(item.task)) { ids.add(item.task.id); break; }
      if (item.type === 'group') { const r = item.tasks.filter(running); if (r.length) { r.forEach(t => ids.add(t.id)); break; } }
    }
    return ids;
  }, [density, displayItems, nowMinutes, selectedDate, isTodaySelectedEarly]);
  const currentTaskId = currentIds.size ? [...currentIds][0] : null;

  const nowInsertIndex = useMemo(() => {
    const idx = displayItems.findIndex(item => {
      // Les tâches finies en avance sont déjà faites : la barre passe après elles
      if (item.type === 'task' && item.collapsed) return false;
      const start = item.type === 'task'
        ? timeToMinutes(item.task.startTime!)
        : item.type === 'group' ? item.start : item.slot.startMinutes;
      // Un créneau libre qui démarre maintenant passe juste sous la barre
      return item.type === 'free' ? start >= nowMinutes : start > nowMinutes;
    });
    return idx === -1 ? displayItems.length : idx;
  }, [displayItems, nowMinutes]);

  // À l'ouverture d'aujourd'hui, faire défiler jusqu'à l'heure actuelle
  useEffect(() => {
    if (!isTodaySelected) return;
    const id = window.setTimeout(() => {
      // Défile seulement la feuille des tâches (scrollIntoView déplaçait aussi l'écran entier, vue calendrier comprise)
      const tl = timelineRef.current, el = nowIndicatorRef.current;
      if (tl && el) tl.scrollTo({ top: el.getBoundingClientRect().top - tl.getBoundingClientRect().top + tl.scrollTop - tl.clientHeight / 2, behavior: 'smooth' });
    }, 300);
    return () => window.clearTimeout(id);
  }, [isTodaySelected, selectedDate]);

  // Jours du mois pour le sélecteur mensuel dépliable
  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(pickerMonth);
    const monthEnd = endOfMonth(pickerMonth);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: settings.firstDayOfWeek === 'monday' ? 1 : 0 });
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: settings.firstDayOfWeek === 'monday' ? 1 : 0 });
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [pickerMonth, settings.firstDayOfWeek]);

  return (
    <div className="flex h-full flex-col" style={{ backgroundColor: 'var(--bg-app)' }}>
      {/* En-tête Calendrier */}
      <div className="flex-shrink-0 px-4 pt-safe pb-1">
        <div className="flex items-center justify-between mb-2">
          <button
            type="button"
            onClick={() => {
              setPickerMonth(parseISO(selectedDate));
              setMonthPickerOpen(true);
            }}
            className="flex min-w-0 flex-1 flex-col items-start overflow-hidden text-left min-h-[44px]"
            aria-label="Choisir une date"
          >
            <span className="text-[13px] font-semibold capitalize" style={{ color: 'var(--accent-ink)' }}>
              {isTodaySelected ? "Aujourd'hui · " : ''}{weekday}
            </span>
            <span className="flex items-center gap-1 whitespace-nowrap text-[24px] font-bold leading-tight tracking-tight" style={{ color: 'var(--text-primary)' }}>
              {dayAndMonth}
              {/* L'année n'est utile que si ce n'est pas l'année en cours */}
              {year !== format(now, 'yyyy') && (
                <span style={{ color: 'var(--text-secondary)' }}>{year}</span>
              )}
              <ChevronRight size={20} strokeWidth={3} style={{ color: 'var(--accent-ink)' }} />
            </span>
          </button>

          <DensitySelector
            density={density}
            onChange={(d) => updateSettings({ displayDensity: d })}
            accentColor={settings.accentColor}
            filterCount={filter.length}
            onFilter={() => setFilterOpen(true)}
            calendar={calView}
            onCalendar={rail ? () => toggleCal(!calView) : undefined}
          />
        </div>

        {/* Indicateur Cycle des saisons */}
        {cyclePhase && (
          <div className="flex items-center gap-1.5 mb-2">
            {(() => { const P = CYCLE_PHASE_CONFIG[cyclePhase].Icon; return <P size={14} color={CYCLE_PHASE_CONFIG[cyclePhase].color} aria-hidden />; })()}
            <span className="text-xs font-medium" style={{ color: CYCLE_PHASE_CONFIG[cyclePhase].color }}>
              {CYCLE_PHASE_CONFIG[cyclePhase].label}
            </span>
          </div>
        )}

        {/* Bandeau 7 jours */}
        {/* Bandeau des semaines : masqué en vue calendrier, en fondu */}
        {/* (CSS seul, sans JS par image : la hauteur se replie via grid-template-rows, le contenu reste monté) */}
        <div aria-hidden={calView || undefined} style={{
          display: 'grid', gridTemplateRows: calView ? '0fr' : '1fr', opacity: calView ? 0 : 1,
          transition: 'grid-template-rows .34s cubic-bezier(.22,.9,.24,1), opacity .26s ease',
          pointerEvents: calView ? 'none' : undefined,
        }}>
          <div className="min-h-0 overflow-hidden"><WeekStrip /></div>
        </div>

        {/* Moniteur d'énergie */}
        {settings.energyMonitorEnabled && (
          <EnergyMonitor
            tasks={dayTasks}
            budget={settings.dailyEnergyBudget}
            accentColor={settings.accentColor}
          />
        )}

        {/* Question automatique : une tâche vient de finir sans être cochée — elle déborde ? */}
        {overflowAsk && (
          <div className="mx-1 mb-2 rounded-2xl px-3.5 py-2.5" style={{ backgroundColor: `${overflowAsk.color}1F`, border: `1px solid ${overflowAsk.color}55` }}>
            <div className="flex items-start gap-2">
              <Hourglass size={15} className="mt-0.5 flex-shrink-0" style={{ color: overflowAsk.color }} />
              <span className="flex-1 text-xs font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
                « {overflowAsk.title} » devait finir à {minutesToTime(timeToMinutes(overflowAsk.startTime!) + overflowAsk.durationMinutes)}. Tu continues ?
              </span>
              <button type="button" onClick={() => dismissAsk(overflowAsk)} className="-m-1 p-1" aria-label="Ne plus demander pour cette tâche">
                <X size={14} style={{ color: 'var(--text-secondary)' }} />
              </button>
            </div>
            <div className="mt-2 flex gap-1.5 pl-[23px]">
              {[15, 30].map(m => (
                <button key={m} type="button" onClick={() => { dismissAsk(overflowAsk); openOverflow(overflowAsk, selectedDate, m); }}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-bold" style={{ backgroundColor: overflowAsk.color, color: onColor(overflowAsk.color) }}>+{m} min</button>
              ))}
              <button type="button" onClick={() => { dismissAsk(overflowAsk); void toggleTaskComplete(overflowAsk.id, selectedDate); }}
                className="rounded-lg px-2.5 py-1.5 text-xs font-semibold" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>C'est fini ✓</button>
            </div>
          </div>
        )}

        {/* Bannière Replanifier si tâches passées en attente */}
        {overdueCount > 0 && !overdueDismissed && (
          <div
            className="mx-1 mb-2 flex items-center justify-between rounded-2xl px-3.5 py-2.5"
            style={{
              backgroundColor: `${settings.accentColor}18`,
              border: `1px solid ${settings.accentColor}40`,
            }}
          >
            <button
              type="button"
              onClick={() => setRescheduleOpen(true)}
              className="flex flex-1 items-center gap-2 text-left"
            >
              <ArrowUpRight size={16} style={{ color: 'var(--accent-ink)' }} />
              <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                {overdueCount} tâche{overdueCount > 1 ? 's' : ''} passée{overdueCount > 1 ? 's' : ''} · Replanifier
              </span>
            </button>
            <button
              type="button"
              onClick={() => setOverdueDismissed(true)}
              className="p-1"
              aria-label="Masquer"
            >
              <X size={14} style={{ color: 'var(--text-secondary)' }} />
            </button>
          </div>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rail:flex-row rail:gap-3 rail:overflow-visible">
      {/* Vue calendrier : sous la feuille (iPhone, en fondu) ou à gauche (iPad) */}
      {rail ? (calView && (
        <MonthCalendar onPick={setSelectedDate} className="w-[min(26rem,44%)] flex-shrink-0 pb-10" />
      )) : calMounted && (
        <div ref={calBoxRef} className="absolute inset-x-0 top-0" style={{ height: calTarget, opacity: phoneOpen ? 1 : 0, pointerEvents: phoneOpen ? 'auto' : 'none' }}>
          <MonthCalendar onPick={setSelectedDate} open={phoneOpen} className="h-full pb-2" />
        </div>
      )}
      {/* Feuille des tâches : sa poignée se glisse (bas = calendrier, haut = vue classique) */}
      <div ref={sheetRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-t-[28px] will-change-transform" style={{ backgroundColor: 'var(--bg-card)' }}>
      {/* Poignée par-dessus la liste, en fondu : les tâches défilent derrière */}
      <div
        className="absolute inset-x-0 top-0 z-10 flex min-h-11 flex-col items-center gap-1.5 pt-2.5 pb-4"
        style={{ touchAction: 'none', cursor: rail ? undefined : 'grab', background: 'linear-gradient(var(--bg-card) 0%, var(--bg-card) 45%, transparent)' }}
        onPointerDown={onHandleDown}
        onPointerMove={onHandleMove}
        onPointerUp={onHandleUp}
        onPointerCancel={onHandleUp}
        role={rail ? undefined : 'button'}
        aria-label={rail ? undefined : phoneOpen ? 'Remonter les tâches' : 'Baisser les tâches (calendrier)'}
      >
        <div className="h-1 w-10 rounded-full opacity-30" style={{ backgroundColor: 'var(--text-secondary)' }} />
        {calView && (
          <span className="text-[13px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {dayTasks.length ? `${dayTasks.length} tâche${dayTasks.length > 1 ? 's' : ''}` : 'Aucune tâche'}
          </span>
        )}
      </div>
      {/* Feuille Timeline arrondie (style Structured) */}
      <div
        ref={timelineRef}
        className="min-h-0 flex-1 overflow-y-auto scroll-touch pb-32 relative"
        style={{ backgroundColor: 'var(--bg-card)', touchAction: 'pan-y', overscrollBehavior: 'none', paddingBottom: phoneOpen ? calTarget + (selecting ? 160 : 128) : selecting ? 160 : undefined, WebkitTouchCallout: 'none', paddingTop: calView ? 44 : 26 }}
      >
        <FreezeLayout.Provider value={freeze}>

          {/* Tâches toute la journée / sans horaire */}
          {allDayOrUnscheduled.length > 0 && (
            <div className="px-2 pb-2">
              <div className="px-4 py-1 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Toute la journée
              </div>
              <div className="space-y-1.5 px-2">
                {allDayOrUnscheduled.map(task => (
                  <AllDayRow key={task.id} task={task} date={selectedDate} onOpen={setSelectedTask} />
                ))}
              </div>
            </div>
          )}

          {/* Liste chronologique */}
          {displayItems.length === 0 && allDayOrUnscheduled.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 px-8 text-center">
              <div
                className="mb-4 h-20 w-20 rounded-full flex items-center justify-center"
                style={{ backgroundColor: `${settings.accentColor}20` }}
              >
                <Sparkles size={36} style={{ color: 'var(--accent-ink)' }} aria-hidden />
              </div>
              <h3 className="text-lg font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
                Journée libre !
              </h3>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Aucune tâche planifiée. Appuie sur + pour organiser ta journée.
              </p>
            </div>
          ) : (
            <div ref={listRef} className="relative pt-2">
              {/* Rail continu + heure actuelle (pas en vue minimaliste : une ligne par tâche, sans rail) */}
              {density !== 'minimal' && (
                <NowRail ref={nowIndicatorRef} accent={settings.accentColor}
                  nowMinutes={isTodaySelected ? now.getHours() * 60 + now.getMinutes() : selectedDate < todayStr ? Infinity : null}
                  version={`${selectedDate}|${density}|${displayItems.length}|${displayItems.map(i => (i.type === 'task' ? i.task.id + i.task.completed : i.type)).join()}`} />
              )}
              {displayItems.map((item, index) => (
                <Fragment key={item.type === 'task' ? item.task.id : item.type === 'group' ? `group-${item.tasks[0].id}` : `free-${index}`}>
                  {density === 'minimal' && isTodaySelected && !currentTaskId && index === nowInsertIndex && (
                    <CurrentTimeIndicator ref={nowIndicatorRef} accentColor={settings.accentColor} now={now} />
                  )}
                  {item.type === 'task' ? (
                    <TaskCard
                      overlapMinutes={overlapWithPrevious(index)}
                      isCurrent={currentIds.has(item.task.id)}
                      task={item.task}
                      date={selectedDate}
                      density={density}
                      onDetailOpen={setSelectedTask}
                      isPast={
                        selectedDate < todayStr ||
                        (isTodaySelected &&
                          timeToMinutes(item.task.startTime!) + item.task.durationMinutes <= nowMinutes)
                      }
                      doneEarlyPlannedEnd={earlyDoneUntil.has(item.task.id)
                        ? minutesToTime(timeToMinutes(item.task.startTime!) + item.task.durationMinutes)
                        : undefined}
                      collapsedLabel={earlyDoneUntil.has(item.task.id) && (!isTodaySelected
                        || timeToMinutes(item.task.startTime!) + item.task.durationMinutes <= nowMinutes)
                        ? 'Faite'
                        : undefined}
                    />
                  ) : item.type === 'group' ? (
                    <OverlapGroup
                      tasks={item.tasks}
                      date={selectedDate}
                      onDetailOpen={setSelectedTask}
                      density={density}
                      currentIds={currentIds}
                      compact={
                        selectedDate < todayStr ||
                        (isTodaySelected && item.tasks.every(t =>
                          timeToMinutes(t.startTime!) + t.durationMinutes <= nowMinutes))
                      }
                    />
                  ) : (
                    <FreeTimeGap
                      slot={item.slot}
                      density={density}
                      current={isTodaySelected && index === nowInsertIndex && item.slot.startMinutes <= Math.ceil(nowMinutes / 5) * 5}
                    />
                  )}
                </Fragment>
              ))}
              {density === 'minimal' && isTodaySelected && !currentTaskId && nowInsertIndex === displayItems.length && (
                <CurrentTimeIndicator ref={nowIndicatorRef} accentColor={settings.accentColor} now={now} />
              )}
            </div>
          )}
        </FreezeLayout.Provider>
      </div>
      </div>
      </div>

      {/* Sélecteur mensuel dépliable */}
      <AnimatePresence>
        {monthPickerOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/60"
              onClick={() => setMonthPickerOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="fixed top-safe left-4 right-4 z-50 mx-auto max-w-md rounded-3xl p-5 shadow-2xl"
              style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between mb-4">
                <button
                  type="button"
                  onClick={() => setPickerMonth(m => subMonths(m, 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-full"
                  style={{ backgroundColor: 'var(--bg-secondary)' }}
                >
                  <ChevronLeft size={18} />
                </button>
                <span className="text-base font-bold capitalize" style={{ color: 'var(--text-primary)' }}>
                  {format(pickerMonth, 'MMMM yyyy', { locale })}
                </span>
                <button
                  type="button"
                  onClick={() => setPickerMonth(m => addMonths(m, 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-full"
                  style={{ backgroundColor: 'var(--bg-secondary)' }}
                >
                  <ChevronRight size={18} />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 mb-4 text-center">
                {calendarDays.map((day, idx) => {
                  const dateStr = toLocalDateStr(day);
                  const inMonth = isSameMonth(day, pickerMonth);
                  const isSel = dateStr === selectedDate;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSelectedDate(dateStr);
                        setMonthPickerOpen(false);
                      }}
                      className="flex h-10 items-center justify-center rounded-full text-sm font-semibold"
                      style={{
                        backgroundColor: isSel ? settings.accentColor : 'transparent',
                        color: isSel ? 'var(--on-accent)' : inMonth ? 'var(--text-primary)' : 'var(--text-secondary)',
                        opacity: inMonth ? 1 : 0.35,
                      }}
                    >
                      {format(day, 'd')}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  setSelectedDate(todayStr);
                  setMonthPickerOpen(false);
                }}
                className="w-full rounded-2xl py-3 font-semibold text-[color:var(--on-accent)]"
                style={{ backgroundColor: settings.accentColor }}
              >
                Revenir à Aujourd'hui
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Fiche détaillée */}
      <TaskDetailSheet
        task={selectedTask}
        date={selectedDate}
        onClose={() => setSelectedTask(null)}
        onReplace={setSelectedTask}
      />
      <FilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} />
      <OverflowSheet />
      <SelectionBar dayKeys={dayKeys} />
    </div>
  );
}
