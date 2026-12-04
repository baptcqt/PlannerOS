// Préparer le mois : 5 écrans simples (départ, recettes, fixes, budgets, récap).
import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, Lock, LockOpen, Plus, Sparkles, X } from 'lucide-react';
import { addMonths, format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { selectCards, selectCategories, selectMovements, selectPlan, selectPreviousPlan, useBudgetStore } from '@/budget/useBudgetStore';
import { computeMonth, monthTotals } from '@/budget/compute';
import type { Category, MonthPlan, PlanLine } from '@/budget/types';
import { iconFor } from '@/budget/icons';
import { euro, parseAmount } from '@/budget/format';
import { generateId, toLocalDateStr } from '@/lib/dateUtils';
import { useHaptics } from '@/hooks/useHaptics';
import { BottomSheet } from '@/components/sport/BottomSheet';

type Line = PlanLine & { on: boolean; amountText: string };
interface Draft { start: string; neg: boolean; gapNote: string; overdraft: string; next: Record<string, string>; pending: Record<string, string>; incomes: Line[]; fixed: Line[]; budgets: Record<string, string>; strict: string[] }

const STEPS = ['Argent de départ', 'Recettes du mois', 'Dépenses fixes', 'Budget par catégorie', 'Récap'];
const txt = (n?: number) => (n ? String(Math.round(n * 100) / 100).replace('.', ',') : '');
const num = (s: string) => parseAmount(s) ?? 0;
const e0 = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} €`;
const toLine = (l: PlanLine, on = true): Line => ({ ...l, on, amountText: txt(l.amount) });

export function PlanWizard({ month, open, onClose }: { month: string; open: boolean; onClose: () => void }) {
  const accent = useAppStore(s => s.settings.accentColor);
  const { items, savePlan } = useBudgetStore(useShallow(s => ({ items: s.items, savePlan: s.savePlan })));
  const { vibrateLight, vibrateSuccess } = useHaptics();
  const categories = useMemo(() => selectCategories(items), [items]);
  const cards = useMemo(() => selectCards(items).filter(c => c.deferred), [items]);
  const movements = useMemo(() => selectMovements(items), [items]);
  const prevMonth = format(addMonths(parseISO(`${month}-01`), -1), 'yyyy-MM');
  const last = useMemo(() => monthTotals(movements, prevMonth), [movements, prevMonth]);
  const avg3 = useMemo(() => {
    const out: Record<string, number> = {};
    for (let i = 1; i <= 3; i++) {
      const t = monthTotals(movements, format(addMonths(parseISO(`${month}-01`), -i), 'yyyy-MM')).byCat;
      for (const [k, v] of Object.entries(t)) out[k] = (out[k] ?? 0) + v / 3;
    }
    return out;
  }, [movements, month]);

  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft | null>(null);
  const openEditor = useBudgetStore(s => s.openEditor);
  // Ce que l'app prévoyait sur le compte à la fin du dernier mois préparé (pour le rapprochement)
  const startHint = useMemo(() => {
    const prev = selectPreviousPlan(items, month);
    if (!prev) return null;
    const r = computeMonth(prev, movements, toLocalDateStr());
    return r.todayIndex > r.daysInMonth ? r.moneyNow : r.projectedEnd;
  }, [items, month, movements]);

  // Ouverture : on repart du plan de ce mois, sinon du dernier plan, sinon du mois dernier
  useEffect(() => {
    if (!open) return;
    setStep(0);
    const current = selectPlan(items, month);
    const prev = selectPreviousPlan(items, month);
    const base = current ?? prev;
    const fixed: Line[] = (base?.fixed ?? []).map(l => toLine({ ...l, id: current ? l.id : generateId() }));
    for (const m of last.fixedMs) {
      if (fixed.some(f => f.categoryId === m.categoryId && (f.title?.toLowerCase() === m.title?.toLowerCase() || Math.abs(f.amount - m.amount) < 1))) continue;
      fixed.push(toLine({ id: generateId(), categoryId: m.categoryId!, title: m.title, amount: m.amount, day: Number(m.date.slice(8, 10)) }, !base));
    }
    const incomes: Line[] = base
      ? base.incomes.map(l => toLine({ ...l, id: current ? l.id : generateId() }))
      : categories.filter(c => c.kind === 'income' && last.byCat[c.id]).map(c => toLine({ id: generateId(), categoryId: c.id, amount: Math.round(last.byCat[c.id]) }));
    setD({
      start: txt(current ? Math.abs(current.startBalance) : undefined), neg: (current?.startBalance ?? 0) < 0, gapNote: current?.gapNote ?? '', overdraft: txt(base?.overdraft),
      next: Object.fromEntries(Object.entries(current?.cardOutstanding ?? {}).map(([k, v]) => [k, txt(current?.cardNextDebit?.[k] ?? v)])),
      pending: Object.fromEntries(Object.entries(current?.cardOutstanding ?? {}).map(([k, v]) => [k, txt(Math.round((v - (current?.cardNextDebit?.[k] ?? v)) * 100) / 100)])),
      incomes, fixed,
      budgets: Object.fromEntries(Object.entries(base?.budgets ?? {}).map(([k, v]) => [k, txt(v)])),
      strict: base?.strict ?? [],
    });
  }, [open, month]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return null;
  const set = (p: Partial<Draft>) => setD({ ...d, ...p });
  const monthNum = Number(month.slice(5, 7));
  const inThisMonth = (l: Line) => l.on && (!l.month || l.month === monthNum);
  const incomeTotal = d.incomes.filter(inThisMonth).reduce((a, l) => a + num(l.amountText), 0);
  const fixedTotal = d.fixed.filter(inThisMonth).reduce((a, l) => a + num(l.amountText), 0);
  const variableTotal = Object.values(d.budgets).reduce((a, v) => a + num(v), 0);
  const savings = incomeTotal - fixedTotal - variableTotal;
  const outstandingOf = (id: string) => num(d.next[id] ?? '') + num(d.pending[id] ?? '');
  const outstandingTotal = cards.reduce((a, c) => a + outstandingOf(c.id), 0);
  const startOk = d.start.trim() !== '' && Number.isFinite(Number(d.start.replace(/\s/g, '').replace(',', '.')));
  const startValue = startOk ? (d.neg ? -1 : 1) * Number(d.start.replace(/\s/g, '').replace(',', '.')) : 0;
  const missingDay = (ls: Line[]) => ls.some(l => l.on && num(l.amountText) > 0 && !l.day);
  const days = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const expenseCats = categories.filter(c => c.kind === 'expense' && !c.hidden);

  const finish = () => {
    const lines = (ls: Line[]) => ls.filter(l => l.on && num(l.amountText) > 0).map(({ on: _on, amountText, ...l }) => ({ ...l, amount: num(amountText), title: l.title?.trim() || undefined }));
    const plan: MonthPlan = {
      month, startBalance: startValue,
      startDate: selectPlan(items, month)?.startDate ?? (month === toLocalDateStr().slice(0, 7) ? toLocalDateStr() : `${month}-01`),
      gapNote: d.gapNote.trim() || undefined,
      expectedBalance: selectPlan(items, month)?.expectedBalance ?? (startHint ?? undefined),
      cardOutstanding: Object.fromEntries(cards.filter(c => outstandingOf(c.id) > 0).map(c => [c.id, Math.round(outstandingOf(c.id) * 100) / 100])),
      cardNextDebit: Object.fromEntries(cards.filter(c => num(d.next[c.id] ?? '') > 0).map(c => [c.id, num(d.next[c.id])])),
      incomes: lines(d.incomes), fixed: lines(d.fixed),
      budgets: Object.fromEntries(Object.entries(d.budgets).filter(([, v]) => num(v) > 0).map(([k, v]) => [k, num(v)])),
      strict: d.strict, overdraft: num(d.overdraft) || undefined, validatedAt: Date.now(),
    };
    vibrateSuccess();
    savePlan(plan);
    onClose();
  };

  const header = (
    <div className="px-5 pb-3">
      <div className="mb-3 flex gap-1.5">
        {STEPS.map((_, i) => <span key={i} className="h-1 flex-1 rounded-full" style={{ backgroundColor: i <= step ? accent : 'var(--bg-secondary)' }} />)}
      </div>
      <p className="text-[13px] font-semibold first-letter:uppercase" style={{ color: accent }}>{format(parseISO(`${month}-01`), 'MMMM yyyy', { locale: fr })} · {step + 1}/{STEPS.length}</p>
      <h2 className="text-[22px] font-bold" style={{ color: 'var(--text-primary)' }}>{STEPS[step]}</h2>
    </div>
  );

  const canNext = step === 0 ? startOk : step === 1 ? !missingDay(d.incomes) : step === 2 ? !missingDay(d.fixed) : true;
  const gap = startOk && startHint != null ? startValue - outstandingTotal - startHint : null;
  return (
    <BottomSheet open={open} onClose={onClose} header={header} fixed scroll={false} z={58}>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scroll-touch px-5 pb-4">
        {step === 0 && (
          <div className="space-y-4">
            <Field label="Solde de ton compte aujourd'hui" hint="Celui affiché par ta banque. Ce qui a déjà été débité y est compris : pas besoin de le saisir.">
              <Amount value={d.start} onChange={v => set({ start: v })} neg={d.neg} onToggleSign={() => set({ neg: !d.neg })} />
            </Field>
            {cards.map(c => (
              <div key={c.id} className="space-y-3 rounded-2xl p-3" style={{ border: '1px solid var(--border-subtle)' }}>
                <p className="px-1 text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{c.name} · débit différé</p>
                <Field label={`Prochain débit (le ${c.debitDay === 'last' ? 'dernier jour du mois' : c.debitDay})`} hint="Le montant que ta banque annonce pour ce jour-là.">
                  <Amount value={d.next[c.id] ?? ''} onChange={v => set({ next: { ...d.next, [c.id]: v } })} />
                </Field>
                <Field label="Opérations en cours" hint="Les achats déjà faits mais débités au débit suivant. Sans ceux d'aujourd'hui : saisis-les dans l'app.">
                  <Amount value={d.pending[c.id] ?? ''} onChange={v => set({ pending: { ...d.pending, [c.id]: v } })} />
                </Field>
              </div>
            ))}
            {startOk && (
              <div className="rounded-2xl p-4" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Ton argent réel de départ</p>
                <p className="text-[26px] font-bold tabular-nums" style={{ color: startValue - outstandingTotal < 0 ? '#FF453A' : 'var(--text-primary)' }}>{euro(startValue - outstandingTotal)}</p>
              </div>
            )}
            {gap != null && Math.abs(gap) >= 1 && (
              <div className="space-y-2 rounded-2xl p-4" style={{ border: '1.5px dashed #FF9F0A' }}>
                <p className="text-[14px]" style={{ color: 'var(--text-primary)' }}>
                  L'app prévoyait <b>{euro(startHint!)}</b>, ta banque dit <b>{euro(startValue - outstandingTotal)}</b> : écart de <b style={{ color: '#FF9F0A' }}>{euro(gap, true)}</b>.
                </p>
                <input value={d.gapNote} onChange={e => set({ gapNote: e.target.value })} placeholder="D'où vient l'écart ? (facultatif)"
                  className="w-full rounded-xl px-3 py-2.5 text-[14px] outline-none" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }} />
                <button type="button" onClick={() => openEditor({ type: 'expense', prefill: { type: 'expense', date: format(parseISO(`${month}-01`).getTime() - 864e5, 'yyyy-MM-dd') } })}
                  className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: accent }}>
                  <Plus size={15} /> Ajouter une dépense oubliée du mois dernier
                </button>
              </div>
            )}
            <Field label="Découvert autorisé (facultatif)">
              <Amount value={d.overdraft} onChange={v => set({ overdraft: v })} />
            </Field>
          </div>
        )}
        {step === 1 && (
          <Lines lines={d.incomes} onChange={incomes => set({ incomes })} categories={categories.filter(c => c.kind === 'income')}
            last={last.byCat} accent={accent} addLabel="Ajouter une recette" dayLabel="Arrive" />
        )}
        {step === 2 && (
          <Lines lines={d.fixed} onChange={fixed => set({ fixed })} categories={categories.filter(c => c.kind === 'expense')}
            accent={accent} addLabel="Ajouter une dépense fixe" dayLabel="Prélevée" checkable annual />
        )}
        {step === 3 && (
          <div className="space-y-3">
            <div className="sticky top-0 z-10 -mx-5 px-5 pb-2 pt-1" style={{ backgroundColor: 'var(--bg-card)' }}>
              <div className="flex items-baseline justify-between rounded-2xl px-4 py-3" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>Reste pour l'épargne</span>
                <span className="text-[19px] font-bold tabular-nums" style={{ color: savings < 0 ? '#FF453A' : '#30D158' }}>{euro(savings)}</span>
              </div>
              <button type="button" onClick={() => { vibrateLight(); set({ budgets: Object.fromEntries(expenseCats.map(c => [c.id, d.budgets[c.id] || txt(Math.round((avg3[c.id] ?? 0) / 10) * 10)])) }); }}
                className="mt-2 flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: accent }}>
                <Sparkles size={14} /> Remplir les cases vides avec la moyenne sur 3 mois
              </button>
            </div>
            {expenseCats.map(c => {
              const Icon = iconFor(c.icon);
              const strict = d.strict.includes(c.id);
              return (
                <div key={c.id} className="flex items-center gap-3">
                  <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${c.color}26` }}><Icon size={19} color={c.color} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium" style={{ color: 'var(--text-primary)' }}>{c.name}</p>
                    <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Dernier {e0(last.byCat[c.id] ?? 0)} · moy. 3 mois {e0(avg3[c.id] ?? 0)}
                    </p>
                  </div>
                  <button type="button" onClick={() => set({ strict: strict ? d.strict.filter(x => x !== c.id) : [...d.strict, c.id] })}
                    aria-label={strict ? 'Plafond strict' : 'Pas de plafond strict'} className="p-1.5" style={{ color: strict ? '#FF9F0A' : 'var(--text-secondary)', opacity: strict ? 1 : 0.5 }}>
                    {strict ? <Lock size={17} /> : <LockOpen size={17} />}
                  </button>
                  <input value={d.budgets[c.id] ?? ''} onChange={e => set({ budgets: { ...d.budgets, [c.id]: e.target.value.replace(/[^\d,.]/g, '') } })}
                    inputMode="decimal" placeholder="0" aria-label={`Budget ${c.name}`}
                    className="w-20 rounded-xl px-2.5 py-2 text-right text-[15px] font-semibold tabular-nums outline-none" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }} />
                </div>
              );
            })}
            <p className="pt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>Le cadenas met un plafond strict : alerte dès 80 % du budget.</p>
          </div>
        )}
        {step === 4 && (
          <div className="space-y-4">
            <div className="rounded-2xl p-4 text-center" style={{ backgroundColor: `${accent}1F` }}>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Ton budget par jour</p>
              <p className="text-[40px] font-bold tabular-nums" style={{ color: accent }}>{euro(variableTotal / days)}</p>
            </div>
            <div className="overflow-hidden rounded-2xl" style={{ backgroundColor: 'var(--bg-secondary)' }}>
              <Recap label="Argent de départ" value={startValue - outstandingTotal} />
              <Recap label="+ Recettes prévues" value={incomeTotal} color="#30D158" />
              <Recap label="− Dépenses fixes" value={-fixedTotal} />
              <Recap label="− Budget variable" value={-variableTotal} />
              <Recap label="= Épargne prévue" value={savings} bold color={savings < 0 ? '#FF453A' : '#30D158'} />
            </div>
            {savings < 0 && <p className="text-sm" style={{ color: '#FF453A' }}>Tes dépenses prévues dépassent tes recettes de {euro(-savings)}. Baisse un budget ou valide quand même.</p>}
          </div>
        )}
      </div>
      <div className="flex flex-shrink-0 gap-2 px-5 pb-safe pt-2" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 16px)' }}>
        {step > 0 && (
          <button type="button" onClick={() => setStep(step - 1)} className="flex items-center justify-center rounded-2xl px-4" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }} aria-label="Retour">
            <ChevronLeft size={22} />
          </button>
        )}
        <button type="button" disabled={!canNext} onClick={() => { vibrateLight(); if (step < STEPS.length - 1) setStep(step + 1); else finish(); }}
          className="flex flex-1 items-center justify-center gap-2 rounded-2xl py-3.5 text-[16px] font-bold text-white disabled:opacity-40" style={{ backgroundColor: accent }}>
          {step < STEPS.length - 1 ? 'Suivant' : <><Check size={20} strokeWidth={3} /> Valider le plan</>}
        </button>
      </div>
    </BottomSheet>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 px-1 text-[15px] font-medium" style={{ color: 'var(--text-primary)' }}>{label}</p>
      {children}
      {hint && <p className="mt-1 px-1 text-xs" style={{ color: 'var(--text-secondary)' }}>{hint}</p>}
    </div>
  );
}

