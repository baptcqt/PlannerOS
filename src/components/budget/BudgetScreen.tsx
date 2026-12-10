// Onglet Budget : l'essentiel d'abord (ce qu'il reste aujourd'hui), le détail au toucher.
import { useEffect, useMemo, useRef, useState } from 'react';
import { animate, motion, useMotionValue } from 'framer-motion';
import { useAxisSwipe } from '@/budget/useAxisSwipe';
import { AlertTriangle, CalendarCheck, ChevronDown, Pencil, PiggyBank, CreditCard, RefreshCw, Settings2, ArrowLeftRight, HandCoins } from 'lucide-react';
import { addMonths, format, isToday, isYesterday, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { selectCards, selectCategories, selectMovements, selectPlan, useBudgetStore } from '@/budget/useBudgetStore';
import { computeMonth } from '@/budget/compute';
import { toLocalDateStr } from '@/lib/dateUtils';
import { PlanWizard } from './PlanWizard';
import { AccountLines } from './AccountLines';
import { LateItems } from './LateItems';
import { MoneyChart } from './MoneyChart';
import type { Movement } from '@/budget/types';
import { iconFor } from '@/budget/icons';
import { euro } from '@/budget/format';
import { useHaptics } from '@/hooks/useHaptics';
import { BudgetSettingsSheet } from './BudgetSettingsSheet';

export function BudgetScreen() {
  const { accent, syncCode } = useAppStore(useShallow(s => ({ accent: s.settings.accentColor, syncCode: s.settings.syncCode })));
  const { items, openEditor, sync, syncing, syncError, dirty } = useBudgetStore(useShallow(s => ({
    items: s.items, openEditor: s.openEditor, sync: s.sync, syncing: s.syncing, syncError: s.syncError, dirty: s.dirty,
  })));
  const { vibrateLight } = useHaptics();
  const [month, setMonth] = useState(() => format(new Date(), 'yyyy-MM'));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [showAllCats, setShowAllCats] = useState(false);

  // Synchro à l'ouverture, puis peu après chaque modification
  useEffect(() => { if (syncCode) void sync(syncCode); }, [syncCode, sync]);
  useEffect(() => {
    if (!syncCode || dirty.length === 0) return;
    const t = setTimeout(() => void sync(syncCode), 1500);
    return () => clearTimeout(t);
  }, [dirty, syncCode, sync]);

  const categories = useMemo(() => selectCategories(items), [items]);
  const cards = useMemo(() => selectCards(items), [items]);
  const all = useMemo(() => selectMovements(items), [items]);
  const list = useMemo(() => all.filter(m => m.date.startsWith(month)), [all, month]);

  // Les avances et virements internes ne comptent pas dans le budget
  const counted = list.filter(m => m.type !== 'transfer' && !m.advance);
  const spent = counted.filter(m => m.type === 'expense').reduce((a, m) => a + m.amount, 0);
  const earned = counted.filter(m => m.type === 'income').reduce((a, m) => a + m.amount, 0);
  const advances = list.filter(m => m.advance).reduce((a, m) => a + m.amount, 0);

  const plan = useMemo(() => selectPlan(items, month), [items, month]);
  const res = useMemo(() => (plan ? computeMonth(plan, all, toLocalDateStr(), cards) : null), [plan, all, cards]);
  const [wizardOpen, setWizardOpen] = useState(false);
  // L'assistant s'ouvre tout seul une fois par mois, tant que le mois n'est pas préparé
  useEffect(() => {
    const now = format(new Date(), 'yyyy-MM');
    if (month !== now || plan) return;
    const k = `planneros:budget-wizard:${now}`;
    try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch { return; }
    const t = setTimeout(() => setWizardOpen(true), 500);
    return () => clearTimeout(t);
  }, [month, plan]);

  const byCategory = useMemo(() => {
    const map = new Map<string, { total: number; subs: Map<string, number>; advance: number }>();
    for (const id of Object.keys(plan?.budgets ?? {})) map.set(id, { total: 0, subs: new Map(), advance: 0 });
    for (const m of counted) {
      if (m.type !== 'expense' || !m.categoryId) continue;
      const e = map.get(m.categoryId) ?? { total: 0, subs: new Map(), advance: 0 };
      // Avance (à me faire rembourser) : à part, hors du montant de la catégorie
      if (m.advance) { e.advance += m.amount; map.set(m.categoryId, e); continue; }
      e.total += m.amount;
      const sk = m.subcategory ?? 'Sans précision';
      e.subs.set(sk, (e.subs.get(sk) ?? 0) + m.amount);
      map.set(m.categoryId, e);
    }
    return [...map.entries()].sort((a, b) => b[1].total - a[1].total || (plan?.budgets[b[0]] ?? 0) - (plan?.budgets[a[0]] ?? 0));
  }, [counted, plan]);

  const days = useMemo(() => {
    const g = new Map<string, Movement[]>();
    for (const m of list) g.set(m.date, [...(g.get(m.date) ?? []), m]);
    return [...g.entries()];
  }, [list]);

  const isCurrent = month === format(new Date(), 'yyyy-MM');
  const monthDate = parseISO(`${month}-01`);
  const thisMonth = format(new Date(), 'yyyy-MM');
  const shift = (n: number) => { vibrateLight(); setMonth(m => format(addMonths(parseISO(`${m}-01`), n), 'yyyy-MM')); setOpenCat(null); };

  // Glisser sur le côté pour changer de mois (pas de mois futur)
  const swipeArea = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const current = useRef(isCurrent);
  current.current = isCurrent;
  useAxisSwipe(swipeArea, {
    onMove: dx => x.set(dx < 0 && current.current ? dx * 0.2 : dx),
    onEnd: async (dx, speed) => {
      const dir = dx < -60 || speed < -0.5 ? 1 : dx > 60 || speed > 0.5 ? -1 : 0;
      if (!dir || (dir === 1 && current.current)) { void animate(x, 0, { type: 'spring', stiffness: 500, damping: 40 }); return; }
      const w = swipeArea.current?.clientWidth ?? 390;
      await animate(x, -dir * w, { duration: 0.16, ease: 'easeIn' });
      shift(dir);
      x.set(dir * w);
      void animate(x, 0, { type: 'spring', stiffness: 420, damping: 40 });
      swipeArea.current?.scrollTo({ top: 0 });
    },
  });
  const label = month === thisMonth ? 'Ce mois-ci' : format(monthDate, 'MMMM yyyy', { locale: fr });
  const catOf = (id: string | null) => categories.find(c => c.id === id);

  // Un jour de mouvements (aujourd'hui est affiché en haut, juste sous l'essentiel)
  const renderDay = (day: string, ms: Movement[]) => (
              <div key={day}>
                <p className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide first-letter:uppercase" style={{ color: 'var(--text-secondary)' }}>
                  {isToday(parseISO(day)) ? "Aujourd'hui" : isYesterday(parseISO(day)) ? 'Hier' : format(parseISO(day), 'EEEE d MMMM', { locale: fr })}
                </p>
                <div className="overflow-hidden rounded-2xl" style={{ backgroundColor: 'var(--bg-card)' }}>
                  {ms.map((m, i) => {
                    const c = catOf(m.categoryId);
                    const Icon = m.type === 'transfer' ? ArrowLeftRight : iconFor(c?.icon);
                    const color = m.type === 'transfer' ? '#8E8E93' : c?.color ?? '#8E8E93';
                    const card = cards.find(k => k.id === m.cardId);
                    const detail = [m.subcategory, card?.name, m.fixed ? 'fixe' : null, m.advance ? 'avance' : null].filter(Boolean).join(' · ');
                    return (
                      <button key={m.id} type="button" onClick={() => openEditor({ movement: m })}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left"
                        style={{ borderTop: i ? '1px solid var(--border-subtle)' : 'none', opacity: m.advance ? 0.6 : 1 }}>
                        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${color}26` }}>
                          <Icon size={18} color={color} strokeWidth={2.2} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px]" style={{ color: 'var(--text-primary)' }}>
                            {m.title || (m.type === 'transfer' ? 'Entre mes comptes' : c?.name ?? 'Sans catégorie')}
                          </span>
                          {detail && <span className="block truncate text-xs" style={{ color: 'var(--text-secondary)' }}>{detail}</span>}
                        </span>
                        <span className="text-[15px] font-semibold tabular-nums"
                          style={{ color: m.type === 'income' ? '#30D158' : m.type === 'transfer' ? 'var(--text-secondary)' : 'var(--text-primary)' }}>
                          {m.type === 'income' ? euro(m.amount, true) : m.type === 'expense' ? euro(-m.amount) : euro(m.amount)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

  );
  const todayGroup = days.find(([d]) => d === toLocalDateStr()) ?? null;
  const openAdvancesTotal = res ? res.openAdvances.reduce((a, m) => a + m.amount, 0) : advances;

  return (
    <div className="flex h-full flex-col" style={{ backgroundColor: 'var(--bg-app)' }}>
      <div className="flex-shrink-0 px-4 pt-safe pb-1">
        <div className="mb-2 flex items-center justify-between">
          <button type="button" onClick={() => { if (!isCurrent) { vibrateLight(); setMonth(thisMonth); setOpenCat(null); } }}
            className="flex min-h-[44px] min-w-0 flex-col items-start justify-center text-left" aria-label={isCurrent ? undefined : 'Revenir à ce mois-ci'}>
            <span className="text-[13px] font-semibold first-letter:uppercase" style={{ color: accent }}>
              {label}{isCurrent ? ` · ${format(monthDate, 'MMMM', { locale: fr })}` : ''}
            </span>
            <span className="text-[24px] font-bold leading-tight tracking-tight" style={{ color: 'var(--text-primary)' }}>Budget</span>
          </button>
          <div className="flex h-9 flex-shrink-0 items-center rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
            {syncCode && (
              <button type="button" onClick={() => void sync(syncCode)} className="flex h-9 w-9 items-center justify-center rounded-full" aria-label="Synchroniser"
                style={{ color: syncError ? '#FF453A' : 'var(--text-primary)' }}>
                <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} />
              </button>
            )}
            {syncCode && <span className="h-4 w-px" style={{ backgroundColor: 'var(--text-secondary)', opacity: 0.3 }} />}
            <button type="button" onClick={() => setSettingsOpen(true)} className="flex h-9 w-9 items-center justify-center rounded-full" aria-label="Réglages du budget"
              style={{ color: 'var(--text-primary)' }}><Settings2 size={16} /></button>
          </div>
        </div>
      </div>

      <div ref={swipeArea} className="flex-1 overflow-y-auto overflow-x-hidden scroll-touch">
      <div className="pointer-events-none sticky top-0 z-10 -mb-4 h-4" style={{ background: 'linear-gradient(var(--bg-app), transparent)' }} />
      <motion.div className="min-h-full px-4 pt-4 pb-32 space-y-4" style={{ x }}>
        {/* Préparer le mois */}
        {!plan && month >= thisMonth && (
          <button type="button" onClick={() => setWizardOpen(true)} className="flex w-full items-center gap-3 rounded-2xl p-4 text-left" style={{ backgroundColor: `${accent}1F` }}>
            <CalendarCheck size={26} color={accent} />
            <span className="flex-1">
              <span className="block text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>Prépare {format(monthDate, 'MMMM', { locale: fr })}</span>
              <span className="block text-[13px]" style={{ color: 'var(--text-secondary)' }}>2 minutes : tes recettes, tes fixes et ton budget par jour.</span>
            </span>
          </button>
        )}

        {/* Alerte : le compte bancaire va dépasser le découvert autorisé */}
        {res && res.overdraftFrom && res.overdraftGap >= 1 && (
          <div className="flex gap-3 rounded-2xl p-4" style={{ backgroundColor: '#FF453A1F', border: '1px solid #FF453A55' }}>
            <AlertTriangle size={20} color="#FF453A" className="mt-0.5 flex-shrink-0" />
            <p className="text-[14px] leading-snug" style={{ color: 'var(--text-primary)' }}>
              <b>Le {format(parseISO(res.overdraftFrom), 'd MMMM', { locale: fr })}, ton compte passera sous {plan?.overdraft ? `ton découvert autorisé (−${String(Math.round(plan.overdraft)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')} €)` : '0 €'}.</b>
              {' '}Il descendra jusqu'à {euro(res.bankLow!.amount)} le {format(parseISO(res.bankLow!.date), 'd MMM', { locale: fr })} : remets au moins <b>{euro(Math.ceil(res.overdraftGap))}</b> sur ton compte d'ici le {format(new Date(parseISO(res.overdraftFrom).getTime() - 864e5), 'd MMMM', { locale: fr })}.
            </p>
          </div>
        )}

        {/* L'essentiel : ce qu'il reste aujourd'hui (le chiffre qui sert à agir) */}
        {res && (
          <div className="rounded-2xl p-4" style={{ backgroundColor: 'var(--bg-card)' }}>
            {res.todayIndex >= 1 && res.todayIndex <= res.daysInMonth ? (
              <>
                <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{res.leftToday < 0 ? "Dépassé aujourd'hui" : "Il te reste aujourd'hui"}</p>
                <p className="whitespace-nowrap text-[40px] font-bold leading-tight tabular-nums" style={{ color: res.leftToday < 0 ? '#FF453A' : 'var(--text-primary)' }}>
                  {euro(Math.abs(res.leftToday))}
                </p>
                <span className="mt-2 block h-2 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                  <span className="block h-full rounded-full" style={{ width: `${Math.min(100, res.dailyBudget ? (res.spentToday / res.dailyBudget) * 100 : 100)}%`, backgroundColor: res.leftToday < 0 ? '#FF453A' : accent }} />
                </span>
                <p className="mt-1.5 text-[13px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  {euro(res.spentToday)} dépensés sur {euro(res.dailyBudget)}{res.leftToday < 0 && res.bonus > 0 ? ' · le reste est pris sur ton bonus' : ''}
                </p>
                {res.reduced && (
                  <p className="mt-1 text-[13px] font-semibold" style={{ color: '#FF453A' }}>
                    Tu n'as plus que {euro(res.dailyBudget)}/jour jusqu'au {res.daysInMonth} (au lieu de {euro(res.baseDaily)}).
                  </p>
                )}
                {res.bonus >= 1 && (
                  <p className="mt-2 rounded-xl px-3 py-2 text-[13px] font-medium" style={{ backgroundColor: '#30D1581F', color: '#30D158' }}>
                    Bonus : tu peux te permettre {euro(res.bonus)} grâce à tes économies.
                  </p>
                )}
              </>
            ) : (
              <p className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{res.todayIndex > res.daysInMonth ? 'Mois terminé' : 'Mois à venir'}</p>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="min-w-0">
                <p className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>Mon argent réel</p>
                <p className="whitespace-nowrap text-[17px] font-bold tabular-nums" style={{ color: res.moneyNow < 0 ? '#FF453A' : 'var(--text-primary)' }}>{euro(res.moneyNow)}</p>
              </div>
              <div className="min-w-0 text-right">
                <p className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>{res.todayIndex > res.daysInMonth ? 'Fin du mois' : 'Fin du mois prévue'}</p>
                <p className="whitespace-nowrap text-[17px] font-bold tabular-nums" style={{ color: res.projectedEnd < 0 ? '#FF453A' : '#30D158' }}>{euro(res.todayIndex > res.daysInMonth ? res.moneyNow : res.projectedEnd)}</p>
              </div>
            </div>
            {res.savingsNow < res.savingsPlanned - 0.5 && (
              <p className="mt-2 flex items-center gap-2 text-[13px] font-semibold" style={{ color: '#FF9F0A' }}>
                <PiggyBank size={16} /> Ton surplus du mois passe de {euro(res.savingsPlanned)} à {euro(res.savingsNow)}.
              </p>
            )}
            <button type="button" onClick={() => setWizardOpen(true)} className="mt-3 flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: accent }}>
              <Pencil size={13} /> Modifier le plan du mois
            </button>
          </div>
        )}

        {res && <LateItems items={res.late} categories={categories} />}
        {todayGroup && renderDay(todayGroup[0], todayGroup[1])}
        {res && <MoneyChart series={res.series} accent={accent} overdraft={plan?.overdraft} alertDate={res.overdraftFrom}
          events={[
            ...res.cardDebits.map(d => ({ date: d.date, label: 'débit' })),
            ...res.incomes.filter(x => x.status === 'upcoming' || x.status === 'late').map(x => ({ date: x.date, label: /salaire|paie/i.test(`${x.line.title ?? ''} ${x.line.categoryId}`) ? 'salaire' : 'recette' })),
          ]} />}
        {res && plan && <AccountLines res={res} plan={plan} movements={list} categories={categories} cards={cards} />}

        {/* Totaux du mois (sans plan) */}
        {!plan && <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl p-4" style={{ backgroundColor: 'var(--bg-card)' }}>
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Dépensé</p>
            <p className="mt-1 text-[24px] font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{euro(spent)}</p>
          </div>
          <div className="rounded-2xl p-4" style={{ backgroundColor: 'var(--bg-card)' }}>
            <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Reçu</p>
            <p className="mt-1 text-[24px] font-bold tabular-nums" style={{ color: '#30D158' }}>{euro(earned)}</p>
          </div>
        </div>}
        {openAdvancesTotal > 0 && (
          <p className="flex items-center gap-2 px-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
            <HandCoins size={15} /> {euro(openAdvancesTotal)} avancés, à te faire rembourser
          </p>
        )}
        {syncError && <p className="px-1 text-[13px]" style={{ color: '#FF453A' }}>{syncError}</p>}

        {list.length === 0 && !plan ? (
          <div className="rounded-2xl px-5 py-8 text-center" style={{ backgroundColor: 'var(--bg-card)' }}>
            <p className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Rien ce mois-ci</p>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Touche + pour noter une dépense ou une recette.</p>
            {cards.length === 0 && (
              <button type="button" onClick={() => setSettingsOpen(true)} className="mt-4 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold"
                style={{ backgroundColor: `${accent}22`, color: accent }}>
                <CreditCard size={16} /> Ajouter mes cartes
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Par catégorie : une barre par catégorie, touche pour le détail */}
            {byCategory.length > 0 && (
              <div className="rounded-2xl p-2" style={{ backgroundColor: 'var(--bg-card)' }}>
                {byCategory.filter(([, e]) => showAllCats || e.total > 0 || e.advance > 0).map(([id, e]) => {
                  const c = catOf(id);
                  const Icon = iconFor(c?.icon);
                  const color = c?.color ?? '#8E8E93';
                  const open = openCat === id;
                  const b = res?.byCategory[id];
                  const hasBudget = !!b && b.budget > 0;
                  const ratio = hasBudget ? b.spent / b.budget : 0;
                  const barColor = hasBudget && ratio > 1 ? '#FF453A' : hasBudget && b.strict && ratio >= 0.8 ? '#FF9F0A' : color;
                  return (
                    <div key={id}>
                      <button type="button" onClick={() => { vibrateLight(); setOpenCat(open ? null : id); }}
                        className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left">
                        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${color}26` }}>
                          <Icon size={18} color={color} strokeWidth={2.2} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-[15px] font-medium" style={{ color: 'var(--text-primary)' }}>{c?.name ?? 'Autre'}</span>
                            <span className="text-[15px] font-semibold tabular-nums" style={{ color: hasBudget && ratio > 1 ? '#FF453A' : 'var(--text-primary)' }}>
                              {euro(hasBudget ? b.spent : e.total)}{hasBudget && <span className="text-[13px] font-medium" style={{ color: 'var(--text-secondary)' }}> / {euro(b.budget)}</span>}
                            </span>
                          </span>
                          {hasBudget ? (
                            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                              <span className="block h-full rounded-full" style={{ width: `${ratio > 0 ? Math.min(100, Math.max(3, ratio * 100)) : 0}%`, backgroundColor: barColor }} />
                            </span>
                          ) : (
                            // Sans budget, une barre ferait croire à un budget en partie consommé
                            <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--text-secondary)' }}>Sans budget</span>
                          )}
                        </span>
                      </button>
                      {open && (
                        <div className="mb-1 ml-14 mr-2 space-y-1 pb-1">
                          {[...e.subs.entries()].sort((a, b) => b[1] - a[1]).map(([s, v]) => (
                            <div key={s} className="flex justify-between text-[13px]">
                              <span style={{ color: 'var(--text-secondary)' }}>{s}</span>
                              <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>{euro(v)}</span>
                            </div>
                          ))}
                          {e.advance > 0 && (
                            <div className="flex justify-between text-[13px] italic">
                              <span style={{ color: 'var(--text-secondary)', opacity: 0.75 }}>En plus : avances à me faire rembourser</span>
                              <span className="tabular-nums" style={{ color: 'var(--text-secondary)', opacity: 0.75 }}>{euro(e.advance)}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                {byCategory.some(([, e]) => e.total === 0) && (
                  <button type="button" onClick={() => setShowAllCats(v => !v)} className="flex w-full items-center justify-center gap-1 py-2 text-[13px] font-semibold" style={{ color: accent }}>
                    {showAllCats ? 'Masquer les catégories sans dépense' : `+ ${byCategory.filter(([, e]) => e.total === 0).length} catégories sans dépense`}
                    <ChevronDown size={14} style={{ transform: showAllCats ? 'rotate(180deg)' : 'none' }} />
                  </button>
                )}
              </div>
            )}

            {/* Mouvements des autres jours */}
            {days.filter(([d]) => !todayGroup || d !== todayGroup[0]).map(([day, ms]) => renderDay(day, ms))}
          </>
        )}
        {!syncCode && (

          <p className="px-1 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            Enregistré sur cet appareil. Active la synchro dans Paramètres pour le retrouver partout.
          </p>
        )}
      </motion.div>
      </div>

      <PlanWizard month={month} open={wizardOpen} onClose={() => setWizardOpen(false)} />
      <BudgetSettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
