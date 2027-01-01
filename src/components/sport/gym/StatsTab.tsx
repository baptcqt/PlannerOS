// Carnet › Statistiques : répartition musculaire, puis chaque exercice (favoris d'abord). Course et vélo y ont aussi leur ligne.
import { useMemo, useState } from 'react';
import { ChartLine, ChevronRight, Star } from 'lucide-react';
import { toLocalDateStr } from '@/lib/dateUtils';
import { useHaptics } from '@/hooks/useHaptics';
import { formatMinutes } from '@/sport/hevy';
import { sportMeta } from '@/sport/icons';
import { useSportStore } from '@/sport/useSportStore';
import { buildExercises, usedMetrics } from '@/sport/progress';
import { setText, volumeText } from '@/sport/gym/calc';
import { balance, exoLines, isStrength, lastBest, PERIODS, PERIOD_TEXT, scaleOf, type Period } from '@/sport/gym/stats';
import { selectFavorites, useGym } from '@/sport/gym/store';
import { useSportUI } from '@/sport/gym/ui';
import { BottomSheet } from '../BottomSheet';
import { Radar } from './Radar';
import { Spark } from './LineChart';
import { Empty, ExoImage, H3, Segment, Tile } from './ui';
import { CARD, P, S, SOFT, sportOf, useExoOf } from './kit';

export function SportSquare({ kind, size = 44 }: { kind: 'run' | 'bike'; size?: number }) {
  const { Icon } = sportMeta(kind);
  return <span className="flex flex-shrink-0 items-center justify-center" style={{ ...SOFT, width: size, height: size, borderRadius: size * 0.27, color: 'var(--accent-ink)' }}><Icon size={size * 0.5} /></span>;
}

export function StatsTab() {
  const { workouts, templates } = useSportStore();
  const favs = selectFavorites(useGym(s => s.items));
  const exoOf = useExoOf();
  const [open, setOpen] = useState(false);
  const { vibrateLight } = useHaptics();
  const today = toLocalDateStr();
  const lines = useMemo(() => exoLines(buildExercises(workouts, templates), favs), [workouts, templates, favs]);
  const byId = useMemo(() => new Map(workouts.map(w => [w.id, w])), [workouts]);
  const strength = workouts.some(isStrength);
  const month = useMemo(() => balance(workouts, exoOf, '30', today), [workouts, exoOf, today]);
  if (!lines.length && !strength) return <Empty Icon={ChartLine} text="Tes statistiques arrivent après ta première séance." action="Aller à l’entraînement" onAction={() => useSportUI.getState().go('train')} />;
  return (
    <div className="space-y-2.5">
      {strength && (
        <button type="button" onClick={() => { vibrateLight(); setOpen(true); }} className="flex w-full items-center gap-4 rounded-3xl p-4 text-left" style={CARD}>
          <span className="flex-shrink-0"><Radar now={month.now.points} scale={scaleOf(month.now.points)} size={84} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] font-bold leading-tight" style={P}>Répartition musculaire</span>
            <span className="mt-0.5 block text-[14px]" style={S}>30 derniers jours</span>
          </span>
          <ChevronRight size={18} style={S} className="flex-shrink-0" />
        </button>
      )}
      {lines.length > 0 && <div className="pt-2"><H3>Par exercice</H3></div>}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 wide:grid-cols-[repeat(2,minmax(0,1fr))]">
        {lines.map(({ key, info, fav }) => {
          const sport = sportOf(info), exo = sport ? null : exoOf(key, info?.title ?? 'Exercice');
          const metric = info && usedMetrics(info)[0];
          const best = info && !sport ? lastBest(info, byId) : null;
          const lastValue = metric && info.points[info.points.length - 1].values[metric.id];
          return (
            <button key={key} type="button" onClick={() => { vibrateLight(); useSportUI.getState().openExo(key); }} className="flex min-h-[68px] w-full items-center gap-3 rounded-3xl px-3.5 py-2.5 text-left" style={CARD}>
              {sport ? <SportSquare kind={info!.kind as 'run' | 'bike'} /> : <ExoImage exo={exo} />}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5"><span className="line-clamp-2 text-[15px] font-semibold leading-tight" style={P}>{exo?.name ?? info?.title}</span>
                  {fav && <Star size={14} color="#FFD60A" fill="#FFD60A" className="flex-shrink-0" aria-label="Favori" />}</span>
                <span className="mt-0.5 block text-[13px] tabular-nums" style={S}>{best ? setText(best, exo?.body) : sport && metric && lastValue != null ? metric.fmt(lastValue) : 'Pas encore fait'}</span>
              </span>
              {metric && <Spark values={info.points.slice(-8).flatMap(p => p.values[metric.id] ?? [])} />}
            </button>
          );
        })}
      </div>
      <BottomSheet open={open} onClose={() => setOpen(false)}><Balance /></BottomSheet>
    </div>
  );
}

function Balance() {
  const workouts = useSportStore(s => s.workouts);
  const exoOf = useExoOf();
  const [period, setPeriod] = useState<Period>('30');
  const today = toLocalDateStr();
  const { now, before } = useMemo(() => balance(workouts, exoOf, period, today), [workouts, exoOf, period, today]);
  // Écart seulement pour les séances et la durée ; on fête l'avance, on ne souligne pas le retard
  const gap = (d: number, text: (v: number) => string) => (!before.sessions || !d ? {} : { note: `${d > 0 ? '+' : '−'} ${text(Math.abs(d))}`, noteColor: d > 0 ? 'var(--success-ink)' : 'var(--text-secondary)' });
  return (
    <div className="px-4 pb-8">
      <div className="mb-3 flex items-center">
        <h2 className="flex-1 px-1 text-[22px] font-bold" style={P}>Répartition musculaire</h2>
      </div>
      <Segment label="Période" value={period} onChange={setPeriod} options={PERIODS} />
      <div className="mt-5"><Radar now={now.points} before={before.points} scale={scaleOf(now.points, before.points)} size={228} labels /></div>
      <div className="mt-3 flex justify-center gap-5 text-[13px]" style={S}>
        <span className="flex items-center gap-2"><span className="h-[3px] w-3.5 rounded-full" style={{ backgroundColor: 'var(--accent-color)' }} />{PERIOD_TEXT[period][0]}</span>
        {before.totals.sets > 0 && <span className="flex items-center gap-2"><span className="w-3.5 border-t-2 border-dashed" style={{ borderColor: 'var(--text-secondary)' }} />{PERIOD_TEXT[period][1]}</span>}
      </div>
      <div className="mt-5 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
        <Tile label="Séances" value={String(now.sessions)} {...gap(now.sessions - before.sessions, String)} />
        <Tile label="Durée" value={formatMinutes(now.minutes)} {...gap(now.minutes - before.minutes, formatMinutes)} />
        <Tile label="Volume" value={volumeText(now.totals)} />
        <Tile label="Séries" value={now.totals.sets.toLocaleString('fr-FR')} />
      </div>
    </div>
  );
}
