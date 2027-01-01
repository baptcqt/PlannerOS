// Séance PlannerOS faite : temps, volume, séries, montre, répartition, puis chaque exercice avec ses séries, le RPE et les médailles.
import { useMemo, useState, type ReactNode } from 'react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { ChevronRight, Ellipsis, Medal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useSportStore } from '@/sport/useSportStore';
import { formatMinutes, workoutDate, workoutStats, type HevyWorkout } from '@/sport/hevy';
import { allMedals, logOf, plural, setText, split, volumeText, weightSeries, zonePoints } from '@/sport/gym/calc';
import { openEdit, removeSession, sessionById } from '@/sport/gym/actions';
import { sessionIdOf } from '@/sport/gym/session';
import { selectMeasures, useGym } from '@/sport/gym/store';
import { DEFAULT_REST, DEFAULT_SETS } from '@/sport/gym/types';
import { ActionBar } from './ActionBar';
import { SetLine } from './ExoSheet';
import { RoutineSheet, type RoutineDraft } from './RoutineSheet';
import { SupersetBar } from './Superset';
import { ExoImage, H3, Round, Tile } from './ui';
import { P, S, SOFT, useExoOf } from './kit';

export function GymHeader({ w, z, onClose }: { w: HevyWorkout; z: number; onClose: () => void }) {
  const [menu, setMenu] = useState(false);
  const [draft, setDraft] = useState<RoutineDraft | null>(null);
  const id = sessionIdOf(w.id)!;
  const toRoutine = () => {
    const s = sessionById(id);
    if (s) setDraft({ items: s.exos.map(e => ({ ex: e.ex, sets: Math.min(10, e.sets.length || DEFAULT_SETS), rest: e.rest ?? DEFAULT_REST, ...(e.ss ? { ss: e.ss } : {}) })) });
  };
  return (
    <div className="flex items-start gap-2 px-4 pb-3">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] first-letter:uppercase" style={S}>{format(parseISO(w.start_time), "EEEE d MMMM 'à' HH:mm", { locale: fr })}</p>
        <h2 className="break-words text-[24px] font-bold leading-tight" style={P}>{w.title}</h2>
        <p className="text-[14px]" style={S}>{plural(w.exercises.length, 'exercice')}</p>
      </div>
      <Round label="Plus d’actions" Icon={Ellipsis} onClick={() => setMenu(true)} />
      <ActionBar title={menu ? `Séance du ${format(parseISO(w.start_time), 'd MMM', { locale: fr })}` : null} z={z + 20} onClose={() => setMenu(false)} actions={[
        { label: 'Modifier', Icon: Pencil, run: () => { onClose(); openEdit(id); } },
        ...(w.gym?.routine ? [] : [{ label: 'En faire une routine', Icon: Plus, run: toRoutine }]),
        { label: 'Supprimer', Icon: Trash2, red: true, run: () => { onClose(); removeSession(id); } },
      ]} />
      <RoutineSheet draft={draft} z={z + 5} onClose={() => setDraft(null)} />
    </div>
  );
}

export function GymDetail({ w, media, watch, onExercise }: { w: HevyWorkout; /** photos ; détail complet de la montre */ media?: ReactNode; watch?: ReactNode; onExercise?: (key: string) => void }) {
  const workouts = useSportStore(s => s.workouts), health = useSportStore(s => s.health);
  const items = useGym(s => s.items);
  const exoOf = useExoOf();
  const [more, setMore] = useState(false);
  const medals = useMemo(() => allMedals(workouts.filter(x => x.exercises.length), exoOf, weightSeries(selectMeasures(items), health)), [workouts, exoOf, items, health]);
  const st = workoutStats(w), zones = split(zonePoints([w], exoOf)), g = w.watch;
  const tiles = g ? ([['FC moy.', g.avgHr, 'bpm'], ['FC max', g.maxHr, 'bpm'], ['Calories', g.calories, 'kcal']] as const).filter(t => t[1]) : [];
  return (
    <div className="space-y-5 px-4 pb-10" data-day={workoutDate(w)}>
      {w.description && <p className="text-[15px] leading-relaxed" style={P}>{w.description}</p>}
      <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2"><Tile label="Temps" value={formatMinutes(st.minutes)} /><Tile label="Volume" value={volumeText(st)} /><Tile label="Séries" value={String(st.sets)} /></div>
      {media}
      {tiles.length > 0 && (
        <div>
          <div className="mb-2 flex items-center"><H3>Montre</H3><span className="flex-1" />
            {watch && <button type="button" onClick={() => setMore(v => !v)} className="tap44 px-1 text-[14px] font-semibold" style={{ color: 'var(--accent-ink)' }}>{more ? 'Voir moins' : 'Voir plus'}</button>}</div>
          {more ? watch : <div className="grid auto-cols-fr grid-flow-col gap-2">{tiles.map(([label, v, unit]) => <Tile key={label} label={label} value={`${Math.round(v!)} ${unit}`} />)}</div>}
        </div>
      )}
      {zones.length > 0 && (
        <div>
          <div className="mb-2"><H3>Split musculaire</H3></div>
          <div className="rounded-3xl px-4 py-2.5" style={SOFT}>
            {zones.map(z => (
              <div key={z.zone} className="flex min-h-[32px] items-center gap-3 text-[15px]">
                <span className="w-[86px] flex-shrink-0" style={P}>{z.zone}</span>
                <span className="h-2.5 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: 'color-mix(in srgb, var(--text-secondary) 22%, transparent)' }}><span className="block h-full rounded-full" style={{ width: `${z.pct}%`, backgroundColor: 'var(--accent-color)' }} /></span>
                <span className="w-12 whitespace-nowrap text-right tabular-nums" style={S}>{z.pct} %</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div>
        <div className="mb-2"><H3>Exercices</H3></div>
        <div className="space-y-2.5">
          {w.exercises.map((e, ei) => {
            const exo = exoOf(e.exercise_template_id, e.title);
            return (
              <div key={`${e.exercise_template_id}-${ei}`} className="relative overflow-hidden rounded-3xl" style={SOFT}>
                {e.superset_id != null && <SupersetBar n={e.superset_id} />}
                <button type="button" onClick={() => onExercise?.(e.exercise_template_id)} className="flex min-h-[64px] w-full items-center gap-3 px-3 text-left">
                  <ExoImage exo={exo} name={e.title} /><span className="line-clamp-2 min-w-0 flex-1 text-[16px] font-semibold leading-tight" style={P}>{e.title}</span><ChevronRight size={18} style={S} className="flex-shrink-0" />
                </button>
                {e.sets.map((s, si) => <SetLine key={si} n={si + 1} text={setText(logOf(s), exo.body)} rpe={s.rpe ?? undefined}>
                  {medals.has(`${w.id}|${ei}|${si}`) && <Medal size={18} color="#FFD60A" className="flex-shrink-0" role="img" aria-label="Record" aria-hidden={false} />}
                </SetLine>)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
