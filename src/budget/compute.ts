// Le calcul du budget : tout est recalculé à partir des faits (plan + mouvements).
// Le solde saisi dans le plan inclut déjà tout ce qui est daté avant le jour de départ :
// ces mouvements et lignes prévues ne sont donc jamais recomptés.
import { getDaysInMonth } from 'date-fns';
import type { Card, MonthPlan, Movement, PlanLine } from './types';

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * before   : daté avant le jour de départ, déjà dans le solde
 * matched  : saisi (un mouvement correspond)
 * late     : date passée, pas saisi → à confirmer (« c'est passé ? »)
 * upcoming : à venir
 */
export type PlannedStatus = 'before' | 'matched' | 'late' | 'upcoming';
export interface PlannedState { line: PlanLine; date: string; status: PlannedStatus; movement?: Movement }

export interface DayPoint { date: string; money: number; projected: boolean; bank: number; label?: string }

export interface MonthResult {
  daysInMonth: number;
  startDate: string;
  /** Jour du mois aujourd'hui (1..n), 0 si le mois n'a pas commencé, n+1 s'il est fini */
  todayIndex: number;
  /** Budget variable du mois, et part qui court depuis le jour de départ */
  variableBudget: number;
  variableBudgetFromStart: number;
  plannedIncome: number;
  plannedFixed: number;
  savingsPlanned: number;
  savingsNow: number;
  baseDaily: number;
  dailyBudget: number;
  reduced: boolean;
  spentToday: number;
  leftToday: number;
  bonus: number;
  variableSpent: number;
  offBudgetSpent: number;
  advances: number;
  incomes: PlannedState[];
  fixed: PlannedState[];
  /** Depuis le jour de départ jusqu'à aujourd'hui (mouvements saisis) */
  incomeSoFar: number;
  expenseSoFar: number;
  expenseSoFarByKind: { variable: number; fixed: number; offBudget: number; advances: number };
  incomeUpcoming: number;
  fixedUpcoming: number;
  /** Reste du budget variable d'ici la fin du mois (aujourd'hui compris) */
  variableLeft: number;
  late: PlannedState[];
  startMoney: number;
  moneyNow: number;
  projectedEnd: number;
  byCategory: Record<string, { spent: number; budget: number; strict: boolean }>;
  series: DayPoint[];
  /** Solde du compte bancaire (les achats carte différée n'y sont qu'au jour du débit) */
  bankNow: number;
  /** Point le plus bas du compte bancaire d'ici la fin du mois */
  bankLow: { date: string; amount: number } | null;
  /** Dépassement du découvert autorisé au point le plus bas (0 si aucun) */
  overdraftGap: number;
  /** Premier jour où le compte passe sous la limite (découvert autorisé, ou 0 sans découvert) */
  overdraftFrom: string | null;
  /** Avances pas encore remboursées */
  openAdvances: Movement[];
  /** Prochains débits des cartes différées dans le mois */
  cardDebits: { cardId: string; date: string; amount: number }[];
}

export const dateInMonth = (month: string, day: number) => {
  const n = getDaysInMonth(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1));
  return `${month}-${String(Math.min(Math.max(1, day), n)).padStart(2, '0')}`;
};

/** Une ligne prévue est-elle saisie ? Même catégorie et (même libellé ou montant à ±15 %) */
function match(line: PlanLine, pool: Movement[]) {
  const t = line.title?.trim().toLowerCase();
  return pool.find(m => m.categoryId === line.categoryId &&
    ((t && m.title?.trim().toLowerCase() === t) || Math.abs(m.amount - line.amount) <= line.amount * 0.15));
}

