// Fiche d'un exercice : sa courbe et ses records, puis toutes ses séances.
import { useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { ChevronRight, Pencil, Star } from 'lucide-react';
import { toLocalDateStr } from '@/lib/dateUtils';
import { useHaptics } from '@/hooks/useHaptics';
import { formatMinutes, workoutDate } from '@/sport/hevy';
import { useSportStore } from '@/sport/useSportStore';
import { buildExercises, records, SPANS, spanStart, usedMetrics, type Span } from '@/sport/progress';
import { clock, logOf, num, setText, weightSeries, workSets } from '@/sport/gym/calc';
import { isMine } from '@/sport/gym/catalog';
import { selectFavorites, selectMeasures, toggleFavorite, useGym } from '@/sport/gym/store';
import { useSportUI } from '@/sport/gym/ui';
import { BottomSheet } from '../BottomSheet';
import { ExoForm, type ExoDraft } from './ExoForm';
import { LineChart } from './LineChart';
import { SportSquare } from './StatsTab';
import { Chip, ExoImage, H3, Segment } from './ui';
import { P, S, shortDate, SOFT, sportOf, useExoOf } from './kit';

export function ExoSheet() {
  const id = useSportUI(s => s.exo);
  const close = () => useSportUI.getState().openExo(null);
  return <BottomSheet open={!!id} onClose={close} z={55} scroll={false}>{id && <Detail key={id} id={id} onClose={close} />}</BottomSheet>;
}

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const workouts = useSportStore(s => s.workouts), templates = useSportStore(s => s.templates), health = useSportStore(s => s.health);
  const items = useGym(s => s.items);
  const exoOf = useExoOf();
  const { vibrateLight } = useHaptics();
  const [tab, setTab] = useState<'stats' | 'history'>('stats');
  const [edit, setEdit] = useState<ExoDraft | null>(null);
  const info = useMemo(() => buildExercises(workouts, templates).find(e => e.key === id) ?? null, [workouts, templates, id]);
  const sport = sportOf(info), exo = exoOf(id, info?.title ?? 'Exercice');
  const fav = selectFavorites(items).has(id);
  const noWeight = exo.body && !!info && !weightSeries(selectMeasures(items), health).length;
  return (
    <>
      <div className="flex flex-shrink-0 items-center gap-3 px-4 pb-3">
        {sport ? <SportSquare kind={info!.kind as 'run' | 'bike'} size={56} /> : <ExoImage exo={exo} size={56} />}
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-[19px] font-bold leading-tight" style={P}>{sport ? info!.title : exo.name}</h2>
          {!sport && <p className="line-clamp-2 text-[13px]" style={S}>{[exo.zone ?? 'Corps entier', exo.detail].filter(Boolean).join(' · ')}</p>}
        </div>
        {isMine(id) && <button type="button" aria-label="Modifier l’exercice" onClick={() => setEdit({ id })} className="flex h-11 w-9 items-center justify-center"><Pencil size={19} style={P} /></button>}
        {!sport && (
          <button type="button" aria-label="Favori" aria-pressed={fav} onClick={() => { vibrateLight(); toggleFavorite(id); }} className="flex h-11 w-9 items-center justify-center">
            <Star size={22} color={fav ? '#FFD60A' : 'var(--text-secondary)'} fill={fav ? '#FFD60A' : 'none'} />
          </button>
        )}
      </div>
      <div className="flex-shrink-0 px-4 pb-3"><Segment label="Affichage" value={tab} onChange={setTab} options={[['stats', 'Statistiques'], ['history', 'Historique']]} /></div>
      <div className="min-h-0 flex-1 overflow-y-auto scroll-touch px-4 pb-8">
        {!info ? <p className="px-6 py-16 text-center text-[16px]" style={S}>Sa courbe commence à ta première séance.</p>
          : tab === 'stats' ? <Curve info={info} /> : <History id={id} body={exo.body} sport={!!sport} />}
        {noWeight && tab === 'stats' && (
          <button type="button" onClick={() => { onClose(); useSportUI.getState().go('book', 'measures'); }} className="mt-4 flex min-h-[52px] w-full items-center gap-2 rounded-2xl px-4 text-left text-[15px] font-semibold" style={{ ...SOFT, color: 'var(--accent-ink)' }}>
            <span className="flex-1">Note ton poids pour gagner des médailles</span><ChevronRight size={18} />
          </button>
        )}
      </div>
      <ExoForm draft={edit} onClose={() => setEdit(null)} z={65} />
    </>
  );
}

