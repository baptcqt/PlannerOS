// Lignes de compte : ce qui s'est passé jusqu'à maintenant, puis ce qui est à venir.
// Chaque ligne se déplie pour le détail (pensé TDAH : l'essentiel d'abord, le reste au toucher).
import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import type { MonthResult } from '@/budget/compute';
import type { Card, Category, MonthPlan, Movement } from '@/budget/types';
import { dateInMonth } from '@/budget/compute';
import { euro } from '@/budget/format';

const d = (s: string) => format(parseISO(s), 'd MMM', { locale: fr });
const dd = d;

export function AccountLines({ res, plan, movements, categories, cards }: {
  res: MonthResult; plan: MonthPlan; movements: Movement[]; categories: Category[]; cards: Card[];
}) {
  const name = (id: string | null | undefined) => categories.find(c => c.id === id)?.name ?? 'Autre';
  const soFar = movements.filter(m => m.date >= res.startDate && m.type !== 'transfer');
  const incomeByCat = new Map<string, number>();
  for (const m of soFar) if (m.type === 'income') incomeByCat.set(name(m.categoryId), (incomeByCat.get(name(m.categoryId)) ?? 0) + m.amount);
  const pendingFixed = res.fixed.filter(x => x.status === 'late' || x.status === 'upcoming');
  const pendingIncome = res.incomes.filter(x => x.status === 'late' || x.status === 'upcoming');
  const finished = res.todayIndex > res.daysInMonth;
  const k = res.expenseSoFarByKind;
  const outstanding = Object.entries(plan.cardOutstanding).filter(([, v]) => v > 0);

  return (
    <div className="overflow-hidden rounded-2xl" style={{ backgroundColor: 'var(--bg-card)' }}>
      <Line label={res.startDate.endsWith('-01') ? 'Début du mois' : `Au départ (${d(res.startDate)})`} value={res.startMoney}>
        <Detail label="Solde du compte" value={plan.startBalance} />
        {outstanding.map(([id, v]) => (
          <Detail key={id} label={`Encours ${cards.find(c => c.id === id)?.name ?? 'carte'}, déjà déduit`} value={-v} />
        ))}
      </Line>
      <Line label="Recettes jusqu'à maintenant" value={res.incomeSoFar} color="#30D158">
        {[...incomeByCat.entries()].map(([n, v]) => <Detail key={n} label={n} value={v} />)}
        {incomeByCat.size === 0 && <Empty />}
      </Line>
      <Line label="Dépenses jusqu'à maintenant" value={-res.expenseSoFar}>
        <Detail label="Variables (budget du jour)" value={-k.variable} />
        <Detail label="Fixes" value={-k.fixed} />
        {k.offBudget > 0 && <Detail label="Hors budget du jour" value={-k.offBudget} />}
        {k.advances > 0 && <Detail label="Avances à récupérer" value={-k.advances} />}
      </Line>
      <Total label={finished ? 'Mon argent réel en fin de mois' : 'Mon argent réel maintenant'} value={res.moneyNow}
        note={res.bankNow !== res.moneyNow ? `Sur le compte bancaire : ${euro(res.bankNow)} (achats carte pas encore débités)` : undefined} />

      {!finished && (
        <>
          <Line label="Dépenses à venir" value={-(res.fixedUpcoming + res.variableLeft)}>
            {pendingFixed.map(x => (
              <Detail key={x.line.id} label={`${x.line.title || name(x.line.categoryId)} · ${d(x.date)}`} value={-x.line.amount} late={x.status === 'late'} />
            ))}
            <Detail label={`Budget du jour restant (${euro(res.dailyBudget)}/jour)`} value={-res.variableLeft} />
            {res.cardDebits.filter(d => d.date >= (res.todayIndex >= 1 ? dateInMonth(plan.month, res.todayIndex) : res.startDate)).map(d => (
              <p key={d.cardId} className="pt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Débit {cards.find(c => c.id === d.cardId)?.name ?? 'carte'} le {dd(d.date)} : {euro(-d.amount)} sur le compte bancaire (déjà compté dans ton argent réel)
              </p>
            ))}
          </Line>
          <Line label="Recettes à venir" value={res.incomeUpcoming} color="#30D158">
            {pendingIncome.map(x => (
              <Detail key={x.line.id} label={`${x.line.title || name(x.line.categoryId)} · ${d(x.date)}`} value={x.line.amount} late={x.status === 'late'} />
            ))}
            {pendingIncome.length === 0 && <Empty />}
          </Line>
          <Total label="Fin du mois prévue" value={res.projectedEnd} />
        </>
      )}

      <Line label="Surplus du mois" value={res.savingsNow} color={res.savingsNow < 0 ? '#FF453A' : res.savingsNow < res.savingsPlanned - 0.5 ? '#FF9F0A' : '#30D158'}>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Recettes − fixes − budget du mois. {res.startMoney < 0
            ? `Tu pars de ${euro(res.startMoney)} : ce surplus réduit d'abord ton découvert réel.`
            : 'C\'est ce que tu peux mettre de côté.'}
        </p>
        <Detail label="Prévu" value={res.savingsPlanned} />
        {res.savingsNow < res.savingsPlanned - 0.5 && <Detail label="Entamé par les dépassements" value={res.savingsNow - res.savingsPlanned} />}
        {res.bonus > 0 && <p className="pt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>Le bonus restant en fin de mois s'y ajoute.</p>}
      </Line>
    </div>
  );
}

function Line({ label, value, color, children }: { label: string; value: number; color?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderTop: '1px solid var(--border-subtle)' }} className="first:border-t-0">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-4 py-3 text-left" aria-expanded={open}>
        <span className="min-w-0 flex-1 text-[15px] leading-tight" style={{ color: 'var(--text-primary)' }}>{label}</span>
        <span className="whitespace-nowrap text-[15px] font-semibold tabular-nums" style={{ color: color ?? (value < 0 ? 'var(--text-primary)' : 'var(--text-primary)') }}>{euro(value)}</span>
        <ChevronDown size={16} style={{ color: 'var(--text-secondary)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />
      </button>
      {open && <div className="space-y-1 px-4 pb-3 pl-6">{children}</div>}
    </div>
  );
}

function Total({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="px-4 py-3" style={{ borderTop: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-secondary)' }}>
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-[15px] font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>{label}</span>
        <span className="whitespace-nowrap pr-6 text-[17px] font-bold tabular-nums" style={{ color: value < 0 ? '#FF453A' : 'var(--text-primary)' }}>{euro(value)}</span>
      </div>
      {note && <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{note}</p>}
    </div>
  );
}

function Detail({ label, value, late }: { label: string; value: number; late?: boolean }) {
  return (
    <div className="flex justify-between gap-3 text-[13px]" style={{ color: late ? '#FF9F0A' : 'var(--text-secondary)' }}>
      <span className="truncate">{label}{late ? ' · à confirmer' : ''}</span>
      <span className="tabular-nums">{euro(value)}</span>
    </div>
  );
}

const Empty = () => <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>Rien pour l'instant</p>;
