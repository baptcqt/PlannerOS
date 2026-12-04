// Modèle de données du Budget. On ne stocke que des faits ; tout le reste se recalcule.

export type MovementType = 'expense' | 'income' | 'transfer';

export interface Movement {
  id: string;
  type: MovementType;
  /** Montant positif en euros */
  amount: number;
  /** AAAA-MM-JJ */
  date: string;
  categoryId: string | null;
  subcategory?: string | null;
  title?: string;
  /** Dépense ou recette fixe (loyer, abonnement, salaire…) */
  fixed?: boolean;
  /** Payé pour quelqu'un, à me faire rembourser : hors budget */
  advance?: boolean;
  /** Recette qui rembourse une avance (id du mouvement avancé) */
  reimburses?: string;
  /** Grosse dépense exceptionnelle : prise sur le bonus puis l'épargne, pas sur le budget du jour */
  offBudget?: boolean;
  /** Carte utilisée (id), ou null pour virement / prélèvement / espèces */
  cardId?: string | null;
  source?: 'manual' | 'applepay' | 'bank';
  createdAt: number;
}

export interface Category {
  id: string;
  kind: 'expense' | 'income';
  name: string;
  icon: string;
  color: string;
  subcategories: string[];
  hidden?: boolean;
  /** Plafond strict mensuel (alerte dès 80 %) */
  cap?: number | null;
}

export interface Card {
  id: string;
  name: string;
  deferred: boolean;
  /** Jour du débit pour une carte à débit différé (1-31), ou 'last' = dernier jour du mois */
  debitDay?: number | 'last';
}

/** Élément synchronisé : la version la plus récente gagne */
export interface SyncItem<T = unknown> { updatedAt: number; deleted?: boolean; data?: T }

/** Ligne prévue du plan (recette ou dépense fixe), qui revient à un jour du mois */
export interface PlanLine {
  id: string;
  categoryId: string;
  title?: string;
  amount: number;
  /** Jour du mois (1-31) ; au-delà de la fin du mois → dernier jour */
  day?: number;
  /** Ligne annuelle : seulement ce mois-là (1-12). Absent = chaque mois */
  month?: number;
}

/** Plan d'un mois (clé `plan:AAAA-MM`) */
export interface MonthPlan {
  month: string;
  /** Jour du solde saisi (AAAA-MM-JJ) : tout ce qui est daté avant est déjà dans ce solde */
  startDate?: string;
  /** Explication de l'écart entre le solde prévu par l'app et le solde réel (rapprochement) */
  gapNote?: string;
  /** Solde prévu par l'app au moment du rapprochement */
  expectedBalance?: number;
  /** Solde du compte au jour de départ */
  startBalance: number;
  /** Encours total des cartes à débit différé au départ (id de carte → montant) */
  cardOutstanding: Record<string, number>;
  /** Dont prochain débit (ce que la banque prélèvera au prochain jour de débit) */
  cardNextDebit?: Record<string, number>;
  incomes: PlanLine[];
  fixed: PlanLine[];
  /** Budget variable par catégorie de dépense */
  budgets: Record<string, number>;
  /** Catégories à plafond strict (alerte dès 80 %) */
  strict: string[];
  /** Découvert autorisé (facultatif) */
  overdraft?: number;
  validatedAt: number;
}
