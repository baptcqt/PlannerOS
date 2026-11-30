// Écran principal Agenda – timeline heure par heure avec Drag & Drop et sélecteur mensuel
import { useState, useRef, useEffect, useMemo, useCallback, forwardRef, Fragment } from 'react';
import { useDaySwipe } from '@/hooks/useDaySwipe';
import { motion, AnimatePresence } from 'framer-motion';
import {
  format, parseISO, startOfMonth, endOfMonth, startOfWeek,
  endOfWeek, eachDayOfInterval, isSameMonth, addMonths, subMonths, addDays
} from 'date-fns';
import { fr, enUS } from 'date-fns/locale';
import {
  AlignJustify, List, Minus, ChevronRight, ChevronLeft,
  ArrowUpRight, X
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
import { TaskDetailSheet } from './TaskDetailSheet';
import { EnergyMonitor } from './EnergyMonitor';
import type { TaskItem, DisplayDensity } from '@/types';
import { isOverdue } from '@/lib/reminders';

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
      <span className="w-11 text-right text-[10px] font-bold tabular-nums" style={{ color: accentColor }}>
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
  menstrual: { emoji: '❄️', label: 'Phase menstruelle', color: '#60A5FA' },
  follicular: { emoji: '🌸', label: 'Phase folliculaire', color: '#34D399' },
  ovulatory: { emoji: '☀️', label: 'Phase ovulatoire', color: '#F5B731' },
  luteal: { emoji: '🍂', label: 'Phase lutéale', color: '#FB923C' },
};

