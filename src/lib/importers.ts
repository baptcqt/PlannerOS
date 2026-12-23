// Import de données structurées (collées à la main ou préparées par une IA) : tâches à étapes, dépenses
// (format PlannerOS ou relevé CSV de banque) et budget du mois. Analyse pure : rien n'est écrit ici.
// Chaque ligne donne soit un élément, soit une erreur lisible (numéro de ligne + raison) pour l'aperçu.
import { parseSigned } from '@/budget/format';

/** Comparaison de noms sans accents, majuscules ni espaces en trop */
export const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export interface LineError { line: number; text: string; reason: string }

// ───────────────────────── Tâches ─────────────────────────

export interface ImportedTask {
  line: number;
  title: string;
  steps: string[];
  /** Nom de catégorie tel qu'écrit (#travail) */
  category?: string;
  date?: string;
  time?: string;
  minutes?: number;
  queued?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** « 2026-12-24 », « 24/12 », « 24/12/2027 » → AAAA-MM-JJ */
function parseDate(tok: string, today: string): string | null {
  let m = tok.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = tok.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (m) {
    let y = m[3] ? +m[3] : +today.slice(0, 4);
    if (y < 100) y += 2000;
    const d = `${y}-${pad(+m[2])}-${pad(+m[1])}`;
    // Sans année : la prochaine occurrence de ce jour
    if (!m[3] && d < today) return `${y + 1}-${pad(+m[2])}-${pad(+m[1])}`;
    return d;
  }
  return null;
}
/** « 14:00 », « 14h », « 14h30 » → HH:MM */
function parseTime(tok: string): string | null {
  const m = tok.match(/^(\d{1,2})(?:[:h](\d{2})?)$/i);
  if (!m || +m[1] > 23 || (m[2] && +m[2] > 59)) return null;
  return `${pad(+m[1])}:${m[2] ?? '00'}`;
}
/** « 30min », « 45 min », « 1h », « 1h30 », « 2 h » → minutes */
function parseDuration(tok: string): number | null {
  let m = tok.match(/^(\d+)\s*min$/i);
  if (m) return +m[1];
  m = tok.match(/^(\d+)\s*h(?:(\d{1,2}))?$/i);
  if (m) return +m[1] * 60 + (m[2] ? +m[2] : 0);
  return null;
}

/**
 * Une ligne non indentée = une tâche ; une ligne indentée (espaces, tabulation) ou commençant par « - » sous une tâche = une étape.
 * Options après « | » : date, heure, durée, #catégorie, @file. Ex. : « Appeler le dentiste | 24/12 14h 30min #santé »
 */
export function parseTasks(text: string, today: string): { tasks: ImportedTask[]; errors: LineError[] } {
  const tasks: ImportedTask[] = [];
  const errors: LineError[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    if (!raw.trim() || /^\s*(#|\/\/)\s/.test(raw)) return; // vide ou commentaire
    const indented = /^(\t| {2,})/.test(raw);
    const bullet = /^\s*([-*•–]|\d+[.)]|\[[ x]?\])\s+/i;
    const body = raw.replace(bullet, '').trim();
    if (!body) return;
    if (indented) {
      const t = tasks[tasks.length - 1];
      if (!t) { errors.push({ line, text: raw.trim(), reason: 'Étape sans tâche au-dessus' }); return; }
      t.steps.push(body.split(' | ')[0].trim());
      return;
    }
    const [title, opts = ''] = body.split(/\s+\|\s+/, 2);
    if (!title.trim()) { errors.push({ line, text: raw.trim(), reason: 'Titre vide' }); return; }
    const t: ImportedTask = { line, title: title.trim(), steps: [] };
    for (const tok of opts.split(/\s+/).filter(Boolean)) {
      if (tok.startsWith('#')) t.category = tok.slice(1).replace(/_/g, ' ');
      else if (/^@file$|^@queue$/i.test(tok)) t.queued = true;
      else if (parseDate(tok, today)) t.date = parseDate(tok, today)!;
      else if (parseTime(tok)) t.time = parseTime(tok)!;
      else if (parseDuration(tok) !== null) t.minutes = parseDuration(tok)!;
      else errors.push({ line, text: tok, reason: `Option inconnue « ${tok} » (ignorée)` });
    }
    if (t.time && !t.date) t.date = today;
    tasks.push(t);
  });
  return { tasks, errors };
}

// ───────────────────────── Dépenses ─────────────────────────

export interface ImportedMovement {
  line: number;
  date: string;
  /** Signé : négatif = dépense, positif = recette */
  amount: number;
  /** « Restos » ou « Restos › Livraison » tel qu'écrit (vide = à classer) */
  category: string;
  subcategory?: string;
  title: string;
  account?: string;
  fixed?: boolean;
  advance?: boolean;
  offBudget?: boolean;
}

const splitCsv = (line: string, sep: string) => {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (c === sep && !q) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim());
};

