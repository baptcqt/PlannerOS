// Bandeau des semaines : on le fait glisser, et le rond du jour choisi se déplace jusqu'au bon jour.
// Mêmes 7 colonnes que la vue mois (MonthCalendar) : les jours restent alignés d'une vue à l'autre.
import { dotColors } from '@/lib/anchors';
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform, type MotionValue } from 'framer-motion';
import { Puzzle } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { getTasksForDate, toLocalDateStr } from '@/lib/dateUtils';
import { isShown } from '@/lib/categories';
import { addDays, differenceInCalendarDays, eachDayOfInterval, format, parseISO, startOfWeek } from 'date-fns';
import { fr, enUS } from 'date-fns/locale';
import type { DayState } from '@/sport/plan';
import type { AppSettings, TaskItem } from '@/types';
import { useUnreadDates } from '@/hooks/useUnreadDates';
import { NewsDot } from '@/components/common/SharedCalBadge';

/** Variante de l'onglet Sport : même bandeau, mais les ronds montrent les séances */
export interface SportStripProps {
  weekOffset: number;
  onWeekOffsetChange: (offset: number) => void;
  states: Record<string, DayState>;
  /** Jours où une séance est prévue : petite pièce de puzzle dessous, pleine quand la séance est faite */
  planned: Record<string, 'todo' | 'done'>;
  /** Jours où la séance faite n'était pas prévue (ni rattrapage) : rond pâle */
  extra: Record<string, boolean>;
  onPress: () => void;
}

/** Version pâle d'une couleur (séance non prévue), lisible avec un texte foncé */
export const paleOf = (c: string) => `color-mix(in srgb, ${c} 45%, #FFFFFF)`;

const GREY = '#8E8E93';
const hatch = (c: string) => `repeating-linear-gradient(135deg, ${c}66 0 2px, transparent 2px 5px)`;

/** Les lettres des jours, communes aux vues semaine et mois */
export function WeekLetters({ className = '' }: { className?: string }) {
  const english = useAppStore(s => s.settings.language === 'en');
  const weekStartsOn: 0 | 1 = useAppStore(s => s.settings.firstDayOfWeek) === 'monday' ? 1 : 0;
  const start = startOfWeek(new Date(), { weekStartsOn });
  return (
    <div className={`grid grid-cols-7 text-center text-xs font-semibold ${className}`} style={{ color: 'var(--text-secondary)' }}>
      {eachDayOfInterval({ start, end: addDays(start, 6) }).map(d => (
        <span key={d.getDay()}><span aria-hidden>{format(d, 'EEEEE', { locale: english ? enUS : fr }).toUpperCase()}</span></span>
      ))}
    </div>
  );
}

const SPRING = { type: 'spring', stiffness: 170, damping: 25, mass: 0.9 } as const;
/** Va à la cible en glissant ; si elle est loin, le trajet est raccourci : on voit défiler, sans attendre */
function glide(mv: MotionValue<number>, to: number, far: number, still: boolean) {
  const gap = to - mv.get();
  if (still) { mv.set(to); return; }
  if (Math.abs(gap) > far) mv.set(to - Math.sign(gap) * far);
  animate(mv, to, SPRING);
}