function Curve({ info }: { info: NonNullable<ReturnType<typeof buildExercises>[number]> }) {
  const metrics = usedMetrics(info);
  const [metricId, setMetric] = useState(metrics[0]?.id);
  const [span, setSpan] = useState<Span>('3m');
  const [touched, setTouched] = useState<number | null>(null);
  const today = toLocalDateStr();
  const m = metrics.find(x => x.id === metricId) ?? metrics[0];
  if (!m) return <p className="py-16 text-center text-[16px]" style={S}>Pas encore de donnée.</p>;
  const all = info.points.flatMap(p => (p.values[m.id] === undefined ? [] : [{ date: p.date, value: p.values[m.id] }]));
  const start = spanStart(span, today, info.points[0]?.date);
  const points = all.filter(p => p.date >= start);
  const sel = touched !== null && points[touched] ? touched : points.length - 1, cur = points[sel];
  const isTime = /uration/.test(m.id) && info.kind !== 'run' && info.kind !== 'bike';
  const tick = (v: number) => (isTime ? clock(v) : m.id === 'pace' ? clock(v) : m.id === 'duration' ? formatMinutes(Math.round(v)) : Math.abs(v) >= 10_000 ? `${num(Math.round(v / 100) / 10)}k` : num(v));
  return (
    <>
      <div className="flex" role="group" aria-label="Période">
        {SPANS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={span === id} onClick={() => { setSpan(id); setTouched(null); }} className="min-h-[44px] flex-1 text-[14px] font-semibold"
            style={{ color: span === id ? 'var(--text-primary)' : 'var(--text-secondary)', borderBottom: `2px solid ${span === id ? 'var(--accent-color)' : 'transparent'}` }}>{label}</button>
        ))}
      </div>
      <p className="mt-4 flex items-baseline gap-2">
        {cur ? <><span className="text-[28px] font-bold tabular-nums leading-tight" style={P}>{m.fmt(cur.value)}</span><span className="text-[15px]" style={S}>{shortDate(cur.date, today)}</span></>
          : <span className="py-1.5 text-[17px]" style={S}>Aucune séance sur cette période</span>}
      </p>
      <div className="mt-2"><LineChart label={`Courbe : ${m.label}`} points={points} start={start} end={today} selected={sel} onSelect={setTouched} tick={tick} time={isTime || m.id === 'pace' || undefined} /></div>
      <div data-own-swipe className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]" role="group" aria-label="Mesure">
        {metrics.map(x => <Chip key={x.id} on={x.id === m.id} onClick={() => { setMetric(x.id); setTouched(null); }}>{x.short ?? x.label}</Chip>)}
      </div>
      <div className="mb-2 mt-5"><H3>Records</H3></div>
      <div className="overflow-hidden rounded-2xl" style={SOFT}>
        {records(info).map((r, i) => (
          <div key={r.metric.id} className="flex min-h-[52px] items-center gap-3 px-4 py-1.5" style={{ borderTop: i ? '1px solid var(--border-subtle)' : undefined }}>
            <div className="min-w-0 flex-1"><p className="text-[15px]" style={P}>{r.metric.label}</p><p className="text-[12px]" style={S}>{shortDate(r.date, today)}</p></div>
            <p className="text-[16px] font-bold tabular-nums" style={P}>{r.metric.fmt(r.value)}</p>
          </div>
        ))}
      </div>
    </>
  );
}

function History({ id, body, sport }: { id: string; body: boolean; sport: boolean }) {
  const workouts = useSportStore(s => s.workouts), templates = useSportStore(s => s.templates);
  const [shown, setShown] = useState(30);
  const list = useMemo(() => {
    if (sport) { // course, vélo : une ligne par sortie
      const ids = new Set(buildExercises(workouts, templates).find(e => e.key === id)?.points.map(p => p.workoutId));
      return workouts.filter(w => ids.has(w.id)).map(w => ({ w, sets: [] }));
    }
    return workouts.map(w => ({ w, sets: w.exercises.filter(e => (e.exercise_template_id || e.title) === id).flatMap(workSets).map(logOf) })).filter(x => x.sets.length);
  }, [workouts, templates, id, sport]).sort((a, b) => b.w.start_time.localeCompare(a.w.start_time));
  const year = Number(toLocalDateStr().slice(0, 4));
  return (
    <div className="space-y-2.5">
      {list.slice(0, shown).map(({ w, sets }) => {
        const d = parseISO(workoutDate(w));
        return (
          <div key={w.id} className="overflow-hidden rounded-2xl" style={SOFT}>
            <button type="button" onClick={() => useSportUI.getState().openView(w.id)} className="flex min-h-[62px] w-full items-center px-4 text-left">
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-bold first-letter:uppercase" style={P}>{format(d, d.getFullYear() === year ? 'EEEE d MMMM' : 'EEEE d MMMM yyyy', { locale: fr }).replace(/ 1 /, ' 1er ')}</span>
                <span className="block truncate text-[13px]" style={S}>{w.title}{w.garmin?.distance ? ` · ${num(Math.round(w.garmin.distance / 10) / 100)} km` : ''}</span>
              </span>
              <ChevronRight size={18} style={S} className="flex-shrink-0" />
            </button>
            {sets.map((s, i) => <SetLine key={i} n={i + 1} text={setText(s, body)} rpe={s.rpe} />)}
          </div>
        );
      })}
      {list.length > shown && <button type="button" onClick={() => setShown(n => n + 30)} className="min-h-[44px] w-full text-[15px] font-semibold" style={{ color: 'var(--accent-ink)' }}>Voir plus</button>}
    </div>
  );
}

export function SetLine({ n, text, rpe, children, color }: { n: number | string; text: string; rpe?: number; children?: React.ReactNode; color?: string }) {
  return (
    <div className="flex min-h-[37px] items-center px-4 text-[15px] tabular-nums" style={{ borderTop: '1px solid var(--border-subtle)' }}>
      <span className="w-8 flex-shrink-0 font-bold" style={color ? { color } : P}>{n}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2 font-semibold" style={P}>{text}{children}</span>
      {rpe !== undefined && <span className="flex-shrink-0" style={S}>RPE {num(rpe)}</span>}
    </div>
  );
}