function DensitySelector({
  density,
  onChange,
  accentColor,
}: {
  density: DisplayDensity;
  onChange: (d: DisplayDensity) => void;
  accentColor: string;
}) {
  const options: { value: DisplayDensity; label: string; icon: React.ComponentType<{ size?: number; color?: string }> }[] = [
    { value: 'complete', label: 'Complet', icon: AlignJustify },
    { value: 'simplified', label: 'Simplifié', icon: List },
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
    <div className="relative">
      <div className="flex items-center gap-1 rounded-xl p-1" style={{ backgroundColor: 'var(--bg-secondary)' }}>
        {options.map(({ value, label, icon: Icon }) => {
          const active = density === value;
          return (
            <motion.button
              key={value}
              type="button"
              whileTap={{ scale: 0.88 }}
              onClick={() => { onChange(value); setFlash(label); }}
              className="flex h-8 w-8 items-center justify-center rounded-lg"
              style={{ backgroundColor: active ? accentColor : 'transparent' }}
              aria-label={label}
              title={label}
            >
              <Icon size={14} color={active ? '#FFFFFF' : 'var(--text-secondary)'} />
            </motion.button>
          );
        })}
      </div>
      <AnimatePresence>
        {flash && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute right-0 top-full z-20 mt-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold text-white shadow-lg"
            style={{ backgroundColor: accentColor }}
          >
            {flash === 'Complet' ? 'Vue complète' : flash === 'Simplifié' ? 'Vue simplifiée' : 'Vue minimaliste'}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function AgendaScreen() {
  const {
    tasks, settings, selectedDate, setSelectedDate,
    updateSettings, setRescheduleOpen,
  } = useAppStore(
    useShallow(state => ({
      tasks: state.tasks,
      settings: state.settings,
      selectedDate: state.selectedDate,
      setSelectedDate: state.setSelectedDate,
      updateSettings: state.updateSettings,
      setRescheduleOpen: state.setRescheduleOpen,
    }))
  );

  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [pickerMonth, setPickerMonth] = useState(() => parseISO(selectedDate));
  const [overdueDismissed, setOverdueDismissed] = useState(false);
  const timelineRef = useRef<HTMLDivElement>(null);
  const nowIndicatorRef = useRef<HTMLDivElement>(null);

  // Swipe gauche/droite sur la timeline : jour suivant / précédent
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const handleDaySwipe = useCallback((direction: 1 | -1) => {
    setSelectedDate(toLocalDateStr(addDays(parseISO(selectedDateRef.current), direction)));
    timelineRef.current?.scrollTo({ top: 0 });
  }, [setSelectedDate]);
  useDaySwipe(timelineRef, handleDaySwipe);
  const now = useNow();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();


  // Tâches passées non terminées pour la bannière Replanifier
  // Recalculé avec l'horloge : reste juste si l'app reste ouverte après minuit
  const todayStr = toLocalDateStr(now);
  // Tâches à replanifier : jours passés + tâches d'aujourd'hui déjà terminées (heure de fin passée)
  const overdueCount = useMemo(
    () => tasks.filter(t => isOverdue(t, now, settings)).length,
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
        return r.s < e && r.e > s && r.e >= e;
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
      if (current && start < groupEnd) {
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
      if (idx === -1) items.push(entry);
      else items.splice(idx, 0, entry);
    }
    return items;
  }, [activeTasks, scheduledTasks, freeSlots, earlyDoneUntil, dayBounds]);

  const cyclePhase =
    settings.cycleEnabled && settings.cycleLastPeriodStart
      ? getCyclePhase(selectedDate, settings.cycleLastPeriodStart, settings.cycleLength, settings.periodLength)
      : null;

  const locale = settings.language === 'en' ? enUS : fr;
  const selectedDateObj = parseISO(selectedDate);
  const dayAndMonth = format(selectedDateObj, 'd MMMM', { locale });
  const weekday = format(selectedDateObj, 'EEEE', { locale });
  const year = format(selectedDateObj, 'yyyy');

  const allDayOrUnscheduled = dayTasks.filter(t => t.startTime === null || t.isAllDay);
  const isTodaySelected = selectedDate === todayStr;

  // Aujourd'hui, les créneaux libres s'adaptent à l'heure : un créneau déjà
  // passé disparaît, celui en cours ne compte que le temps qu'il reste.
  const displayItems = useMemo(() => {
    if (!isTodaySelected) return timelineItems;
    const fromMinutes = Math.ceil(nowMinutes / 5) * 5; // arrondi aux 5 min suivantes
    return timelineItems.flatMap((item): typeof timelineItems => {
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
  }, [timelineItems, isTodaySelected, nowMinutes]);

  // Position de la barre « maintenant » : juste avant le premier élément qui
  // commence après l'heure actuelle (ou en fin de liste si tout est passé).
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
      nowIndicatorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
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
            className="flex min-w-0 flex-col items-start text-left min-h-[44px]"
            aria-label="Choisir une date"
          >
            <span className="text-[13px] font-semibold capitalize" style={{ color: settings.accentColor }}>
              {isTodaySelected ? "Aujourd'hui · " : ''}{weekday}
            </span>
            <span className="flex items-center gap-1 whitespace-nowrap text-[24px] font-bold leading-tight tracking-tight" style={{ color: 'var(--text-primary)' }}>
              {dayAndMonth}
              {/* L'année n'est utile que si ce n'est pas l'année en cours */}
              {year !== format(now, 'yyyy') && (
                <span style={{ color: 'var(--text-secondary)' }}>{year}</span>
              )}
              <ChevronRight size={20} strokeWidth={3} style={{ color: settings.accentColor }} />
            </span>
          </button>

          <DensitySelector
            density={settings.displayDensity}
            onChange={(d) => updateSettings({ displayDensity: d })}
            accentColor={settings.accentColor}
          />
        </div>

        {/* Indicateur Cycle des saisons */}
        {cyclePhase && (
          <div className="flex items-center gap-1.5 mb-2">
            <span className="text-sm">{CYCLE_PHASE_CONFIG[cyclePhase].emoji}</span>
            <span className="text-xs font-medium" style={{ color: CYCLE_PHASE_CONFIG[cyclePhase].color }}>
              {CYCLE_PHASE_CONFIG[cyclePhase].label}
            </span>
          </div>
        )}

        {/* Bandeau 7 jours */}
        <WeekStrip />

        {/* Moniteur d'énergie */}
        {settings.energyMonitorEnabled && (
          <EnergyMonitor
            tasks={dayTasks}
            budget={settings.dailyEnergyBudget}
            accentColor={settings.accentColor}
          />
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
              <ArrowUpRight size={16} style={{ color: settings.accentColor }} />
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

      {/* Feuille Timeline arrondie (style Structured) */}
      <div
        ref={timelineRef}
        className="flex-1 overflow-y-auto scroll-touch rounded-t-[28px] pb-32 relative"
        style={{ backgroundColor: 'var(--bg-card)', touchAction: 'pan-y' }}
      >
        {/* Poignée discrète */}
        <div className="flex justify-center pt-2.5 pb-1">
          <div className="h-1 w-10 rounded-full opacity-25" style={{ backgroundColor: 'var(--text-secondary)' }} />
        </div>

          {/* Tâches toute la journée / sans horaire */}
          {allDayOrUnscheduled.length > 0 && (
            <div className="px-2 pb-2">
              <div className="px-4 py-1 text-[11px] font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>
                Toute la journée
              </div>
              {allDayOrUnscheduled.map(task => (
                <TaskCard
                  key={task.id}
                  task={task}
                  date={selectedDate}
                  density={settings.displayDensity}
                  onDetailOpen={setSelectedTask}
                  isPast={selectedDate < todayStr}
                />
              ))}
            </div>
          )}

          {/* Liste chronologique */}
          {displayItems.length === 0 && allDayOrUnscheduled.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 px-8 text-center">
              <div
                className="mb-4 h-20 w-20 rounded-full flex items-center justify-center"
                style={{ backgroundColor: `${settings.accentColor}20` }}
              >
                <span className="text-4xl">✨</span>
              </div>
              <h3 className="text-lg font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>
                Journée libre !
              </h3>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Aucune tâche planifiée. Appuie sur + pour organiser ta journée.
              </p>
            </div>
          ) : (
            <div className="pt-2">
              {displayItems.map((item, index) => (
                <Fragment key={item.type === 'task' ? item.task.id : item.type === 'group' ? `group-${item.tasks[0].id}` : `free-${index}`}>
                  {isTodaySelected && index === nowInsertIndex && (
                    <CurrentTimeIndicator ref={nowIndicatorRef} accentColor={settings.accentColor} now={now} />
                  )}
                  {item.type === 'task' ? (
                    <TaskCard
                      task={item.task}
                      date={selectedDate}
                      density={settings.displayDensity}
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
                      density={settings.displayDensity}
                      compact={
                        selectedDate < todayStr ||
                        (isTodaySelected && item.tasks.every(t =>
                          timeToMinutes(t.startTime!) + t.durationMinutes <= nowMinutes))
                      }
                    />
                  ) : (
                    <FreeTimeGap
                      slot={item.slot}
                      density={settings.displayDensity}
                      current={isTodaySelected && index === nowInsertIndex && item.slot.startMinutes <= Math.ceil(nowMinutes / 5) * 5}
                    />
                  )}
                </Fragment>
              ))}
              {isTodaySelected && nowInsertIndex === displayItems.length && (
                <CurrentTimeIndicator ref={nowIndicatorRef} accentColor={settings.accentColor} now={now} />
              )}
            </div>
          )}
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
                        color: isSel ? '#FFFFFF' : inMonth ? 'var(--text-primary)' : 'var(--text-secondary)',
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
                className="w-full rounded-2xl py-3 font-semibold text-white"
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
    </div>
  );
}
