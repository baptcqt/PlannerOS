// Premier passage dans un nouveau mois : bilan du mois fini, puis « Conserver » son budget ou « Modifier ».
import { useMemo } from 'react';
import { Check, Pencil } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { selectAccounts } from '@/budget/accounts';
import { useBudgetStore } from '@/budget/useBudgetStore';
import { carryPlan, daysOf, monthName, monthSummary } from '@/budget/monthEnd';
import { euroShort } from '@/budget/format';
import type { useBudgetData } from '@/budget/useBudgetData';
import type { MonthPlan } from '@/budget/types';
import { useHaptics } from '@/hooks/useHaptics';
import { BottomSheet } from '@/components/sport/BottomSheet';
import { CatIcon, SheetTitle } from './parts';

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const muted = { color: 'var(--text-secondary)' };
const ink = { color: 'var(--text-primary)' };

export function MonthEndSheet({ open, prev, month, data, onClose, onEdit }: { open: boolean; prev: MonthPlan | null; month: string; data: ReturnType<typeof useBudgetData>; onClose: () => void; onEdit: () => void }) {
  const accent = useAppStore(s => s.settings.accentColor);
  const { vibrateSuccess } = useHaptics();
  const { all, categories, today } = data;
  const s = useMemo(() => (prev ? monthSummary(prev, all, categories, today) : null), [prev, all, categories, today]);
  if (!prev || !s) return null;
  const n = daysOf(month), partial = s.days < daysOf(prev.month) && s.budget > 0;
  const rate = s.budget / s.days;

  const keep = (factor = 1) => {
    const store = useBudgetStore.getState();
    // Données d'avant la v2 : on fige d'abord les comptes déduits de l'ancien plan (leur solde vient de lui)
    if (!store.items['cfg:accounts'] || store.items['cfg:accounts'].deleted) store.saveAccounts(selectAccounts(store.items));
    const { plan, solo } = carryPlan(prev, month, categories, factor);
    if (solo) store.saveCategories([...categories, solo]);
    store.savePlan(plan);
    vibrateSuccess();
    onClose();
  };
  const row = (label: string, value: string, first = false) => (
    <div className="flex items-baseline justify-between px-4 py-3" style={{ borderTop: first ? 'none' : '1px solid var(--border-subtle)' }}>
      <span className="text-[15px]" style={ink}>{label}</span><span className="text-[16px] font-semibold tabular-nums" style={ink}>{value}</span>
    </div>
  );
  const btn = 'flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[16px] font-bold';
  const main = { backgroundColor: accent, color: 'var(--on-accent)' }, soft = { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' };

  return (
    <BottomSheet open={open} onClose={onClose} z={82} header={<SheetTitle title={`${cap(monthName(prev.month))} est terminé`} />}>
      <div className="space-y-4 px-5 pb-10">
        <div className="rounded-2xl p-4 text-center" style={{ backgroundColor: s.diff >= 0 ? '#30D1581F' : '#FF453A1F' }}>
          <p className="text-sm" style={muted}>{s.diff >= 0 ? 'Tu as économisé' : 'Tu as dépassé de'}</p>
          <p className="text-[40px] font-bold leading-tight tabular-nums" style={{ color: s.diff >= 0 ? 'var(--success-ink)' : 'var(--danger-ink)' }}>{euroShort(Math.abs(s.diff))}</p>
          <p className="text-[13px]" style={muted}>{euroShort(s.spent)} dépensés sur {euroShort(s.budget)} de budget{partial ? ` (${s.days} jours)` : ''}</p>
        </div>
        <div className="overflow-hidden rounded-2xl" style={{ backgroundColor: 'var(--bg-secondary)' }}>
          {row('Recettes reçues', euroShort(s.income), true)}
          {row('Toutes les dépenses', euroShort(s.out))}
          {row(s.income >= s.out ? 'Mis de côté sur le mois' : 'Pris sur tes comptes', euroShort(Math.abs(s.income - s.out)))}
        </div>
        {s.over.length > 0 && (
          <div>
            <p className="mb-2 px-1 text-[13px] font-semibold" style={muted}>Catégories dépassées</p>
            <div className="space-y-2">
              {s.over.map(o => (
                <div key={o.category?.id} className="flex items-center gap-3">
                  <CatIcon category={o.category} size={32} /><span className="min-w-0 flex-1 truncate text-[15px]" style={ink}>{o.category?.name}</span>
                  <span className="text-[15px] font-semibold tabular-nums" style={{ color: 'var(--danger-ink)' }}>+ {euroShort(o.by)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="px-1 text-[13px] leading-snug" style={muted}>
          {s.diff > 0 ? `Ces ${euroShort(s.diff)} restent sur tes comptes : ils ne s'ajoutent pas au budget de ${monthName(month)}.` : `Le budget de ${monthName(month)} repart de zéro : le dépassement n'est pas reporté.`}
        </p>
        <div className="space-y-2">
          <p className="px-1 text-[17px] font-bold" style={ink}>Et pour {monthName(month)} ?</p>
          {partial ? (
            <>
              <p className="px-1 pb-1 text-[14px] leading-snug" style={muted}>Ton budget ne couvrait que {s.days} jours, soit {euroShort(rate)} par jour. {cap(monthName(month))} en compte {n}.</p>
              <button type="button" onClick={() => keep(n / s.days)} className={btn} style={main}><Check size={20} strokeWidth={3} /> Même rythme : {euroShort(Math.round(rate * n))}</button>
              <button type="button" onClick={() => keep()} className={btn} style={soft}>Même montant : {euroShort(s.budget)}</button>
            </>
          ) : <button type="button" onClick={() => keep()} className={btn} style={main}><Check size={20} strokeWidth={3} /> Conserver : {euroShort(s.budget)}</button>}
          <button type="button" onClick={onEdit} className={btn} style={soft}><Pencil size={17} /> Modifier le budget</button>
        </div>
      </div>
    </BottomSheet>
  );
}
