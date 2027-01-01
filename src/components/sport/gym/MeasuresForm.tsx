// Noter ses mesures d'un jour : tout est facultatif, seules les cases touchées changent.
import { useState } from 'react';
import { Check } from 'lucide-react';
import { addDays, format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { toLocalDateStr } from '@/lib/dateUtils';
import { notify } from '@/lib/notice';
import { BottomSheet } from '../BottomSheet';
import { useSportStore } from '@/sport/useSportStore';
import { saveMeasures, useGym } from '@/sport/gym/store';
import { MEASURES, parseMeasure, type Measure } from '@/sport/gym/measures';
import { Big, H3 } from './ui';
import { P, S, SOFT } from './kit';

const field = (v: number | undefined) => (v === undefined ? '' : String(v).replace('.', ','));
const dayName = (d: string) => (d === toLocalDateStr() ? 'Aujourd’hui' : d === toLocalDateStr(addDays(new Date(), -1)) ? 'Hier' : format(parseISO(d), 'd MMMM yyyy', { locale: fr }));

export function MeasuresForm({ date, onClose }: { date: string | null; onClose: () => void }) {
  return <BottomSheet open={!!date} onClose={onClose} scroll={false}>{date && <Form key={date} start={date} onClose={onClose} />}</BottomSheet>;
}

function Form({ start, onClose }: { start: string; onClose: () => void }) {
  const [date, setDate] = useState(start);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const item = useGym(s => s.items[`mes:${date}`]);
  const garmin = useSportStore(s => s.health[date]?.weightKg);
  const saved = (item && !item.deleted ? item.data : {}) as Record<string, number>;
  const patch: Record<string, number | null> = {};
  let wrong = false;
  for (const m of MEASURES) {
    if (typed[m.id] === undefined) continue;
    const v = parseMeasure(m, typed[m.id]);
    if (v === undefined) wrong = true;
    else if (v !== (saved[m.id] ?? null)) patch[m.id] = v;
  }
  const ready = !wrong && Object.keys(patch).length > 0;
  const save = () => { if (!ready) return; const undo = saveMeasures(date, patch); onClose(); notify('Mesures enregistrées', { Icon: Check, undo }); };
  const input = (m: Measure) => {
    const bad = typed[m.id] !== undefined && parseMeasure(m, typed[m.id]) === undefined;
    return (
      <label key={m.id} className="flex min-h-[50px] min-w-0 items-center gap-1.5 rounded-2xl px-3.5" style={{ ...SOFT, boxShadow: bad ? 'inset 0 0 0 2px var(--danger-ink)' : undefined }}>
        <span className="flex-shrink-0 text-[16px]" style={P}>{m.side ?? m.label}</span>
        <input value={typed[m.id] ?? field(saved[m.id])} onChange={e => setTyped(t => ({ ...t, [m.id]: e.target.value }))} inputMode="decimal" maxLength={6} autoComplete="off"
          placeholder={m.id === 'poids' && garmin ? field(Math.round(garmin * 10) / 10) : '–'} aria-label={`${m.label} en ${m.unit}`} aria-invalid={bad}
          className="min-w-0 flex-1 bg-transparent py-3 text-right text-[17px] font-bold tabular-nums outline-none" style={P} />
        <span className="w-6 flex-shrink-0 text-[14px]" style={S}>{m.unit}</span>
      </label>
    );
  };
  const pairs = [...new Set(MEASURES.flatMap(m => m.pair ?? []))];
  return (
    <>
      <div className="flex flex-shrink-0 items-center px-4 pb-3">
        <h2 className="flex-1 px-1 text-[22px] font-bold" style={P}>Mesures</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto scroll-touch px-4 pb-4">
        <label className="relative flex min-h-[50px] items-center rounded-2xl px-3.5 text-[16px]" style={SOFT}>
          <span className="flex-1" style={P}>Date</span>
          <span className="font-semibold" style={{ color: 'var(--accent-ink)' }}>{dayName(date)}</span>
          <input type="date" value={date} max={toLocalDateStr()} aria-label="Date des mesures" onChange={e => { if (e.target.value && e.target.value <= toLocalDateStr()) setDate(e.target.value); }}
            onClick={e => { try { e.currentTarget.showPicker(); } catch { /* vieux navigateur : le champ s'ouvre seul */ } }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>
        {(['Corps', 'Buste'] as const).map(g => (
          <div key={g} className="mt-5 space-y-2"><H3>{g}</H3>{MEASURES.filter(m => m.group === g).map(input)}</div>
        ))}
        <div className="mt-5"><H3>Bras et jambes</H3></div>
        {pairs.map(p => (
          <div key={p} className="mt-2.5">
            <p className="mb-1.5 px-1 text-[14px]" style={S}>{p}</p>
            <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">{MEASURES.filter(m => m.pair === p).map(input)}</div>
          </div>
        ))}
      </div>
      <div className="flex-shrink-0 px-4 pb-safe"><div className="pb-3 pt-2"><Big disabled={!ready} onClick={save}>Enregistrer</Big></div></div>
    </>
  );
}
