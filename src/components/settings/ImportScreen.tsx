// Importer d'un coup : tâches à étapes, dépenses (format PlannerOS ou relevé CSV de la banque), budget du mois.
// Pour chaque sorte : la consigne à copier dans une IA (ChatGPT, Claude…) qui met tes notes au bon format,
// un aperçu avant d'importer, le choix de la catégorie quand le nom n'est pas reconnu, et « Annuler » après.
import { useMemo, useRef, useState } from 'react';
import { Check, ClipboardCopy, FileUp, RotateCcw, TriangleAlert } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { guessCategory, selectCategories, selectMovements, selectPlan, useBudgetStore } from '@/budget/useBudgetStore';
import { selectAccounts } from '@/budget/accounts';
import { BANKS } from '@/budget/banks';
import { euro } from '@/budget/format';
import { isSolo } from '@/budget/types';
import type { Category, MonthPlan } from '@/budget/types';
import type { TaskItem } from '@/types';
import { generateId, toLocalDateStr } from '@/lib/dateUtils';
import { guessColor, guessIcon } from '@/lib/nlp';
import { onColor } from '@/lib/contrast';
import { norm, parseMovements, parsePlan, parseTasks, promptMovements, promptPlan, promptTasks, type LineError } from '@/lib/importers';

type Kind = 'tasks' | 'money' | 'plan';
const KINDS: [Kind, string][] = [['tasks', 'Tâches'], ['money', 'Dépenses'], ['plan', 'Budget du mois']];
const NONE = '';

/** Catégorie reconnue d'après son nom (sans accents ; « Restos » trouve « Restos & livraisons ») */
function matchName<T extends { id: string; name: string }>(name: string, list: T[]): T | undefined {
  const n = norm(name);
  if (!n) return undefined;
  return list.find(c => norm(c.name) === n || c.id === n) ?? list.find(c => norm(c.name).startsWith(n)) ?? list.find(c => norm(c.name).includes(n));
}

