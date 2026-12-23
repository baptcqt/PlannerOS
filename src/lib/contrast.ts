// Contraste des couleurs (WCAG) : texte lisible sur une couleur vive, et variante « encre » d'une couleur
// pour l'écrire sur le fond de l'app (audit ui-ux-pro-max : 4,5:1 pour le texte, 3:1 pour les icônes).

const rgbOf = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6);
  return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16) || 0) as [number, number, number];
};
const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = (hex: string) => { const [r, g, b] = rgbOf(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/** Texte (ou icône) posé sur cette couleur : blanc si lisible, sinon presque noir */
export function onColor(bg: string): string {
  return contrast('#FFFFFF', bg) >= 3.2 ? '#FFFFFF' : '#111111';
}

const mix = (hex: string, to: [number, number, number], t: number) =>
  `#${rgbOf(hex).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;

/** La couleur, foncée (fond clair) ou éclaircie (fond sombre) juste assez pour être lisible en texte sur ce fond */
export function inkOn(color: string, bg: string, min = 4.5): string {
  if (contrast(color, bg) >= min) return color;
  const toward: [number, number, number] = luminance(bg) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  for (let t = 0.05; t <= 1; t += 0.05) { const c = mix(color, toward, t); if (contrast(c, bg) >= min) return c; }
  return luminance(bg) > 0.5 ? '#000000' : '#FFFFFF';
}

/** Couleur d'une tâche ou catégorie écrite en texte sur le fond de l'app (thème courant) */
export function ink(color: string): string {
  if (!/^#[0-9a-f]{6}/i.test(color)) return color;
  const light = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light';
  return inkOn(color, light ? '#D8D8DC' : '#3A3A3C');
}