export function computeMonth(plan: MonthPlan, movements: Movement[], today: string, cards: Card[] = []): MonthResult {
  const month = plan.month;
  const n = getDaysInMonth(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1));
  const start = plan.startDate && plan.startDate.startsWith(month) ? plan.startDate : `${month}-01`;
  const startDay = Number(start.slice(8, 10));
  const tMonth = today.slice(0, 7);
  const todayIndex = tMonth < month ? 0 : tMonth > month ? n + 1 : Number(today.slice(8, 10));
  const day = (d: string) => Number(d.slice(8, 10));

  const all = movements.filter(m => m.date.startsWith(month) && m.type !== 'transfer');
  const counted = all.filter(m => m.date >= start); // ce qui est avant est déjà dans le solde
  const isVariable = (m: Movement) => m.type === 'expense' && !m.fixed && !m.advance && !m.offBudget;

  // Lignes prévues
  const states = (lines: PlanLine[], pool: Movement[]): PlannedState[] => {
    const left = [...pool];
    return lines.map(line => {
      const date = dateInMonth(month, line.day ?? 1);
      if (date < start) return { line, date, status: 'before' };
      const m = match(line, left);
      if (m) { left.splice(left.indexOf(m), 1); return { line, date, status: 'matched', movement: m }; }
      return { line, date, status: date < today ? 'late' : 'upcoming' };
    });
  };
  const monthNum = Number(month.slice(5, 7));
  const thisMonth = (l: PlanLine) => !l.month || l.month === monthNum; // lignes annuelles : seulement leur mois
  const incomes = states(plan.incomes.filter(thisMonth), all.filter(m => m.type === 'income'));
  const fixed = states(plan.fixed.filter(thisMonth), all.filter(m => m.type === 'expense' && m.fixed));
  const live = (s: PlannedState[]) => s.filter(x => x.status !== 'before');
  const plannedIncome = live(incomes).reduce((a, x) => a + x.line.amount, 0);
  const plannedFixed = live(fixed).reduce((a, x) => a + x.line.amount, 0);

  // Budget variable : par jour sur tout le mois, compté à partir du jour de départ
  const variableBudget = Object.values(plan.budgets).reduce((a, b) => a + (b || 0), 0);
  const baseDaily = variableBudget / n;
  const daysFromStart = n - startDay + 1;
  const variableBudgetFromStart = baseDaily * daysFromStart;
  const savingsPlanned = plannedIncome - plannedFixed - variableBudgetFromStart;

  const variable = counted.filter(isVariable);
  const firstDay = Math.max(startDay, 1);
  const elapsed = todayIndex === 0 ? 0 : Math.max(Math.min(todayIndex, n + 1) - firstDay, 0); // jours passés depuis le départ
  const spentBefore = variable.filter(m => day(m.date) < firstDay + elapsed).reduce((a, m) => a + m.amount, 0);
  const inMonth = todayIndex >= 1 && todayIndex <= n && today >= start;
  const spentToday = inMonth ? variable.filter(m => m.date === today).reduce((a, m) => a + m.amount, 0) : 0;
  const variableSpent = variable.reduce((a, m) => a + m.amount, 0);
  const offBudgetSpent = counted.filter(m => m.type === 'expense' && m.offBudget && !m.advance).reduce((a, m) => a + m.amount, 0);
  const advances = counted.filter(m => m.type === 'expense' && m.advance).reduce((a, m) => a + m.amount, 0);

  const diff = baseDaily * elapsed - spentBefore;
  const remainingDays = Math.max(daysFromStart - elapsed, 1);
  let bonus = Math.max(diff, 0);
  const reduced = diff < 0;
  const dailyBudget = reduced ? Math.max(0, (variableBudgetFromStart - spentBefore) / remainingDays) : baseDaily;
  const overToday = Math.max(spentToday - dailyBudget, 0);
  bonus = bonus - overToday - offBudgetSpent;
  const leftToday = dailyBudget - spentToday;
  const overTotal = Math.max(variableSpent + offBudgetSpent - variableBudgetFromStart, 0);
  const savingsNow = savingsPlanned - Math.max(overTotal, -bonus, 0);
  bonus = Math.max(bonus, 0);

  // Argent
  const startMoney = plan.startBalance - Object.values(plan.cardOutstanding).reduce((a, b) => a + (b || 0), 0);
  const soFar = counted.filter(m => m.date <= today);
  const incomeSoFar = soFar.filter(m => m.type === 'income').reduce((a, m) => a + m.amount, 0);
  const expSoFar = soFar.filter(m => m.type === 'expense');
  const sumOf = (ms: Movement[]) => ms.reduce((a, m) => a + m.amount, 0);
  const expenseSoFarByKind = {
    variable: sumOf(expSoFar.filter(isVariable)), fixed: sumOf(expSoFar.filter(m => m.fixed && !m.advance)),
    offBudget: sumOf(expSoFar.filter(m => m.offBudget && !m.advance && !m.fixed)), advances: sumOf(expSoFar.filter(m => m.advance)),
  };
  const expenseSoFar = sumOf(expSoFar);
  const moneyNow = startMoney + incomeSoFar - expenseSoFar;
  const pending = (s: PlannedState[]) => s.filter(x => x.status === 'late' || x.status === 'upcoming');
  const incomeUpcoming = pending(incomes).reduce((a, x) => a + x.line.amount, 0);
  const fixedUpcoming = pending(fixed).reduce((a, x) => a + x.line.amount, 0);
  const futureDays = todayIndex === 0 ? daysFromStart : todayIndex > n ? 0 : Math.max(n - Math.max(todayIndex, startDay - 1), 0);
  const variableLeft = todayIndex > n ? 0 : (inMonth ? Math.max(leftToday, 0) : 0) + dailyBudget * futureDays;
  const projectedEnd = moneyNow + incomeUpcoming - fixedUpcoming - variableLeft;

  const byCategory: MonthResult['byCategory'] = {};
  for (const [id, b] of Object.entries(plan.budgets)) byCategory[id] = { spent: 0, budget: b || 0, strict: plan.strict.includes(id) };
  // Montant d'une catégorie = toutes ses dépenses du mois (fixes et « hors budget du jour » comprises),
  // sauf les avances (argent qui sera remboursé) ; même ensemble que le détail par sous-catégorie
  for (const m of counted.filter(x => x.type === 'expense' && !x.advance)) {
    if (!m.categoryId) continue;
    byCategory[m.categoryId] ??= { spent: 0, budget: 0, strict: plan.strict.includes(m.categoryId) };
    byCategory[m.categoryId].spent += m.amount;
  }

  // Courbe : réel jusqu'à aujourd'hui, projection ensuite
  const series: DayPoint[] = [];
  let money = startMoney;
  const lastReal = todayIndex === 0 ? startDay - 1 : Math.min(todayIndex, n);
  for (let d = startDay; d <= n; d++) {
    const ds = dateInMonth(month, d);
    if (d <= lastReal) {
      for (const m of counted) if (m.date === ds) money += m.type === 'income' ? m.amount : -m.amount;
      series.push({ date: ds, money: r2(money), projected: false, bank: 0 });
    } else {
      for (const x of incomes) if (x.status === 'upcoming' && x.date === ds) money += x.line.amount;
      for (const x of fixed) if (x.status === 'upcoming' && x.date === ds) money -= x.line.amount;
      if (d === lastReal + 1) {
        // les prévus en retard et le reste d'aujourd'hui tombent le premier jour projeté
        for (const x of incomes) if (x.status === 'late') money += x.line.amount;
        for (const x of fixed) if (x.status === 'late') money -= x.line.amount;
        if (inMonth) money -= Math.max(leftToday, 0);
      }
      money -= dailyBudget;
      series.push({ date: ds, money: r2(money), projected: true, bank: 0 });
    }
  }

  // Avances remboursées : liées explicitement, ou recette « Remboursements » du même montant
  const repayments = all.filter(m => m.type === 'income' && (m.reimburses || m.categoryId === 'rembours'));
  const usedRepay = new Set<string>();
  const openAdvances = all.filter(m => m.type === 'expense' && m.advance).filter(a => {
    const r = repayments.find(x => !usedRepay.has(x.id) && (x.reimburses === a.id || (!x.reimburses && Math.abs(x.amount - a.amount) < 0.01)));
    if (r) { usedRepay.add(r.id); return false; }
    return true;
  });

  // Compte bancaire : les achats faits avec une carte à débit différé n'en sortent qu'au jour du débit
  const deferred = new Map(cards.filter(c => c.deferred).map(c => [c.id, c]));
  const hitsBank = (m: Movement) => !(m.type === 'expense' && m.cardId && deferred.has(m.cardId));
  const nextDebit = plan.cardNextDebit ?? plan.cardOutstanding;
  const cardDebits = [...deferred.values()].flatMap(c => {
    const amount = nextDebit[c.id] ?? 0;
    if (!amount || !c.debitDay) return [];
    const date = dateInMonth(month, c.debitDay === 'last' ? n : c.debitDay);
    return date >= start ? [{ cardId: c.id, date, amount }] : [];
  });
  const defaultDeferred = cards[0]?.deferred ?? false; // dépenses courantes prévues payées avec la 1re carte
  let bank = plan.startBalance;
  let bankNow = bank;
  let bankLow: { date: string; amount: number } | null = null;
  for (let i = 0; i < series.length; i++) {
    const p = series[i];
    if (!p.projected) {
      for (const m of counted) if (m.date === p.date && hitsBank(m)) bank += m.type === 'income' ? m.amount : -m.amount;
    } else {
      if (series[i - 1] && !series[i - 1].projected || i === 0) {
        for (const x of [...incomes, ...fixed]) if (x.status === 'late') bank += (incomes.includes(x) ? 1 : -1) * x.line.amount;
        if (inMonth && !defaultDeferred) bank -= Math.max(leftToday, 0);
      }
      for (const x of incomes) if (x.status === 'upcoming' && x.date === p.date) { bank += x.line.amount; p.label = x.line.title || 'Recette'; }
      for (const x of fixed) if (x.status === 'upcoming' && x.date === p.date) bank -= x.line.amount;
      if (!defaultDeferred) bank -= dailyBudget;
    }
    for (const d of cardDebits) if (d.date === p.date) bank -= d.amount;
    p.bank = r2(bank);
    if (!p.projected) bankNow = p.bank;
    if (p.date >= today && (!bankLow || p.bank < bankLow.amount)) bankLow = { date: p.date, amount: p.bank };
  }
  const limit = -(plan.overdraft ?? 0);
  const overdraftFrom = series.find(p => p.date >= today && p.bank < limit)?.date ?? null;
  const overdraftGap = bankLow && plan.overdraft != null ? Math.max(0, -(bankLow.amount + plan.overdraft)) : bankLow && bankLow.amount < 0 && !plan.overdraft ? -bankLow.amount : 0;

  return {
    bankNow: r2(bankNow), bankLow, overdraftGap: r2(overdraftGap), overdraftFrom, openAdvances, cardDebits,
    daysInMonth: n, startDate: start, todayIndex, variableBudget: r2(variableBudget), variableBudgetFromStart: r2(variableBudgetFromStart),
    plannedIncome: r2(plannedIncome), plannedFixed: r2(plannedFixed), savingsPlanned: r2(savingsPlanned), savingsNow: r2(savingsNow),
    baseDaily: r2(baseDaily), dailyBudget: r2(dailyBudget), reduced, spentToday: r2(spentToday), leftToday: r2(leftToday), bonus: r2(bonus),
    variableSpent: r2(variableSpent), offBudgetSpent: r2(offBudgetSpent), advances: r2(advances), incomes, fixed,
    incomeSoFar: r2(incomeSoFar), expenseSoFar: r2(expenseSoFar),
    expenseSoFarByKind: Object.fromEntries(Object.entries(expenseSoFarByKind).map(([k, v]) => [k, r2(v)])) as MonthResult['expenseSoFarByKind'],
    incomeUpcoming: r2(incomeUpcoming), fixedUpcoming: r2(fixedUpcoming), variableLeft: r2(variableLeft),
    late: [...incomes, ...fixed].filter(x => x.status === 'late'),
    startMoney: r2(startMoney), moneyNow: r2(moneyNow), projectedEnd: r2(projectedEnd), byCategory, series,
  };
}

/** Totaux réels d'un mois passé, pour l'assistant (« le mois dernier ») */
export function monthTotals(movements: Movement[], month: string) {
  const byCat: Record<string, number> = {};
  const fixedMs: Movement[] = [];
  for (const m of movements) {
    if (!m.date.startsWith(month) || m.type === 'transfer' || m.advance || !m.categoryId) continue;
    if (m.type === 'expense' && m.fixed) fixedMs.push(m);
    else byCat[m.categoryId] = (byCat[m.categoryId] ?? 0) + m.amount;
  }
  return { byCat, fixedMs };
}
