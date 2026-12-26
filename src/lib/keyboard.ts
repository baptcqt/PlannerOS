// iOS n'ouvre le clavier que si le champ prend le focus pendant le toucher lui-même.
// Quand le champ n'existe pas encore (feuille qui s'ouvre), on donne le focus tout de suite
// à un champ invisible : le clavier s'ouvre, puis il passe au vrai champ quand celui-ci arrive.
export function primeKeyboard(inputMode: 'decimal' | 'text' = 'decimal') {
  if (typeof document === 'undefined') return;
  const proxy = document.createElement('input');
  proxy.setAttribute('inputmode', inputMode);
  proxy.setAttribute('aria-hidden', 'true');
  proxy.tabIndex = -1;
  // 16 px : sinon iOS zoome la page ; hors de l'écran mais « visible » pour iOS
  Object.assign(proxy.style, { position: 'fixed', top: '0', left: '0', width: '1px', height: '1px', opacity: '0', fontSize: '16px', border: '0', padding: '0' });
  document.body.appendChild(proxy);
  proxy.focus({ preventScroll: true });
  const cleanup = () => proxy.remove();
  proxy.addEventListener('blur', cleanup, { once: true });
  setTimeout(cleanup, 2000);
}

// ─────────────────────────────────────────────────────────────────────────────
// Clavier ouvert : la page ne bouge jamais, dans toute l'app (installé une fois, dans main.tsx).
// - iOS remonte la page pour montrer le champ touché, sauf s'il est transparent au moment du focus : on le rend
//   transparent le temps d'une image. S'il pousse quand même la page (frappe, bug d'iOS 26), on la remet en place.
// - `--kb` (hauteur du clavier) laisse la place en bas des feuilles, dont le haut ne bouge pas ; `--kb-page` fait
//   pareil pour un champ posé directement sur une page.
// - Un champ caché derrière le clavier est amené en vue en faisant défiler sa liste, et elle seule.

const NOT_TEXT = new Set(['checkbox', 'radio', 'range', 'color', 'file', 'image', 'button', 'submit', 'reset', 'hidden']);
const isField = (el: unknown): el is HTMLElement =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NOT_TEXT.has(el.type)) || (el instanceof HTMLElement && el.isContentEditable);
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const MARGIN = 14;

export function installKeyboardGuard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  let open = false;

  /** Remet en place la page et tout ce qu'un focus a pu décaler (les conteneurs « overflow: hidden » défilent quand même) */
  const steady = () => {
    if (window.scrollY || (open && vv.offsetTop > 0)) window.scrollTo(0, 0);
    for (let n = document.activeElement?.parentElement; n && n !== document.body; n = n.parentElement) {
      if (n.scrollTop && getComputedStyle(n).overflowY === 'hidden') n.scrollTop = 0;
    }
  };
  const scroller = (el: Element | null) => {
    let n = el?.parentElement ?? null;
    while (n && !(/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1)) n = n.parentElement;
    return n;
  };
  const reveal = () => {
    const el = document.activeElement;
    if (!isField(el)) return;
    steady();
    const box = scroller(el);
    if (!box) return;
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    const top = b.top + MARGIN, bottom = Math.min(b.bottom, vv.height) - MARGIN;
    // Le moins possible : rien si le champ se voit déjà
    const by = r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : r.top < top ? r.top - top : 0;
    if (Math.abs(by) > 1) box.scrollBy({ top: by, behavior: 'smooth' });
  };

  const update = () => {
    if (vv.scale > 1.05) return; // page agrandie à deux doigts
    const kb = Math.round(window.innerHeight - vv.height);
    const now = kb > 80 && isField(document.activeElement);
    const size = now ? `${kb}px` : '0px';
    if (root.style.getPropertyValue('--kb') !== size) {
      root.style.setProperty('--kb', size);
      root.style.setProperty('--kb-page', now && document.activeElement?.closest('main') ? size : '0px');
    }
    if (now && !open) requestAnimationFrame(() => requestAnimationFrame(reveal));
    open = now;
    steady();
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  window.addEventListener('scroll', steady, { passive: true });

  const ios = isIOS();
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (!isField(el)) return;
    if (ios && el.style.opacity !== '0') {
      const { opacity, transition } = el.style;
      el.style.transition = 'none';
      el.style.opacity = '0';
      setTimeout(() => { el.style.opacity = opacity; el.style.transition = transition; }, 0);
    }
    requestAnimationFrame(() => { steady(); if (open) { update(); reveal(); } });
  }, true);
  // Clavier refermé : iOS 26 oublie parfois de redescendre la page
  document.addEventListener('focusout', () => [60, 350].forEach(ms => setTimeout(() => { if (!isField(document.activeElement)) { update(); window.scrollTo(0, 0); } }, ms)));

  // Un focus donné par le code (champ ouvert avec sa feuille) ne fait rien défiler non plus
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (this: HTMLElement, o?: FocusOptions) { focus.call(this, isField(this) ? { preventScroll: true, ...o } : o); };

  // Clavier ouvert, glisser hors d'une liste ferait bouger toute la page : on l'empêche
  let y0 = 0, x0 = 0;
  document.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; }, { passive: true, capture: true });
  document.addEventListener('touchmove', e => {
    if (!open || !e.cancelable || e.touches.length > 1 || !(e.target instanceof Element)) return;
    const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
    if (Math.abs(dx) > Math.abs(dy) || (e.target instanceof HTMLInputElement && e.target.type === 'range')) return;
    const box = scroller(e.target);
    if (!box || (dy > 0 ? box.scrollTop <= 0 : box.scrollTop + box.clientHeight >= box.scrollHeight - 1)) e.preventDefault();
  }, { passive: false });
}