export function ImportScreen({ onStatus }: { onStatus: (msg: string) => void }) {
  const { settings, importTasksBulk, deleteTasks } = useAppStore(useShallow(s => ({ settings: s.settings, importTasksBulk: s.importTasksBulk, deleteTasks: s.deleteTasks })));
  const items = useBudgetStore(s => s.items);
  const accent = settings.accentColor;
  const today = toLocalDateStr();
  const [kind, setKind] = useState<Kind>('tasks');
  const [text, setText] = useState<Record<Kind, string>>({ tasks: '', money: '', plan: '' });
  const [map, setMap] = useState<Record<string, string>>({});
  const [undo, setUndo] = useState<{ label: string; run: () => void } | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const taskCats = useMemo(() => settings.categories ?? [], [settings.categories]);
  const budgetCats = useMemo(() => selectCategories(items).filter(c => !c.hidden && !isSolo(c.id)), [items]);
  const accounts = useMemo(() => selectAccounts(items), [items]);
  const accountName = (a: { name: string; bank?: string | null }) => a.name || BANKS.find(b => b.id === a.bank)?.name || '';
  const value = text[kind];
  const setValue = (v: string) => setText(t => ({ ...t, [kind]: v }));

  // ─── Analyse ───
  const tasksRes = useMemo(() => parseTasks(text.tasks, today), [text.tasks, today]);
  const moneyRes = useMemo(() => parseMovements(text.money, today), [text.money, today]);
  const planRes = useMemo(() => parsePlan(text.plan), [text.plan]);
  const planMonth = planRes.plan.month ?? today.slice(0, 7);

  // Noms de catégories non reconnus → à choisir
  const unknown = useMemo(() => {
    const out = new Map<string, 'task' | 'expense' | 'income'>();
    if (kind === 'tasks') tasksRes.tasks.forEach(t => { if (t.category && !matchName(t.category, taskCats)) out.set(t.category, 'task'); });
    if (kind === 'money') moneyRes.rows.forEach(r => {
      const k = r.amount < 0 ? 'expense' : 'income';
      if (r.category && !matchName(r.category, budgetCats.filter(c => c.kind === k))) out.set(r.category, k);
    });
    if (kind === 'plan') {
      planRes.plan.fixed.forEach(f => { if (!matchName(f.category, budgetCats.filter(c => c.kind === 'expense'))) out.set(f.category, 'expense'); });
      planRes.plan.budgets.forEach(b => { if (!matchName(b.category, budgetCats.filter(c => c.kind === 'expense'))) out.set(b.category, 'expense'); });
      planRes.plan.incomes.forEach(r => { const n = r.category ?? r.title; if (r.category && !matchName(n, budgetCats.filter(c => c.kind === 'income'))) out.set(n, 'income'); });
    }
    return [...out.entries()];
  }, [kind, tasksRes, moneyRes, planRes, taskCats, budgetCats]);

  const catId = (name: string | undefined, k: 'expense' | 'income'): string | null => {
    if (!name) return null;
    if (map[name] !== undefined) return map[name] || null;
    return matchName(name, budgetCats.filter(c => c.kind === k))?.id ?? null;
  };
  const taskCat = (name?: string) => {
    if (!name) return undefined;
    const id = map[name] !== undefined ? map[name] : matchName(name, taskCats)?.id;
    return taskCats.find(c => c.id === id);
  };

  // Opérations déjà présentes (même jour, même montant, même libellé) : pas importées deux fois
  const existing = useMemo(() => new Set(selectMovements(items).map(m => `${m.date}|${m.type === 'expense' ? -m.amount : m.amount}|${norm(m.title ?? '')}`)), [items]);
  const moneyRows = useMemo(() => moneyRes.rows.map(r => ({ ...r, dup: existing.has(`${r.date}|${r.amount}|${norm(r.title)}`) })), [moneyRes, existing]);

  const errors: LineError[] = kind === 'tasks' ? tasksRes.errors : kind === 'money' ? moneyRes.errors : planRes.errors;
  const count = kind === 'tasks' ? tasksRes.tasks.length : kind === 'money' ? moneyRows.filter(r => !r.dup).length
    : planRes.plan.incomes.length + planRes.plan.fixed.length + planRes.plan.budgets.length;
  const oldPlan = kind === 'plan' ? selectPlan(items, planMonth) : null;

  const copyPrompt = async () => {
    const p = kind === 'tasks' ? promptTasks(taskCats.map(c => c.name))
      : kind === 'money' ? promptMovements(budgetCats.map(c => c.name), accounts.map(accountName).filter(Boolean))
      : promptPlan(budgetCats.map(c => c.name), planMonth);
    try { await navigator.clipboard.writeText(p); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
    catch { setValue(p); }
  };

  const readFile = (f: File | undefined) => {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => { setKind('money'); setText(t => ({ ...t, money: String(r.result ?? '') })); };
    r.readAsText(f);
  };

  // ─── Import ───
  const runImport = async () => {
    if (!count) return;
    if (kind === 'tasks') {
      const now = Date.now();
      const created: TaskItem[] = tasksRes.tasks.map((t, i) => {
        const cat = taskCat(t.category);
        return {
          id: generateId(), title: t.title, notes: '', date: t.date ?? null, startTime: t.time ?? null,
          durationMinutes: t.minutes ?? 30, isAllDay: false, completed: false, completedDates: [],
          color: cat?.color ?? guessColor(t.title), icon: guessIcon(t.title), recurrence: 'none', alerts: t.time ? [0] : [],
          energyLevel: 1, source: 'user', categoryId: cat?.id, createdAt: now + i,
          subtasks: t.steps.map(s => ({ id: generateId(), title: s, completed: false })),
          ...(t.queued ? { queued: true } : {}),
        };
      });
      const n = await importTasksBulk(created);
      const ids = created.map(t => t.id);
      setUndo({ label: `${n} tâche${n > 1 ? 's' : ''} importée${n > 1 ? 's' : ''}`, run: () => void deleteTasks(ids) });
      setText(t => ({ ...t, tasks: '' }));
      return;
    }
    const store = useBudgetStore.getState();
    if (kind === 'money') {
      const ids: string[] = [];
      for (const r of moneyRows) {
        if (r.dup) continue;
        const k = r.amount < 0 ? 'expense' : 'income';
        let cat = catId(r.category, k);
        let sub = r.subcategory ?? null;
        if (!cat && !r.category) { const g = guessCategory(store.items, r.title); if (g) { cat = g[0]; sub = sub ?? g[1]; } }
        const solo = k === 'expense' ? selectPlan(store.items, r.date.slice(0, 7))?.solo : undefined;
        if (solo) { cat = solo; sub = null; }
        const acc = r.account ? accounts.find(a => norm(accountName(a)) === norm(r.account!) || norm(a.name).includes(norm(r.account!))) : undefined;
        const m = store.saveMovement({
          type: k, amount: Math.abs(r.amount), date: r.date, categoryId: cat, subcategory: sub, title: r.title,
          ...(r.fixed ? { fixed: true } : {}), ...(r.advance ? { advance: true } : {}), ...(r.offBudget ? { offBudget: true } : {}),
          ...(acc ? { accountId: acc.id } : {}), source: moneyRes.format === 'csv' ? 'bank' : 'manual',
        });
        ids.push(m.id);
      }
      setUndo({ label: `${ids.length} opération${ids.length > 1 ? 's' : ''} importée${ids.length > 1 ? 's' : ''}`, run: () => ids.forEach(id => useBudgetStore.getState().deleteMovement(id)) });
      setText(t => ({ ...t, money: '' }));
      return;
    }
    // Budget du mois : remplace celui du mois (l'ancien revient avec Annuler)
    const p = planRes.plan;
    const firstIncome = budgetCats.find(c => c.kind === 'income')?.id ?? 'autre-r';
    // L'import donne des budgets par catégorie : le mois repasse avec catégories
    const { solo: _solo, kept: _kept, ...old } = oldPlan ?? ({} as Partial<MonthPlan>);
    const plan: MonthPlan = {
      ...old,
      month: planMonth, startDate: oldPlan?.startDate ?? `${planMonth}-01`,
      startBalance: p.balance ?? oldPlan?.startBalance ?? 0,
      cardOutstanding: oldPlan?.cardOutstanding ?? {},
      incomes: p.incomes.map(r => ({ id: generateId(), categoryId: catId(r.category ?? r.title, 'income') ?? firstIncome, title: r.title, amount: r.amount, ...(r.day ? { day: r.day } : {}) })),
      fixed: p.fixed.map(f => ({ id: generateId(), categoryId: catId(f.category, 'expense') ?? 'frais', title: f.title, amount: f.amount, ...(f.day ? { day: f.day } : {}) })),
      budgets: Object.fromEntries(p.budgets.flatMap(b => { const id = catId(b.category, 'expense'); return id ? [[id, b.amount]] : []; })),
      strict: oldPlan?.strict ?? [],
      validatedAt: Date.now(),
    };
    store.savePlan(plan);
    setUndo({ label: `Budget de ${planMonth} importé`, run: () => { const s = useBudgetStore.getState(); if (oldPlan) s.savePlan(oldPlan); else s.remove(`plan:${planMonth}`); } });
    setText(t => ({ ...t, plan: '' }));
  };

  const box = 'rounded-2xl p-4 space-y-3';
  const help: Record<Kind, string> = {
    tasks: 'Une tâche par ligne ; ses étapes en dessous, décalées de 2 espaces. Options après « | » : date, heure, durée, #catégorie, @file.',
    money: 'Une opération par ligne : date ; montant (− = dépense) ; catégorie › sous-catégorie ; libellé ; compte ; options (fixe, avance, hors budget). Ou colle / choisis le relevé CSV de ta banque.',
    plan: 'mois: AAAA-MM · solde: … · recette: libellé ; montant ; le JJ · fixe: libellé ; montant ; le JJ ; catégorie · budget: catégorie ; montant',
  };
  const placeholder: Record<Kind, string> = {
    tasks: 'Préparer le déménagement | #perso @file\n  - Faire les cartons\n  - Résilier la box\nAppeler le dentiste | 24/12 14:00 30min',
    money: '2026-12-03 ; -12,50 ; Restos › Livraison ; Uber Eats\n2026-12-05 ; -650 ; Logement ; Loyer ; ; fixe',
    plan: 'mois: 2027-01\nsolde: 1250\nrecette: Salaire ; 1280 ; le 28\nfixe: Loyer ; 650 ; le 5 ; Logement\nbudget: Courses ; 250',
  };

  return (
    <div className="space-y-4">
      {/* Sorte d'import */}
      <div className="flex gap-1 rounded-xl p-1" style={{ backgroundColor: 'var(--bg-secondary)' }} role="tablist">
        {KINDS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => { setKind(k); setUndo(null); }}
            className="min-h-11 flex-1 rounded-lg text-sm font-semibold"
            style={{ backgroundColor: kind === k ? accent : 'transparent', color: kind === k ? onColor(accent) : 'var(--text-secondary)' }}>{label}</button>
        ))}
      </div>

      <div className={box} style={{ backgroundColor: 'var(--bg-card)' }}>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{help[kind]}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copyPrompt()} className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold"
            style={{ backgroundColor: `${accent}22`, color: 'var(--accent-ink)' }}>
            {copied ? <Check size={16} /> : <ClipboardCopy size={16} />} {copied ? 'Consigne copiée' : 'Copier la consigne pour une IA'}
          </button>
          {kind === 'money' && (
            <>
              <button type="button" onClick={() => fileRef.current?.click()} className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold"
                style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
                <FileUp size={16} /> Relevé CSV
              </button>
              <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={e => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
            </>
          )}
        </div>
        <textarea rows={8} value={value} onChange={e => setValue(e.target.value)} placeholder={placeholder[kind]} aria-label="Texte à importer"
          className="w-full rounded-xl p-3 font-mono text-[13px] outline-none resize-y" spellCheck={false}
          style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }} />
      </div>

      {/* Catégories à choisir */}
      {unknown.length > 0 && (
        <div className={box} style={{ backgroundColor: 'var(--bg-card)' }}>
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Catégories à choisir</p>
          {unknown.map(([name, k]) => {
            const opts: { id: string; name: string }[] = k === 'task' ? taskCats : budgetCats.filter((c: Category) => c.kind === k);
            return (
              <label key={name} className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm" style={{ color: 'var(--text-primary)' }}>« {name} »</span>
                <select value={map[name] ?? NONE} onChange={e => setMap(m => ({ ...m, [name]: e.target.value }))} aria-label={`Catégorie pour ${name}`}
                  className="min-h-11 max-w-[55%] rounded-xl px-2 text-sm" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
                  <option value={NONE}>{k === 'task' ? 'Sans catégorie' : k === 'income' ? 'Autre recette' : 'À classer'}</option>
                  {opts.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </label>
            );
          })}
        </div>
      )}

      {/* Aperçu */}
      {value.trim() && (
        <div className={box} style={{ backgroundColor: 'var(--bg-card)' }}>
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Aperçu · {count} élément{count > 1 ? 's' : ''}{kind === 'money' && moneyRes.format === 'csv' ? ' (relevé de banque)' : ''}
          </p>
          <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm" aria-label="Aperçu de l'import">
            {kind === 'tasks' && tasksRes.tasks.slice(0, 60).map(t => {
              const cat = taskCat(t.category);
              return (
                <li key={t.line} className="rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{t.title}</span>
                  <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {[t.steps.length ? `${t.steps.length} étape${t.steps.length > 1 ? 's' : ''}` : null, cat?.name, t.date ? `${t.date}${t.time ? ` ${t.time}` : ''}` : 'Boîte', t.minutes ? `${t.minutes} min` : null, t.queued ? 'dans la file' : null].filter(Boolean).join(' · ')}
                  </span>
                </li>
              );
            })}
            {kind === 'money' && moneyRows.slice(0, 80).map(r => {
              const k = r.amount < 0 ? 'expense' : 'income';
              const id = catId(r.category, k) ?? (!r.category ? guessCategory(items, r.title)?.[0] ?? null : null);
              const cat = budgetCats.find(c => c.id === id);
              return (
                <li key={r.line} className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--bg-secondary)', opacity: r.dup ? 0.5 : 1 }}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold" style={{ color: 'var(--text-primary)' }}>{r.title || cat?.name || 'Opération'}</span>
                    <span className="block truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {[r.date, cat ? cat.name + (r.subcategory ? ` › ${r.subcategory}` : '') : 'À classer', r.fixed ? 'fixe' : null, r.advance ? 'avance' : null, r.offBudget ? 'hors budget' : null, r.dup ? 'déjà là' : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="flex-shrink-0 font-semibold tabular-nums" style={{ color: r.amount > 0 ? 'var(--success-ink)' : 'var(--text-primary)' }}>{euro(r.amount, r.amount > 0)}</span>
                </li>
              );
            })}
            {kind === 'plan' && (
              <>
                <li className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Budget de {planMonth}{planRes.plan.balance !== null ? ` · solde de départ ${euro(planRes.plan.balance)}` : ''}
                </li>
                {[...planRes.plan.incomes.map(r => ({ ...r, label: 'Recette' })), ...planRes.plan.fixed.map(r => ({ ...r, label: `Fixe · ${budgetCats.find(c => c.id === catId(r.category, 'expense'))?.name ?? 'Frais & divers'}` }))].map(r => (
                  <li key={r.line} className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                    <span className="min-w-0 flex-1"><span className="block truncate font-semibold" style={{ color: 'var(--text-primary)' }}>{r.title}</span>
                      <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{r.label}{r.day ? ` · le ${r.day}` : ''}</span></span>
                    <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{euro(r.amount)}</span>
                  </li>
                ))}
                {planRes.plan.budgets.map(b => (
                  <li key={b.line} className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                    <span className="min-w-0 flex-1 truncate font-semibold" style={{ color: 'var(--text-primary)' }}>Budget · {budgetCats.find(c => c.id === catId(b.category, 'expense'))?.name ?? `« ${b.category} » (ignoré)`}</span>
                    <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{euro(b.amount)}</span>
                  </li>
                ))}
              </>
            )}
          </ul>
          {errors.length > 0 && (
            <div className="rounded-xl p-3 text-xs" style={{ backgroundColor: 'rgba(255,159,10,.12)', color: 'var(--warning-ink)' }} role="alert">
              <p className="mb-1 flex items-center gap-1.5 font-semibold"><TriangleAlert size={14} /> {errors.length} ligne{errors.length > 1 ? 's' : ''} à revoir</p>
              {errors.slice(0, 8).map((e, i) => <p key={i}>Ligne {e.line} : {e.reason}</p>)}
            </div>
          )}
          {kind === 'plan' && oldPlan && <p className="text-xs" style={{ color: 'var(--warning-ink)' }}>Remplace le budget déjà prévu pour ce mois (Annuler le remet).</p>}
          {kind === 'money' && moneyRows.some(r => r.dup) && <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Les opérations déjà enregistrées (même jour, montant et libellé) ne seront pas ajoutées.</p>}
          <button type="button" disabled={!count} onClick={() => void runImport().then(() => onStatus('Import terminé.'))}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-bold disabled:opacity-40"
            style={{ backgroundColor: accent, color: onColor(accent) }}>
            Importer {count} élément{count > 1 ? 's' : ''}
          </button>
        </div>
      )}

      {undo && (
        <div className="flex items-center gap-3 rounded-2xl px-4 py-3" style={{ backgroundColor: 'var(--bg-card)' }} role="status">
          <Check size={18} style={{ color: 'var(--success-ink)' }} />
          <span className="min-w-0 flex-1 text-sm" style={{ color: 'var(--text-primary)' }}>{undo.label}</span>
          <button type="button" onClick={() => { undo.run(); setUndo(null); onStatus('Import annulé.'); }} className="flex min-h-11 items-center gap-1.5 text-sm font-bold" style={{ color: 'var(--accent-ink)' }}>
            <RotateCcw size={15} /> Annuler
          </button>
        </div>
      )}
    </div>
  );
}