export function WeekStrip({ sport, tick = 0, onWeek }: {
  sport?: SportStripProps;
  /** Change à chaque appui sur « aujourd'hui » : le bandeau revient au jour choisi */
  tick?: number;
  /** Milieu de la semaine affichée (pour le mois du titre) ; null : la semaine du jour choisi */
  onWeek?: (mid: string | null) => void;
}) {
  const { selectedDate, setSelectedDate, tasks, settings } = useAppStore(
    useShallow(state => ({
      selectedDate: state.selectedDate,
      setSelectedDate: state.setSelectedDate,
      tasks: state.tasks,
      settings: state.settings,
    }))
  );
  const still = !!useReducedMotion();
  const today = toLocalDateStr();
  const weekStartsOn: 0 | 1 = settings.firstDayOfWeek === 'monday' ? 1 : 0;
  // Semaine 0 : celle d'aujourd'hui
  const base = useMemo(() => startOfWeek(parseISO(today), { weekStartsOn }), [today, weekStartsOn]);
  const selDay = differenceInCalendarDays(parseISO(selectedDate), base);
  const selWeek = Math.floor(selDay / 7);

  const [internalOffset, setInternalOffset] = useState(selWeek);
  const weekOffset = sport ? sport.weekOffset : internalOffset;
  const setWeek = (w: number) => { if (sport) sport.onWeekOffsetChange(w); else setInternalOffset(w); };

  // Position du bandeau (en semaines) et du rond (en jours) : hors React, seule la semaine du milieu déclenche un rendu
  const pos = useMotionValue(weekOffset);
  const dot = useMotionValue(selDay);
  const [center, setCenter] = useState(weekOffset);
  useMotionValueEvent(pos, 'change', p => { const c = Math.round(p); if (c !== center) setCenter(c); });
  const x = useTransform(pos, p => `${-p * 100}%`);
  const left = useTransform(dot, d => `${((d + 0.5) / 7) * 100}%`);

  // Le jour choisi a changé (calendrier, « aujourd'hui », jour suivant) : sa semaine revient, le rond aussi
  useEffect(() => { if (!sport) setInternalOffset(selWeek); }, [selWeek, tick, sport]);
  useEffect(() => { glide(pos, weekOffset, 5, still); }, [weekOffset, tick, pos, still]);
  useEffect(() => { glide(dot, selDay, 35, still); }, [selDay, dot, still]);
  useEffect(() => { onWeek?.(internalOffset === selWeek ? null : toLocalDateStr(addDays(base, internalOffset * 7 + 3))); }, [internalOffset, selWeek, base, onWeek]);

  const box = useRef<HTMLDivElement>(null);
  const from = useRef(0);
  const pannedAt = useRef(0);

  // Pastilles rouges : jours où un calendrier partagé a changé (et au bord, si c'est dans une autre semaine)
  const unreadAll = useUnreadDates();
  const unread = useMemo(() => (sport ? new Set<string>() : unreadAll), [sport, unreadAll]);
  const first = toLocalDateStr(addDays(base, weekOffset * 7)), last = toLocalDateStr(addDays(base, weekOffset * 7 + 6));
  const newsBefore = [...unread].some(d => d < first), newsAfter = [...unread].some(d => d > last);

  const press = (d: string) => {
    if (Date.now() - pannedAt.current < 250) return; // fin d'un glissé
    if (sport) sport.onPress(); else setSelectedDate(d);
  };
  const pressRef = useRef(press);
  useEffect(() => { pressRef.current = press; });
  const onPress = useMemo(() => (d: string) => pressRef.current(d), []);

  return (
    <div className="relative">
      {sport && <WeekLetters className="pb-1" />}
      <motion.div ref={box} className="relative overflow-hidden" style={{ touchAction: 'pan-y' }}
        onPanStart={() => { pos.stop(); from.current = pos.get(); }}
        onPan={(_, i) => { pannedAt.current = Date.now(); pos.set(from.current - i.offset.x / (box.current?.offsetWidth || 1)); }}
        onPanEnd={(_, i) => {
          pannedAt.current = Date.now();
          const go = Math.abs(i.velocity.x) > 350 ? -Math.sign(i.velocity.x) : Math.abs(i.offset.x) > 60 ? -Math.sign(i.offset.x) : 0;
          if (go) setWeek(weekOffset + go); else glide(pos, weekOffset, 5, still);
        }}>
        <motion.div className="relative h-[52px]" style={{ x }}>
          {!sport && <motion.span aria-hidden data-day-dot className="absolute top-0.5 -ml-[18px] h-9 w-9 rounded-full" style={{ left, backgroundColor: settings.accentColor }} />}
          {[center - 1, center, center + 1].map(w => (
            <Week key={w} index={w} start={toLocalDateStr(addDays(base, w * 7))} shown={w === weekOffset} selectedDate={w === selWeek && !sport ? selectedDate : ''} today={today}
              tasks={tasks} settings={settings} unread={unread} sport={sport} onPress={onPress} />
          ))}
        </motion.div>
      </motion.div>
      {newsBefore && <span role="img" aria-label="Nouveautés dans une semaine précédente" className="absolute left-0 top-4"><NewsDot size={8} /></span>}
      {newsAfter && <span role="img" aria-label="Nouveautés dans une semaine suivante" className="absolute right-0 top-4"><NewsDot size={8} /></span>}
      {/* Clavier et lecteurs d'écran : le geste a son équivalent */}
      <button type="button" className="sr-only" onClick={() => setWeek(weekOffset - 1)}>Semaine précédente</button>
      <button type="button" className="sr-only" onClick={() => setWeek(weekOffset + 1)}>Semaine suivante</button>
    </div>
  );
}

