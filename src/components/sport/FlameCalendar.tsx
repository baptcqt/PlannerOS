// Calendrier de la flamme (façon Duolingo) : semaines en feu (au moins une séance) surlignées, ronds des séances,
// navigation par mois ; toucher un jour montre ses séances, qu'on peut ouvrir.
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import { addDays, addMonths, endOfMonth, format, isSameMonth, parseISO, startOfMonth } from 'date-fns';
import { fr } from 'date-fns/locale';
import { useAppStore } from '@/store/useAppStore';
import { useSportStore } from '@/sport/useSportStore';
import { applyGroups } from '@/sport/groups';
import { toLocalDateStr } from '@/lib/dateUtils';
import { workoutDate, type HevyWorkout } from '@/sport/hevy';
import { assignWorkouts, dayStates, flame, flameRecord, mondayOf, weekDates, weekLit, weekSessions, type Session } from '@/sport/plan';
import { sportMeta } from '@/sport/icons';
import { BottomSheet } from './BottomSheet';
import { ActivityLine } from './ActivityLine';

const FLAME = '#FF9F0A';
const GREY = '#8E8E93';
/** Teinte (0-360) d'une couleur #rrggbb */
function hue(hex: string) {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return -1;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const hatch = (c: string) => `repeating-linear-gradient(135deg, ${c}66 0 2px, transparent 2px 5px)`;

export function FlameCalendar({ open, onClose, onOpenSession, onOpenWorkout }: {
  open: boolean; onClose: () => void;
  onOpenSession: (s: Session) => void;
  onOpenWorkout: (w: HevyWorkout, pager?: HevyWorkout[]) => void;
}) {
  const accent = useAppStore(s => s.settings.accentColor);
  const tasks = useAppStore(s => s.tasks);
  const plan = useSportStore(s => s.plan);
  const workouts = useSportStore(s => s.workouts);
  const units = useMemo(() => applyGroups(workouts, plan.groups), [workouts, plan.groups]);
  const today = toLocalDateStr();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [picked, setPicked] = useState<string | null>(null);

  // Semaines (lundi → dimanche) qui touchent le mois affiché
  const weeks = useMemo(() => {
    const out: string[][] = [];
    for (let m = mondayOf(month); m <= endOfMonth(month); m = addDays(m, 7)) out.push(weekDates(m));
    return out;
  }, [month]);
  // Jours de séance « puzzle » : jour prévu couvert par une séance faite ce jour-là (en orange)
  const pieceDays = useMemo(() => {
    const { byPlanned } = assignWorkouts(plan, units);
    return new Set([...byPlanned.entries()].filter(([d, w]) => workoutDate(w) === d).map(([d]) => d));
  }, [plan, units]);
  // Séances hors puzzle : couleur d'accent ; si elle ressemble trop à l'orange de la flamme, version plus claire
  const h = hue(accent);
  const extraColor = h >= 15 && h <= 60 ? `color-mix(in srgb, ${accent} 45%, #FFFFFF)` : accent;
  const states = useMemo(() => dayStates(plan, units, weeks.flat(), today), [plan, units, weeks, today]);
  const fl = useMemo(() => flame(plan, units, today), [plan, units, today]);
  const record = useMemo(() => flameRecord(plan, units, today), [plan, units, today]);
  // Règle de la flamme : une semaine est en feu dès qu'elle compte au moins une séance
  const litWeeks = useMemo(() => new Set(weeks.map(w => w[0]).filter(m => weekLit(plan, units, m))), [weeks, plan, units]);
  const thisWeek = weekDates(mondayOf(new Date()));
  const weekCount = units.filter(w => thisWeek.includes(workoutDate(w))).length;
  const daySessions = useMemo(() => {
    if (!picked) return [];
    return weekSessions(plan, units, tasks, weekDates(mondayOf(parseISO(picked))), today)
      .filter(s => s.plannedDate === picked || (s.workout && workoutDate(s.workout) === picked));
  }, [picked, plan, units, tasks, today]);
  const canNext = startOfMonth(addMonths(month, 1)) <= startOfMonth(new Date());

  const header = (
    <div className="px-5 pb-3">
      <h2 className="text-[22px] font-bold" style={{ color: 'var(--text-primary)' }}>Flamme</h2>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {[
          { v: fl.count, l: `semaine${fl.count > 1 ? 's' : ''} en feu`, c: fl.lit ? FLAME : 'var(--text-primary)' },
          { v: weekCount, l: `séance${weekCount > 1 ? 's' : ''} cette semaine`, c: 'var(--text-primary)' },
          { v: record, l: 'record', c: 'var(--text-primary)' },
        ].map(x => (
          <div key={x.l} className="rounded-2xl p-3" style={{ backgroundColor: 'var(--bg-secondary)' }}>
            <p className="text-[20px] font-bold tabular-nums" style={{ color: x.c }}>{x.v}</p>
            <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>{x.l}</p>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <BottomSheet open={open} onClose={() => { setPicked(null); onClose(); }} header={header} height="85dvh" fixed>
      <div className="px-5 pb-10">
        <div className="flex items-center justify-between py-2">
          <button type="button" aria-label="Mois précédent" onClick={() => { setPicked(null); setMonth(m => addMonths(m, -1)); }}
            className="flex h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
            <ChevronLeft size={18} style={{ color: 'var(--text-primary)' }} />
          </button>
          <p className="text-[17px] font-bold first-letter:uppercase" style={{ color: 'var(--text-primary)' }}>
            {format(month, 'MMMM yyyy', { locale: fr })}
          </p>
          <button type="button" aria-label="Mois suivant" disabled={!canNext} onClick={() => { setPicked(null); setMonth(m => addMonths(m, 1)); }}
            className="flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-30" style={{ backgroundColor: 'var(--bg-secondary)' }}>
            <ChevronRight size={18} style={{ color: 'var(--text-primary)' }} />
          </button>
        </div>

        <div className="mt-1 grid grid-cols-7 text-center text-[11px] font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>
          {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <span key={i}>{d}</span>)}
        </div>
        <div className="mt-1 space-y-1.5">
          {weeks.map(days => {
            const lit = litWeeks.has(days[0]);
            return (
              <div key={days[0]} className="relative grid grid-cols-7 rounded-full py-1"
                style={{ backgroundColor: lit ? `${FLAME}2E` : 'transparent' }}>
                {lit && <Flame size={12} color={FLAME} fill={FLAME} className="absolute -left-3.5 top-1/2 -translate-y-1/2" />}
                {days.map(d => {
                  const inMonth = isSameMonth(parseISO(d), month);
                  const st = states[d] ?? 'none';
                  const circle = st === 'done' ? { backgroundColor: pieceDays.has(d) ? FLAME : extraColor, color: pieceDays.has(d) || extraColor === accent ? '#FFFFFF' : '#1C1C1E' }
                    : st === 'planned' ? { boxShadow: `inset 0 0 0 2px ${accent}` }
                    : st === 'missed' ? { backgroundImage: hatch(accent), boxShadow: `inset 0 0 0 2px ${accent}` }
                    : st === 'moved' ? { backgroundImage: hatch(GREY), boxShadow: `inset 0 0 0 1.5px ${GREY}99` }
                    : {};
                  return (
                    <button key={d} type="button" onClick={() => setPicked(p => (p === d ? null : d))}
                      className="mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold tabular-nums"
                      style={{
                        ...circle, opacity: inMonth ? 1 : 0.3,
                        color: (circle as { color?: string }).color ?? (d === today ? accent : 'var(--text-primary)'),
                        outline: picked === d ? '2px solid var(--text-primary)' : 'none', outlineOffset: 2,
                      }}>
                      {format(parseISO(d), 'd')}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        {picked && (
          <div className="mt-5 space-y-2">
            <p className="text-sm font-semibold first-letter:uppercase" style={{ color: 'var(--text-secondary)' }}>
              {format(parseISO(picked), 'EEEE d MMMM', { locale: fr })}
            </p>
            {daySessions.length ? daySessions.map(s => {
              const w = s.workout;
              if (w?.members) return (
                <div key={s.key} className="space-y-1.5 rounded-2xl p-2" style={{ backgroundColor: 'var(--bg-card)', boxShadow: 'inset 0 0 0 1px var(--bg-secondary)' }}>
                  <p className="px-2 pt-1 text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{w.title} · {w.members.length} activités</p>
                  {w.members.map(m => (
                    <button key={m.id} type="button" className="block w-full" onClick={() => onOpenWorkout(m, w.members)}>
                      <ActivityLine w={m} />
                    </button>
                  ))}
                </div>
              );
              if (w) return (
                <button key={s.key} type="button" className="block w-full" onClick={() => onOpenWorkout(w)}><ActivityLine w={w} /></button>
              );
              const meta = sportMeta(s.type);
              return (
                <button key={s.key} type="button" onClick={() => onOpenSession(s)}
                  className="flex w-full items-center gap-3 rounded-2xl p-3 text-left" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ backgroundColor: `${accent}26` }}>
                    <meta.Icon size={18} color={accent} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{s.task?.title ?? meta.title}</p>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{s.state === 'missed' ? 'Manquée' : 'Prévue'}</p>
                  </div>
                </button>
              );
            }) : (
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Aucune séance ce jour-là.</p>
            )}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
