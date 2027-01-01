// Entraînement : là où on lance une séance. Celle du jour, une de ses routines, ou un entraînement libre.
import { useMemo } from 'react';
import { Check, ChevronRight, Play } from 'lucide-react';
import { toLocalDateStr } from '@/lib/dateUtils';
import { useAppStore } from '@/store/useAppStore';
import { useSportStore } from '@/sport/useSportStore';
import { applyGroups } from '@/sport/groups';
import { sportMeta } from '@/sport/icons';
import { startSession } from '@/sport/gym/actions';
import { selectRoutines, useGym } from '@/sport/gym/store';
import { useSportUI } from '@/sport/gym/ui';
import { useHaptics } from '@/hooks/useHaptics';
import { plannedRoutine, todayStrength } from '@/sport/gym/today';
import { isGymType, type Routine } from '@/sport/gym/types';
import { ExoStrip } from './ExoStrip';
import { routineTotal } from './routineText';
import { Big, H3 } from './ui';
import { CARD, P, S, SOFT } from './kit';

export function TrainScreen() {
  const tasks = useAppStore(s => s.tasks);
  const workouts = useSportStore(s => s.workouts), plan = useSportStore(s => s.plan);
  const items = useGym(s => s.items);
  const today = toLocalDateStr();
  const units = useMemo(() => applyGroups(workouts, plan.groups), [workouts, plan.groups]);
  const s = useMemo(() => todayStrength(plan, units, tasks, today), [plan, units, tasks, today]);
  const routine = s && plannedRoutine(items, plan, s.plannedDate);
  const others = selectRoutines(items).filter(r => r.id !== routine?.id || s?.state === 'done');
  const type = s && isGymType(s.type) ? s.type : 'gym';
  return (
    <div className="flex h-full flex-col" style={{ backgroundColor: 'var(--bg-app)' }}>
      <div className="flex-shrink-0 px-4 pb-3 pt-safe"><h1 className="flex h-11 items-center text-[28px] font-bold tracking-tight" style={P}>Entraînement</h1></div>
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto scroll-touch px-4" style={{ paddingBottom: 'calc(var(--bar-bottom) + 190px)' }}>
        {s && (s.state === 'done' ? (
          <button type="button" onClick={() => useSportStore.getState().setFocusDate(s.plannedDate)} className="flex min-h-[76px] w-full items-center gap-3 rounded-3xl px-4 text-left" style={CARD}>
            <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: '#30D15833', color: 'var(--success-ink)' }}><Check size={22} strokeWidth={3} /></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-[18px] font-bold" style={P}>{s.workout?.title}</span><span className="text-[14px]" style={S}>Faite, bravo</span></span>
            <ChevronRight size={18} style={S} />
          </button>
        ) : (
          <div className="rounded-3xl p-4" style={CARD}>
            <p className="text-[15px] font-semibold" style={{ color: 'var(--accent-ink)' }}>Aujourd’hui</p>
            <h2 className="break-words text-[28px] font-bold leading-tight" style={P}>{routine?.name ?? sportMeta(s.type).title}</h2>
            {routine && <><p className="mb-3 mt-1 text-[15px]" style={S}>{routineTotal(routine.items)}</p><ExoStrip items={routine.items} /></>}
            <div className="mt-4"><Big onClick={() => startSession(routine?.id ?? null, type)}><Play size={18} fill="currentColor" /> Commencer</Big></div>
          </div>
        ))}
        {/* Rien de prévu : l'entraînement libre est la séance à lancer. Sinon il passe après, comme une routine */}
        {(!s || s.state === 'done') ? (
          <div className="rounded-3xl p-4" style={CARD}>
            <h2 className="text-[28px] font-bold leading-tight" style={P}>Entraînement libre</h2>
            <p className="mt-1 text-[15px]" style={S}>Tu ajoutes les exercices au fur et à mesure</p>
            <div className="mt-4"><Big onClick={() => startSession(null, type)}><Play size={18} fill="currentColor" /> Commencer</Big></div>
          </div>
        ) : <StartRow name="Entraînement libre" onStart={() => startSession(null, type)} />}
        {others.length > 0 ? (
          <div className="pt-3">
            <div className="mb-2.5"><H3>Mes routines</H3></div>
            <div className="space-y-2.5">{others.map(r => <StartRow key={r.id} name={r.name} routine={r} onStart={() => startSession(r.id, type)} />)}</div>
          </div>
        ) : !routine && (
          <button type="button" onClick={() => { useSportUI.getState().go('book', 'routines'); useSportUI.getState().plus(); }} className="min-h-[48px] w-full px-4 text-[15px] font-semibold" style={{ color: 'var(--accent-ink)' }}>Créer ma première routine</button>
        )}
      </div>
    </div>
  );
}

/** Une séance qu'on peut lancer d'un toucher */
function StartRow({ name, routine, onStart }: { name: string; routine?: Routine; onStart: () => void }) {
  const { vibrateLight } = useHaptics();
  return (
    <button type="button" aria-label={`Commencer ${name}`} onClick={() => { vibrateLight(); onStart(); }} className="flex w-full items-center gap-3 rounded-3xl p-4 text-left" style={CARD}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[18px] font-bold" style={P}>{name}</span>
        {routine && <><span className="mb-2.5 block text-[14px]" style={S}>{routineTotal(routine.items)}</span><ExoStrip items={routine.items} max={6} /></>}
      </span>
      <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full" style={SOFT} aria-hidden><Play size={19} fill="currentColor" style={P} /></span>
    </button>
  );
}