function Amount({ value, onChange, neg, onToggleSign }: { value: string; onChange: (v: string) => void; neg?: boolean; onToggleSign?: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-xl px-4" style={{ backgroundColor: 'var(--bg-secondary)' }}>
      {onToggleSign && (
        <button type="button" onClick={onToggleSign} aria-label={neg ? 'Solde négatif' : 'Solde positif'}
          className="-ml-1 flex h-8 min-w-[44px] items-center justify-center rounded-lg px-2 text-[15px] font-bold"
          style={{ backgroundColor: neg ? '#FF453A26' : 'var(--bg-card)', color: neg ? '#FF453A' : 'var(--text-secondary)' }}>
          {neg ? '−' : '+'}/−
        </button>
      )}
      <input value={value} inputMode="decimal" placeholder="0"
        onChange={e => onChange(e.target.value.replace(/[^\d,.]/g, ''))}
        className="min-w-0 flex-1 bg-transparent py-3 text-[18px] font-semibold tabular-nums outline-none" style={{ color: neg ? '#FF453A' : 'var(--text-primary)' }} />
      <span className="text-[18px] font-semibold" style={{ color: 'var(--text-secondary)' }}>€</span>
    </div>
  );
}

function Recap({ label, value, color, bold }: { label: string; value: number; color?: string; bold?: boolean }) {
  return (
    <div className="flex items-baseline justify-between px-4 py-3" style={{ borderTop: '1px solid var(--border-subtle)' }}>
      <span className={`text-[15px] ${bold ? 'font-bold' : ''}`} style={{ color: 'var(--text-primary)' }}>{label}</span>
      <span className={`text-[16px] tabular-nums ${bold ? 'font-bold' : 'font-semibold'}`} style={{ color: color ?? 'var(--text-primary)' }}>{euro(value)}</span>
    </div>
  );
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

function Lines({ lines, onChange, categories, last, accent, addLabel, dayLabel, checkable, annual }: {
  lines: Line[]; onChange: (l: Line[]) => void; categories: Category[]; last?: Record<string, number>; accent: string; addLabel: string; dayLabel: string; checkable?: boolean; annual?: boolean;
}) {
  const [openPicker, setOpenPicker] = useState<{ id: string; what: 'cat' | 'day' } | null>(null);
  const upd = (id: string, p: Partial<Line>) => onChange(lines.map(l => (l.id === id ? { ...l, ...p } : l)));
  return (
    <div className="space-y-3">
      {lines.length === 0 && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Rien pour l'instant.</p>}
      {lines.map(l => {
        const c = categories.find(k => k.id === l.categoryId) ?? categories[0];
        const Icon = iconFor(c?.icon);
        return (
          <div key={l.id} className="rounded-2xl p-3" style={{ backgroundColor: 'var(--bg-secondary)', opacity: checkable && !l.on ? 0.5 : 1 }}>
            <div className="flex items-center gap-2.5">
              {checkable && (
                <button type="button" onClick={() => upd(l.id, { on: !l.on })} aria-label={l.on ? 'Retirer' : 'Garder'}
                  className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full"
                  style={{ backgroundColor: l.on ? accent : 'transparent', border: l.on ? 'none' : '2px solid var(--text-secondary)' }}>
                  {l.on && <Check size={14} color="#FFFFFF" strokeWidth={3} />}
                </button>
              )}
              <button type="button" onClick={() => setOpenPicker(openPicker?.id === l.id && openPicker.what === 'cat' ? null : { id: l.id, what: 'cat' })}
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${c?.color}26` }} aria-label={`Catégorie : ${c?.name}`}>
                <Icon size={18} color={c?.color} />
              </button>
              <input value={l.title ?? ''} onChange={e => upd(l.id, { title: e.target.value })} placeholder={c?.name}
                className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" style={{ color: 'var(--text-primary)' }} />
              <input value={l.amountText} onChange={e => upd(l.id, { amountText: e.target.value.replace(/[^\d,.]/g, '') })} inputMode="decimal" placeholder="0" aria-label="Montant"
                className="w-20 rounded-lg px-2 py-1.5 text-right text-[15px] font-semibold tabular-nums outline-none" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }} />
              <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>€</span>
              <button type="button" onClick={() => onChange(lines.filter(x => x.id !== l.id))} aria-label="Supprimer" className="p-1" style={{ color: 'var(--text-secondary)' }}><X size={16} /></button>
            </div>
            <div className="mt-2 flex items-center justify-between pl-[46px]">
              <button type="button" onClick={() => setOpenPicker(openPicker?.id === l.id && openPicker.what === 'day' ? null : { id: l.id, what: 'day' })}
                className="text-[13px] font-semibold" style={{ color: l.day || !l.on ? accent : '#FF453A' }}>{l.day ? `${dayLabel} le ${l.day}` : `${dayLabel} le … (choisis le jour)`}</button>
              {last && c && last[c.id] != null && <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Mois dernier {euro(last[c.id])}</span>}
              {annual && (
                <select value={l.month ?? 0} onChange={e => upd(l.id, { month: Number(e.target.value) || undefined })} aria-label="Fréquence"
                  className="rounded-lg bg-transparent px-1 py-0.5 text-right text-[12px] font-medium outline-none" style={{ color: l.month ? '#FF9F0A' : 'var(--text-secondary)' }}>
                  <option value={0}>chaque mois</option>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>chaque année en {m}</option>)}
                </select>
              )}
            </div>
            {openPicker?.id === l.id && openPicker.what === 'day' && (
              <div className="mt-2 grid grid-cols-7 gap-1">
                {Array.from({ length: 31 }, (_, i) => i + 1).map(n => (
                  <button key={n} type="button" onClick={() => { upd(l.id, { day: n }); setOpenPicker(null); }}
                    className="aspect-square rounded-full text-[13px] font-semibold tabular-nums" style={l.day === n ? { backgroundColor: accent, color: '#FFFFFF' } : { color: 'var(--text-primary)' }}>{n}</button>
                ))}
              </div>
            )}
            {openPicker?.id === l.id && openPicker.what === 'cat' && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {categories.filter(k => !k.hidden).map(k => (
                  <button key={k.id} type="button" onClick={() => { upd(l.id, { categoryId: k.id }); setOpenPicker(null); }}
                    className="rounded-full px-2.5 py-1 text-[12px] font-medium" style={k.id === l.categoryId ? { backgroundColor: k.color, color: '#FFFFFF' } : { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{k.name}</button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <button type="button" onClick={() => onChange([...lines, { id: generateId(), categoryId: categories[categories.length - 1]?.id ?? '', amount: 0, amountText: '', on: true }])}
        className="flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-[15px] font-semibold" style={{ backgroundColor: `${accent}1F`, color: accent }}>
        <Plus size={18} /> {addLabel}
      </button>
    </div>
  );
}
