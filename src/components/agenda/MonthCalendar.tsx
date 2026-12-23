// Vue calendrier : les mois défilent à la verticale, sans fin (on ajoute des mois en approchant du haut ou du bas),
// avec des points de couleur pour les jours qui ont des tâches. Un appui choisit le jour.
// Quand le jour change ailleurs (« Revenir à aujourd'hui », sélecteur de date, bandeau), le calendrier s'y rend.
// iPhone : révélé sous la feuille des tâches baissée ; iPad : à gauche des tâches.
import { dotColors } from '@/lib/anchors';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, startOfMonth, startOfWeek, subMonths } from 'date-fns';
import { fr } from 'date-fns/locale';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { getTasksForDate, toLocalDateStr } from '@/lib/dateUtils';
import { passesFilter } from '@/lib/categories';
import type { TaskItem } from '@/types';
import { useUnreadDates } from '@/hooks/useUnreadDates';
import { NewsDot } from '@/components/common/SharedCalBadge';

/** Mois rendus autour du jour choisi au départ, puis ajoutés par paquets */
const BEFORE = 3, AFTER = 9, STEP = 6, EDGE = 700;

const monthOf = (date: string) => startOfMonth(new Date(`${date}T12:00:00`));
const key = (m: Date) => format(m, 'yyyy-MM');

export const MonthCalendar = memo(function MonthCalendar({ onPick, className = '', open = true }: { onPick: (date: string) => void; className?: string; open?: boolean }) {
  const { tasks, settings, selectedDate } = useAppStore(useShallow(s => ({ tasks: s.tasks, settings: s.settings, selectedDate: s.selectedDate })));
  const accent = settings.accentColor;
  const unread = useUnreadDates();
  const filter = settings.agendaFilter;
  const today = toLocalDateStr();
  const weekStartsOn: 0 | 1 = settings.firstDayOfWeek === 'monday' ? 1 : 0;

  // Plage de mois affichée : [first, first + count)
  const [range, setRange] = useState(() => ({ first: subMonths(monthOf(selectedDate), BEFORE), count: BEFORE + AFTER + 1 }));
  const months = useMemo(() => Array.from({ length: range.count }, (_, i) => addMonths(range.first, i)), [range]);
  const heads = useMemo(() => eachDayOfInterval({ start: startOfWeek(range.first, { weekStartsOn }), end: endOfWeek(range.first, { weekStartsOn }) })
    .map(d => format(d, 'EEEEE', { locale: fr }).toUpperCase()), [range.first, weekStartsOn]);

  const scrollRef = useRef<HTMLDivElement>(null);
  /** Hauteur avant d'ajouter des mois en haut : on recale le défilement pour que rien ne saute */
  const prepend = useRef<number | null>(null);
  /** Mois à afficher en haut dès qu'il est rendu */
  const goTo = useRef<string | null>(null);
  /** Le jour vient d'être touché dans le calendrier lui-même : pas besoin d'y aller */
  const pickedHere = useRef(false);

  const scrollToMonth = (k: string) => {
    const box = scrollRef.current;
    const el = box?.querySelector<HTMLElement>(`[data-month="${k}"]`);
    if (!box || !el) return false;
    box.scrollTop = el.offsetTop - 30;
    return true;
  };
  // Va au mois du jour choisi : s'il n'est pas dans la plage, on la recentre dessus
  const showSelected = () => {
    const k = selectedDate.slice(0, 7);
    if (scrollToMonth(k)) return;
    goTo.current = k;
    setRange({ first: subMonths(monthOf(selectedDate), BEFORE), count: BEFORE + AFTER + 1 });
  };

  // À chaque ouverture, et quand le jour change ailleurs
  useEffect(() => {
    if (!open) return;
    if (pickedHere.current) { pickedHere.current = false; return; }
    showSelected();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedDate]);

  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    if (goTo.current && scrollToMonth(goTo.current)) { goTo.current = null; prepend.current = null; return; }
    if (prepend.current !== null) { box.scrollTop += box.scrollHeight - prepend.current; prepend.current = null; }
  }, [range]);

  // Défilement sans fin : des mois en plus en approchant d'un bord
  const onScroll = () => {
    const box = scrollRef.current;
    if (!box || prepend.current !== null || goTo.current) return;
    if (box.scrollTop < EDGE) {
      prepend.current = box.scrollHeight;
      setRange(r => ({ first: subMonths(r.first, STEP), count: r.count + STEP }));
    } else if (box.scrollHeight - box.scrollTop - box.clientHeight < EDGE) {
      setRange(r => ({ ...r, count: r.count + STEP }));
    }
  };

  const selRef = useRef(selectedDate);
  useEffect(() => { selRef.current = selectedDate; }, [selectedDate]);
  const pick = useCallback((d: string) => { if (d !== selRef.current) pickedHere.current = true; onPick(d); }, [onPick]);

  return (
    <div ref={scrollRef} onScroll={onScroll} className={`relative overflow-y-auto overflow-x-hidden overscroll-contain scroll-touch px-3 ${className}`} style={{ overflowAnchor: 'none' }} data-no-day-swipe aria-label="Calendrier">
      {/* (overflowAnchor none : le recalage après ajout de mois en haut est fait à la main, comme sur Safari qui n'a pas d'ancrage) */}
      {/* Jours de la semaine, toujours visibles */}
      <div className="sticky top-0 z-[1] grid grid-cols-7 py-1.5 text-center text-xs font-semibold" style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-secondary)' }}>
        {heads.map((h, i) => <span key={i}>{h}</span>)}
      </div>
      {months.map(m => (
        <Month key={key(m)} month={m} weekStartsOn={weekStartsOn} tasks={tasks} filter={filter} unread={unread} routines={settings.dotsRoutines}
          selectedDate={selectedDate.slice(0, 7) === key(m) ? selectedDate : ''} today={today.slice(0, 7) === key(m) ? today : ''} accent={accent} onPick={pick} />
      ))}
    </div>
  );
});

