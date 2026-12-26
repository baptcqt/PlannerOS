// Passage d'un mois à l'autre : bilan du mois fini, et reprise de son budget.
import { getDaysInMonth, parseISO } from 'date-fns';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { generateId } from '@/lib/dateUtils';
import { computeMonth } from './compute';
import { effectivePlan } from './useBudgetData';
import { isSolo, type Category, type MonthPlan, type Movement, type PlanLine } from './types';

export const monthName = (m: string) => format(parseISO(`${m}-01`), 'MMMM', { locale: fr });
export const daysOf = (m: string) => getDaysInMonth(parseISO(`${m}-01`));
const r2 = (n: number) => Math.round(n * 100) / 100;

export function monthSummary(plan: MonthPlan, movements: Movement[], categories: Category[], today: string) {
  const res = computeMonth(effectivePlan(plan, categories), movements, today);
  const ms = movements.filter(m => m.date >= res.startDate && m.date.startsWith(plan.month) && m.adjustDelta == null);
  const sum = (l: Movement[]) => l.reduce((a, m) => a + m.amount, 0);
  // Avances : ni dépense ni recette (argent qui revient)
  const income = sum(ms.filter(m => m.type === 'income' && !m.reimburses && m.categoryId !== 'rembours'));
  const out = sum(ms.filter(m => m.type === 'expense' && !m.advance));
  const over = Object.entries(res.byCategory).filter(([id, c]) => !isSolo(id) && c.budget > 0 && c.variable > c.budget + 0.5)
    .map(([id, c]) => ({ category: categories.find(x => x.id === id), by: r2(c.variable - c.budget) })).sort((a, b) => b.by - a.by).slice(0, 3);
  const days = daysOf(plan.month) - Number(res.startDate.slice(8, 10)) + 1;
  return { res, budget: res.variableBudget, spent: res.variableSpent, diff: r2(res.variableBudget - res.variableSpent), income: r2(income), out: r2(out), over, days };
}

/** Nom de l'unique catégorie, avec le nouveau mois (« Budget fin décembre » → « Budget fin janvier ») */
export function soloName(prev: string | undefined, from: string | null, to: string): string {
  if (!prev || !from) return `Budget ${monthName(to)}`;
  return prev.replace(new RegExp(monthName(from), 'gi'), m => (m[0] === m[0].toUpperCase() ? monthName(to)[0].toUpperCase() + monthName(to).slice(1) : monthName(to)));
}
export const newSolo = (name: string): Category => ({ id: `solo-${generateId().slice(-10)}`, kind: 'expense', name, icon: 'Wallet', color: '#0A84FF', subcategories: [] });

/** Lignes encore en cours ce mois-là (une date de fin passée les arrête) */
export const aliveLines = (lines: PlanLine[], month: string) => lines.filter(l => !l.until || l.until >= month);

/** Même budget pour un nouveau mois. `factor` : même rythme par jour quand l'ancien ne couvrait qu'une partie du mois */
export function carryPlan(prev: MonthPlan, month: string, categories: Category[], factor = 1): { plan: MonthPlan; solo: Category | null } {
  const solo = prev.solo ? newSolo(soloName(categories.find(c => c.id === prev.solo)?.name, prev.month, month)) : null;
  const eff = effectivePlan(prev, categories);
  const lines = (l: PlanLine[]) => aliveLines(l, month).map(x => ({ ...x, id: generateId() }));
  const amount = (v: number) => (factor === 1 ? v : Math.round(v * factor));
  return {
    solo,
    plan: {
      month, startDate: `${month}-01`, startBalance: 0, cardOutstanding: {},
      incomes: lines(prev.incomes), fixed: lines(prev.fixed).map(l => (solo ? { ...l, categoryId: solo.id } : l)),
      budgets: solo ? { [solo.id]: amount(prev.budgets[prev.solo!] ?? 0) } : Object.fromEntries(Object.entries(eff.budgets).map(([k, v]) => [k, amount(v)])),
      strict: eff.strict, ...(prev.mode ? { mode: prev.mode } : {}), ...(solo ? { solo: solo.id } : {}), ...(prev.kept ? { kept: prev.kept } : {}),
      validatedAt: Date.now(),
    },
  };
}
