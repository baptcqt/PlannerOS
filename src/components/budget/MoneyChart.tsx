// Courbe du mois. Une seule courbe à la fois (compte bancaire ou argent réel) pour une lecture rapide.
// Passé en trait plein, futur en trait pâle sur fond grisé ; repères ronds ; 0 marqué ;
// limite du découvert (compte bancaire) et point rouge le jour où elle est franchie.
import { useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import type { DayPoint } from '@/budget/compute';
import { euro } from '@/budget/format';

const W = 340, H = 176, PAD_T = 12, PAD_B = 26, PAD_L = 46, PAD_R = 6;

/** Palier « rond » pour ~4 repères : 50, 100, 200, 250, 500, 1000… */
function niceStep(range: number) {
  const raw = range / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map(m => m * pow).find(s => s >= raw) ?? 10 * pow;
}
const num = (v: number) => {
  const t = Math.round(Math.abs(v)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return v < 0 ? `−${t}` : t;
};

export type ChartEvent = { date: string; label: string };

export function MoneyChart({ series, accent, overdraft, alertDate, events = [] }: {
  series: DayPoint[]; accent: string; overdraft?: number; alertDate?: string | null; events?: ChartEvent[];
}) {
  const hasBank = series.some(p => Math.abs(p.bank - p.money) > 1);
  const [mode, setMode] = useState<'bank' | 'money'>(alertDate && hasBank ? 'bank' : 'money');
  useEffect(() => { if (alertDate && hasBank) setMode('bank'); }, [alertDate, hasBank]);
  if (series.length < 2) return null;
  const key = hasBank ? mode : 'money';
  const vals = series.map(p => p[key]);
  const limit = key === 'bank' || !hasBank ? (overdraft ? -overdraft : null) : null;

  let min = Math.min(...vals, 0), max = Math.max(...vals, 0);
  if (limit != null) min = Math.min(min, limit);
  const step = niceStep(Math.max(max - min, 1));
  min = Math.floor(min / step) * step;
  max = Math.ceil(max / step) * step;
  if (max === min) max = min + step;
  const ticks: number[] = [];
  for (let v = min; v <= max + 1e-6; v += step) ticks.push(Math.round(v));

  const x = (i: number) => PAD_L + (i / (series.length - 1)) * (W - PAD_L - PAD_R);
  const y = (v: number) => PAD_T + (1 - (v - min) / (max - min)) * (H - PAD_T - PAD_B);
  const idx = (date: string) => series.findIndex(p => p.date === date);
  const lastReal = series.map(p => p.projected).lastIndexOf(false);
  const line = (from: number, to: number) => series.slice(from, to + 1).map((p, k) => `${k ? 'L' : 'M'}${x(from + k).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
  const end = series[series.length - 1];
  const alertIdx = key === 'bank' && alertDate ? idx(alertDate) : -1;

  // Dates de l'axe : aujourd'hui, événements du mois, dernier jour (sans chevauchement)
  const marks: { i: number; text: string }[] = [];
  const addMark = (i: number, text: string) => {
    if (i < 0 || marks.some(m => Math.abs(x(m.i) - x(i)) < 34)) return;
    marks.push({ i, text });
  };
  addMark(Math.max(lastReal, 0), lastReal >= 0 ? "auj." : format(parseISO(series[0].date), 'd MMM', { locale: fr }));
  for (const e of events) addMark(idx(e.date), `${Number(e.date.slice(8))} ${e.label}`);
  addMark(series.length - 1, format(parseISO(end.date), 'd MMM', { locale: fr }));

  const color = key === 'bank' ? 'var(--text-primary)' : accent;

  return (
    <div className="rounded-2xl px-3 pb-2 pt-3" style={{ backgroundColor: 'var(--bg-card)' }}>
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        {hasBank ? (
          <div className="flex rounded-lg p-0.5" style={{ backgroundColor: 'var(--bg-secondary)' }}>
            {(['bank', 'money'] as const).map(m => (
              <button key={m} type="button" onClick={() => setMode(m)} className="rounded-md px-2.5 py-1 text-[12px] font-semibold"
                style={{ backgroundColor: mode === m ? 'var(--bg-card)' : 'transparent', color: mode === m ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                {m === 'bank' ? 'Compte bancaire' : 'Argent réel'}
              </button>
            ))}
          </div>
        ) : <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Mon argent, jour par jour</span>}
        <span className="whitespace-nowrap text-xs" style={{ color: 'var(--text-secondary)' }}>
          Le {Number(end.date.slice(8))} : <b className="tabular-nums" style={{ color: end[key] < 0 ? '#FF453A' : '#30D158' }}>{euro(end[key])}</b>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img"
        aria-label={key === 'bank' ? 'Courbe du compte bancaire sur le mois' : 'Courbe de ton argent réel sur le mois'}>
        {/* Futur : fond légèrement grisé */}
        {lastReal < series.length - 1 && (
          <rect x={x(Math.max(lastReal, 0))} y={PAD_T} width={W - PAD_R - x(Math.max(lastReal, 0))} height={H - PAD_T - PAD_B}
            fill="var(--text-secondary)" opacity={0.06} />
        )}
        {ticks.map(t => (
          <g key={t}>
            <line x1={PAD_L} x2={W - PAD_R} y1={y(t)} y2={y(t)} stroke="var(--text-secondary)" strokeOpacity={t === 0 ? 0.55 : 0.14} strokeWidth={t === 0 ? 1.2 : 1} />
            <text x={PAD_L - 6} y={y(t) + 3.5} fontSize={10} fill="var(--text-secondary)" textAnchor="end">{num(t)}</text>
          </g>
        ))}
        {limit != null && (
          <g>
            <line x1={PAD_L} x2={W - PAD_R} y1={y(limit)} y2={y(limit)} stroke="#FF453A" strokeOpacity={0.75} strokeDasharray="4 3" />
            <text x={PAD_L + 4} y={y(limit) - 4} fontSize={9.5} fill="#FF453A">limite du découvert</text>
          </g>
        )}
        {/* Passé : trait plein ; futur : même trait, plus pâle */}
        {lastReal >= 1 && <path d={line(0, lastReal)} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />}
        {lastReal < series.length - 1 && (
          <path d={line(Math.max(lastReal, 0), series.length - 1)} fill="none" stroke={color} strokeOpacity={0.45} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" />
        )}
        {lastReal >= 0 && <circle cx={x(lastReal)} cy={y(series[lastReal][key])} r={4.5} fill={color} stroke="var(--bg-card)" strokeWidth={2} />}
        {/* Jour où la limite est franchie */}
        {alertIdx >= 0 && (
          <g>
            <circle cx={x(alertIdx)} cy={y(series[alertIdx].bank)} r={5} fill="#FF453A" stroke="var(--bg-card)" strokeWidth={2} />
            <text x={x(alertIdx) + (x(alertIdx) > W - 70 ? -8 : 8)} y={y(series[alertIdx].bank) + 15} fontSize={10} fontWeight={700} fill="#FF453A"
              textAnchor={x(alertIdx) > W - 70 ? 'end' : 'start'}>{euro(series[alertIdx].bank)}</text>
          </g>
        )}
        {marks.map(m => (
          <g key={m.i}>
            <line x1={x(m.i)} x2={x(m.i)} y1={H - PAD_B} y2={H - PAD_B + 4} stroke="var(--text-secondary)" strokeOpacity={0.5} />
            <text x={x(m.i)} y={H - 7} fontSize={9.5} fill="var(--text-secondary)"
              textAnchor={m.i === 0 ? 'start' : m.i === series.length - 1 ? 'end' : 'middle'}>{m.text}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