function anyDate(s: string, today: string): string | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) { let y = +m[3]; if (y < 100) y += 2000; return `${y}-${pad(+m[2])}-${pad(+m[1])}`; }
  return parseDate(t, today);
}

const OPTION_WORDS: Record<string, 'fixed' | 'advance' | 'offBudget'> = {
  fixe: 'fixed', fixes: 'fixed', fixed: 'fixed', abonnement: 'fixed',
  avance: 'advance', advance: 'advance', 'a rembourser': 'advance',
  'hors budget': 'offBudget', horsbudget: 'offBudget', exceptionnel: 'offBudget', exceptionnelle: 'offBudget',
};

/**
 * Format PlannerOS, une dépense par ligne : « date ; montant ; catégorie › sous-catégorie ; libellé ; compte ; options »
 * (montant négatif = dépense, positif = recette ; options : fixe, avance, hors budget).
 * Relevé de banque CSV (avec une ligne d'en-tête) : colonnes date, libellé, montant (ou débit / crédit) reconnues seules.
 */
export function parseMovements(text: string, today: string): { rows: ImportedMovement[]; errors: LineError[]; format: 'planneros' | 'csv' } {
  const lines = text.split(/\r?\n/).map((l, i) => ({ l, i: i + 1 })).filter(x => x.l.trim());
  const rows: ImportedMovement[] = [];
  const errors: LineError[] = [];
  if (!lines.length) return { rows, errors, format: 'planneros' };
  // Relevé CSV : on cherche l'en-tête (avec « date » et « montant / débit / crédit / amount ») dans les 10 premières lignes,
  // certaines banques mettent d'abord le n° de compte ou la période
  for (let h = 0; h < Math.min(10, lines.length); h++) {
    const head = lines[h].l;
    const sep = head.includes('\t') ? '\t' : (head.match(/;/g) ?? []).length >= (head.match(/,/g) ?? []).length ? ';' : ',';
    const cols = splitCsv(head, sep).map(norm);
    const find = (...names: string[]) => { for (const n of names) { const i = cols.findIndex(c => c === n || c.startsWith(n)); if (i >= 0) return i; } return -1; };
    // Revolut : « Completed Date » / « Started Date »
    const iDate = (() => { const i = find('date operation', 'date de comptabilisation', 'date', 'booking date', 'completed date', 'started date'); return i >= 0 ? i : cols.findIndex(c => c.includes('date')); })();
    const iAmount = find('montant', 'amount', 'somme');
    const iDebit = find('debit'), iCredit = find('credit');
    if (iDate < 0 || (iAmount < 0 && iDebit < 0 && iCredit < 0)) continue;
    const iLabel = find('libelle', 'label', 'description', 'intitule', 'operation', 'nature');
    const iState = find('state', 'statut', 'etat');
    const money = (v?: string) => parseSigned((v ?? '').replace(/€|EUR/gi, ''));
    for (const { l, i } of lines.slice(h + 1)) {
      const c = splitCsv(l, sep);
      // Opérations annulées ou refusées (Revolut : REVERTED, DECLINED, FAILED) : ignorées
      if (iState >= 0 && /^(reverted|declined|failed|annul|refus)/i.test(c[iState] ?? '')) continue;
      const date = anyDate((c[iDate] ?? '').split(/[ T]/)[0], today);
      let amount: number | null = null;
      if (iAmount >= 0) amount = money(c[iAmount]);
      else { const d = money(c[iDebit]), cr = money(c[iCredit]); amount = d ? -Math.abs(d) : cr ? Math.abs(cr) : null; }
      if (!date) { errors.push({ line: i, text: l, reason: 'Date illisible' }); continue; }
      if (amount === null || amount === 0) { errors.push({ line: i, text: l, reason: 'Montant illisible' }); continue; }
      rows.push({ line: i, date, amount, category: '', title: (iLabel >= 0 ? c[iLabel] : '').replace(/\s+/g, ' ').trim() || 'Opération' });
    }
    return { rows, errors, format: 'csv' };
  }
  for (const { l, i } of lines) {
    if (/^\s*(#|\/\/)/.test(l)) continue;
    const c = l.split(';').map(s => s.trim());
    if (c.length < 3) { errors.push({ line: i, text: l, reason: 'Il faut au moins : date ; montant ; catégorie' }); continue; }
    const date = anyDate(c[0], today);
    const amount = parseSigned(c[1].replace(/€|EUR/gi, ''));
    if (!date) { errors.push({ line: i, text: l, reason: 'Date illisible' }); continue; }
    if (amount === null || amount === 0) { errors.push({ line: i, text: l, reason: 'Montant illisible' }); continue; }
    const [cat, sub] = c[2].split(/\s*(?:›|>|\/)\s*/);
    const row: ImportedMovement = { line: i, date, amount, category: cat ?? '', subcategory: sub || undefined, title: c[3] ?? '', account: c[4] || undefined };
    for (const o of (c[5] ?? '').split(/[,]/).map(norm).filter(Boolean)) {
      const k = OPTION_WORDS[o];
      if (k) row[k] = true; else errors.push({ line: i, text: o, reason: `Option inconnue « ${o} » (ignorée)` });
    }
    rows.push(row);
  }
  return { rows, errors, format: 'planneros' };
}

// ───────────────────────── Budget du mois ─────────────────────────

export interface ImportedPlan {
  month: string | null;
  balance: number | null;
  incomes: { line: number; title: string; amount: number; day?: number; category?: string }[];
  fixed: { line: number; title: string; amount: number; day?: number; category: string }[];
  budgets: { line: number; category: string; amount: number }[];
}

/**
 * « mois: 2027-01 » · « solde: 1250 » · « recette: Salaire ; 1280 ; le 28 » ·
 * « fixe: Loyer ; 650 ; le 5 ; Logement » · « budget: Restos ; 200 »
 */
export function parsePlan(text: string): { plan: ImportedPlan; errors: LineError[] } {
  const plan: ImportedPlan = { month: null, balance: null, incomes: [], fixed: [], budgets: [] };
  const errors: LineError[] = [];
  const dayOf = (s?: string) => { const m = (s ?? '').match(/(\d{1,2})/); return m && +m[1] >= 1 && +m[1] <= 31 ? +m[1] : undefined; };
  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = idx + 1;
    const l = raw.trim();
    if (!l || /^(#|\/\/)/.test(l)) return;
    const m = l.match(/^([^:]+):\s*(.*)$/);
    if (!m) { errors.push({ line, text: l, reason: 'Ligne sans « type: »' }); return; }
    const kind = norm(m[1]);
    const c = m[2].split(';').map(s => s.trim());
    if (kind === 'mois' || kind === 'month') {
      const mm = c[0].match(/^(\d{4})-(\d{1,2})$/) ?? c[0].match(/^(\d{1,2})\/(\d{4})$/);
      if (!mm) { errors.push({ line, text: l, reason: 'Mois attendu : AAAA-MM' }); return; }
      plan.month = mm[0].includes('-') ? `${mm[1]}-${pad(+mm[2])}` : `${mm[2]}-${pad(+mm[1])}`;
    } else if (kind === 'solde' || kind === 'balance') {
      const v = parseSigned(c[0].replace(/€/g, ''));
      if (v === null) errors.push({ line, text: l, reason: 'Montant illisible' }); else plan.balance = v;
    } else if (kind === 'recette' || kind === 'revenu' || kind === 'income') {
      const v = parseSigned((c[1] ?? '').replace(/€/g, ''));
      if (!c[0] || v === null || v <= 0) { errors.push({ line, text: l, reason: 'Attendu : recette: libellé ; montant ; le JJ' }); return; }
      plan.incomes.push({ line, title: c[0], amount: v, day: dayOf(c[2]), category: c[3] || undefined });
    } else if (kind === 'fixe' || kind === 'fixed') {
      const v = parseSigned((c[1] ?? '').replace(/€/g, ''));
      if (!c[0] || v === null || v <= 0) { errors.push({ line, text: l, reason: 'Attendu : fixe: libellé ; montant ; le JJ ; catégorie' }); return; }
      plan.fixed.push({ line, title: c[0], amount: Math.abs(v), day: dayOf(c[2]), category: c[3] || c[0] });
    } else if (kind === 'budget') {
      const v = parseSigned((c[1] ?? '').replace(/€/g, ''));
      if (!c[0] || v === null || v < 0) { errors.push({ line, text: l, reason: 'Attendu : budget: catégorie ; montant' }); return; }
      plan.budgets.push({ line, category: c[0], amount: v });
    } else errors.push({ line, text: l, reason: `Type inconnu « ${m[1]} »` });
  });
  return { plan, errors };
}

// ───────────────────────── Consignes pour l'IA ─────────────────────────

export function promptTasks(categories: string[]) {
  return `Transforme ma liste ci-dessous au format d'import de mon app PlannerOS. Réponds uniquement avec le résultat, sans commentaire, dans un bloc de texte.

Format :
- une tâche par ligne, sans indentation ;
- ses étapes juste en dessous, indentées de 2 espaces et précédées de « - » ;
- options facultatives à la fin de la ligne de la tâche, après « | » : date (AAAA-MM-JJ ou JJ/MM), heure (14:00), durée (30min, 1h30), #catégorie, @file (pour une liste d'étapes à enchaîner dans le cockpit).
Catégories possibles : ${categories.join(', ')}.

Exemple :
Préparer le déménagement | #perso @file
  - Faire les cartons
  - Résilier la box
Appeler le dentiste | 24/12 14:00 30min #santé

Ma liste :
`;
}

export function promptMovements(categories: string[], accounts: string[]) {
  return `Transforme mes dépenses ci-dessous au format d'import de mon app PlannerOS. Réponds uniquement avec le résultat, sans commentaire, dans un bloc de texte.

Format : une opération par ligne, champs séparés par « ; » :
date (AAAA-MM-JJ) ; montant (négatif = dépense, positif = recette, virgule décimale) ; catégorie › sous-catégorie ; libellé ; compte ; options
Options possibles (séparées par des virgules) : fixe, avance (payé pour quelqu'un, à me faire rembourser), hors budget (dépense exceptionnelle).
Laisse le compte ou les options vides si tu ne sais pas.
Catégories possibles : ${categories.join(', ')}.
Comptes : ${accounts.join(', ') || 'aucun'}.

Exemple :
2026-12-03 ; -12,50 ; Restos › Livraison ; Uber Eats ; ; 
2026-12-05 ; -650 ; Logement ; Loyer ; ; fixe
2026-12-28 ; 1280 ; Salaire ; Salaire décembre ; ; fixe

Mes dépenses :
`;
}

export function promptPlan(categories: string[], month: string) {
  return `Transforme mon budget ci-dessous au format d'import de mon app PlannerOS. Réponds uniquement avec le résultat, sans commentaire, dans un bloc de texte.

Format, une ligne par élément :
mois: AAAA-MM
solde: montant sur mon compte courant au début du mois (facultatif)
recette: libellé ; montant ; le JJ (jour d'arrivée)
fixe: libellé ; montant ; le JJ ; catégorie
budget: catégorie ; montant variable prévu pour le mois
Catégories possibles : ${categories.join(', ')}.

Exemple :
mois: ${month}
solde: 1250
recette: Salaire ; 1280 ; le 28
fixe: Loyer ; 650 ; le 5 ; Logement
budget: Courses ; 250

Mon budget :
`;
}