const Week = memo(function Week({ index, start, shown, selectedDate, today, tasks, settings, unread, sport, onPress }: {
  index: number; start: string; shown: boolean;
  /** Jour choisi, seulement s'il est dans cette semaine */
  selectedDate: string; today: string; tasks: TaskItem[]; settings: AppSettings; unread: Set<string>; sport?: SportStripProps; onPress: (d: string) => void;
}) {
  const days = useMemo(() => { const s = parseISO(start); return eachDayOfInterval({ start: s, end: addDays(s, 6) }); }, [start]);
  const dots = useMemo(() => days.map(d => (sport ? [] : dotColors(getTasksForDate(tasks, toLocalDateStr(d)).filter(t => isShown(t, settings.agendaHidden)), settings.dotsRoutines))),
    [days, sport, tasks, settings.agendaHidden, settings.dotsRoutines]);
  const accent = settings.accentColor;
  return (
    <div className="absolute inset-y-0 grid w-full grid-cols-7" style={{ left: `${index * 100}%` }} inert={!shown || undefined} data-week={shown ? 'shown' : undefined}>
      {days.map((day, i) => {
        const dateStr = toLocalDateStr(day), isSelected = dateStr === selectedDate, isTodayDay = dateStr === today;
        const state = sport?.states[dateStr] ?? 'none';
        const circle = !sport ? {}
          : state === 'done' ? { backgroundColor: sport.extra[dateStr] ? paleOf(accent) : accent }
          : state === 'planned' ? { boxShadow: `inset 0 0 0 2px ${accent}` }
          : state === 'missed' ? { backgroundImage: hatch(accent), boxShadow: `inset 0 0 0 2px ${accent}` }
          : state === 'moved' ? { backgroundImage: hatch(GREY), boxShadow: `inset 0 0 0 1.5px ${GREY}99` }
          : {};
        const filled = isSelected || state === 'done';
        return (
          <motion.button key={dateStr} type="button" whileTap={{ scale: 0.9 }} onClick={() => onPress(dateStr)}
            aria-label={format(day, 'EEEE d MMMM', { locale: settings.language === 'en' ? enUS : fr })} aria-pressed={sport ? undefined : isSelected}
            className="relative flex min-h-[52px] flex-col items-center gap-0.5 pt-0.5">
            <span className="relative flex h-9 w-9 items-center justify-center rounded-full text-[15px] font-semibold tabular-nums"
              style={{ ...circle, transition: `color .14s ${isSelected ? '.2s' : '0s'}`, /* le chiffre change quand le rond arrive */ color: filled
                ? (sport?.extra[dateStr] && state === 'done' ? '#1C1C1E' : 'var(--on-accent)')
                : isTodayDay ? 'var(--accent-ink)' : 'var(--text-primary)' }}>
              {format(day, 'd')}
              {unread.has(dateStr) && <NewsDot ring="var(--bg-app)" className="absolute right-0 top-0" />}
            </span>
            <span className="flex h-1.5 items-center gap-0.5">
              {dots[i].map(c => <span key={c} className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c }} />)}
              {sport?.planned[dateStr] && <Puzzle size={11} strokeWidth={2.4} color="#FF9F0A"
                fill={sport.planned[dateStr] === 'done' ? '#FF9F0A' : 'none'}
                aria-label={sport.planned[dateStr] === 'done' ? 'Pièce gagnée' : 'Séance prévue'} />}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
});