/** Un mois, mémorisé : ses points ne sont calculés qu'une fois (les mois ajoutés ne recalculent pas les autres) */
const Month = memo(function Month({ month, weekStartsOn, tasks, filter, unread, routines, selectedDate, today, accent, onPick }: {
  month: Date; weekStartsOn: 0 | 1; tasks: TaskItem[]; filter: string[] | undefined; unread: Set<string>; routines?: boolean;
  /** Jour choisi / aujourd'hui, seulement s'ils sont dans ce mois (sinon '') : les autres mois ne se redessinent pas */
  selectedDate: string; today: string; accent: string; onPick: (d: string) => void;
}) {
  const realToday = toLocalDateStr();
  const days = useMemo(() => eachDayOfInterval({ start: startOfWeek(startOfMonth(month), { weekStartsOn }), end: endOfWeek(endOfMonth(month), { weekStartsOn }) }), [month, weekStartsOn]);
  const colors = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const d of days) {
      if (!isSameMonth(d, month)) continue;
      const ds = toLocalDateStr(d);
      out.set(ds, dotColors(getTasksForDate(tasks, ds).filter(t => passesFilter(t, filter)), routines));
    }
    return out;
  }, [days, month, tasks, filter, routines]);
  return (
    <section data-month={key(month)} className="scroll-mt-8 pb-3">
      <h3 className="px-1 pb-1 pt-2 text-[17px] font-bold first-letter:uppercase" style={{ color: 'var(--text-primary)' }}>
        {format(month, 'MMMM yyyy', { locale: fr })}
      </h3>
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {days.map(d => {
          if (!isSameMonth(d, month)) return <span key={d.toISOString()} />;
          const ds = toLocalDateStr(d);
          const sel = ds === selectedDate, isToday = ds === today;
          const cols = colors.get(ds) ?? [];
          return (
            <button key={ds} type="button" onClick={() => onPick(ds)} aria-label={format(d, 'EEEE d MMMM', { locale: fr })} aria-pressed={sel}
              className="flex flex-col items-center gap-0.5 py-0.5">
              <span className="relative flex h-9 w-9 items-center justify-center rounded-full text-[15px] font-semibold tabular-nums"
                style={{ backgroundColor: sel ? accent : 'transparent', color: sel ? 'var(--on-accent)' : isToday ? accent : ds < realToday ? 'var(--text-secondary)' : 'var(--text-primary)', boxShadow: isToday && !sel ? `inset 0 0 0 1.5px ${accent}` : undefined }}>
                {format(d, 'd')}
                {unread.has(ds) && <NewsDot ring="var(--bg-app)" className="absolute right-0 top-0" />}
              </span>
              <span className="flex h-1.5 gap-0.5">
                {cols.map(c => <span key={c} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c }} />)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
});
