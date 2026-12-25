// Cagnotte (carte sous les jauges) et carte d'un budget sans catégories.
import { useState } from 'react';
import { ChevronRight, PiggyBank, Waves } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { selectPlan, useBudgetStore } from '@/budget/useBudgetStore';
import { useBudgetUI } from '@/budget/useBudgetUI';
import type { useBudgetData } from '@/budget/useBudgetData';
import type { MonthResult } from '@/budget/compute';
import { euroShort } from '@/budget/format';
import { useHaptics } from '@/hooks/useHaptics';
import { BottomSheet } from '@/components/sport/BottomSheet';
import { CatIcon, SheetTitle } from './parts';

export function PotRow({ res, month, today }: { res: MonthResult; month: string; today: string }) {
  const accent = useAppStore(s => s.settings.accentColor);
  const { vibrateLight, vibrateSuccess } = useHaptics();
  const [ask, setAsk] = useState(false);
  const pot = res.pot ?? 0;
  const smooth = () => {
    const { items, savePlan } = useBudgetStore.getState();
    const plan = selectPlan(items, month);
    if (plan) savePlan({ ...plan, smoothed: [...(plan.smoothed ?? []).filter(s => s.date !== today), { date: today, spent: res.spentToday }] });
    vibrateSuccess();
    setAsk(false);
  };
  return (
    <>
      {/* Même carte que « Avances à récupérer », juste dessous */}
      <div className="flex w-full items-center gap-3 rounded-2xl p-3.5" style={{ backgroundColor: 'var(--bg-card)' }}>
        <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: '#30D158' }}><PiggyBank size={20} color="#fff" /></span>
        <span className="min-w-0 flex-1 truncate text-[16px] font-medium" style={{ color: 'var(--text-primary)' }}>Cagnotte</span>
        <span className="text-[16px] font-bold tabular-nums" style={{ color: pot > 0 ? 'var(--success-ink)' : 'var(--text-secondary)' }}>{euroShort(pot)}</span>
        {res.smoothTo !== null && (
          <button type="button" onClick={() => { vibrateLight(); setAsk(true); }} className="-my-0.5 flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-[15px] font-semibold" style={{ backgroundColor: `${accent}22`, color: 'var(--accent-ink)' }}>
            <Waves size={17} /> Lisser
          </button>
        )}
      </div>
      <BottomSheet open={ask && res.smoothTo !== null} onClose={() => setAsk(false)} size="compact" z={90} header={<SheetTitle title={`Lisser ta cagnotte de ${euroShort(pot)} ?`} />}>
        <div className="space-y-4 px-5 pb-10">
          <div className="flex items-center justify-center gap-4 rounded-2xl p-4 tabular-nums" style={{ backgroundColor: 'var(--bg-secondary)' }}>
            <span className="text-[22px] font-semibold" style={{ color: 'var(--text-secondary)' }}>{euroShort(res.dailyBudget)}</span>
            <ChevronRight size={20} style={{ color: 'var(--text-secondary)' }} />
            <span className="text-[28px] font-bold" style={{ color: 'var(--success-ink)' }}>{euroShort(res.smoothTo ?? 0)}<span className="text-[15px] font-semibold"> / jour</span></span>
          </div>
          <p className="text-[15px] leading-snug" style={{ color: 'var(--text-primary)' }}>
            {res.spentToday <= (res.smoothTo ?? 0) || res.spentToday <= res.dailyBudget ? "Dès aujourd'hui" : 'À partir de demain'} et jusqu'à la fin du mois. La cagnotte repart à 0 €. <b>C'est irréversible.</b>
          </p>
          <button type="button" onClick={smooth} className="w-full rounded-2xl py-3.5 text-[16px] font-bold" style={{ backgroundColor: accent, color: 'var(--on-accent)' }}>Lisser la cagnotte</button>
          <button type="button" onClick={() => setAsk(false)} className="w-full rounded-2xl py-3.5 text-[16px] font-semibold" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>Garder ma cagnotte</button>
        </div>
      </BottomSheet>
    </>
  );
}

/** Budget sans catégories : une seule carte à la place du tableau des catégories */
export function SoloCard({ data, month }: { data: ReturnType<typeof useBudgetData>; month: string }) {
  const { res, plan, categories } = data;
  const ui = useBudgetUI(s => s.set);
  const c = categories.find(x => x.id === plan?.solo);
  if (!res || !c) return null;
  const over = res.variableSpent > res.variableBudget;
  return (
    <button type="button" onClick={() => ui({ txList: { title: c.name, month, type: 'expense' } })} className="block w-full rounded-2xl p-4 text-left" style={{ backgroundColor: 'var(--bg-card)' }}>
      <span className="flex items-center gap-3">
        <CatIcon category={c} size={40} />
        <span className="min-w-0 flex-1 truncate text-[17px] font-semibold" style={{ color: 'var(--text-primary)' }}>{c.name}</span>
        <ChevronRight size={18} style={{ color: 'var(--text-secondary)' }} />
      </span>
      <span className="mt-3 block h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
        <span className="block h-full rounded-full" style={{ width: `${res.variableBudget > 0 ? Math.min(100, (res.variableSpent / res.variableBudget) * 100) : 0}%`, backgroundColor: over ? '#FF453A' : c.color }} />
      </span>
      <span className="mt-2 flex justify-between text-[14px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
        <span>{euroShort(res.variableSpent)} sur {euroShort(res.variableBudget)}</span>
        <span style={{ color: over ? 'var(--danger-ink)' : undefined }}>{over ? `Dépassé de ${euroShort(res.variableSpent - res.variableBudget)}` : `Reste ${euroShort(res.variableBudget - res.variableSpent)}`}</span>
      </span>
    </button>
  );
}
