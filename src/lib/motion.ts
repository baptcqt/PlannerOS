// Durées et courbes d'animation communes (audit ui-ux-pro-max : des jetons partagés plutôt qu'une valeur par écran)
/** secondes (framer-motion) */
export const DUR = { fast: 0.18, base: 0.25, sheet: 0.35 } as const;
/** courbe « sortie douce » commune (feuilles, piste, panneaux) */
export const EASE_OUT = [0.22, 0.9, 0.24, 1] as const;
export const EASE_OUT_CSS = 'cubic-bezier(.22,.9,.24,1)';
