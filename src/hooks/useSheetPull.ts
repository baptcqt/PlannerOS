// Fermer une feuille en la tirant vers le bas depuis n'importe où, pas seulement par sa poignée : dès que le contenu est
// tout en haut, comme sur iPhone. Les zones qui gèrent elles-mêmes le doigt (touch-action: none) sont laissées tranquilles.
import { useEffect, useRef, type RefObject } from 'react';

const START = 8, CLOSE = 110, FLICK = 0.6;

export function useSheetPull(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const live = useRef({ open, onClose });
  useEffect(() => { live.current = { open, onClose }; });
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    let from: { x: number; y: number } | null = null, pulling = false, last = { y: 0, t: 0 }, speed = 0;
    const back = () => { el.style.transition = 'translate .32s cubic-bezier(.22,.9,.24,1)'; el.style.translate = '0 0'; };
    const free = (target: EventTarget | null) => {
      for (let n = target as HTMLElement | null; n && n !== el; n = n.parentElement) {
        const c = getComputedStyle(n);
        if (c.touchAction === 'none' || n.matches('input[type=range], [data-own-swipe]')) return false;
        if (/auto|scroll/.test(c.overflowY) && n.scrollTop > 0) return false;
      }
      return !!target && el.contains(target as Node);
    };
    const down = (e: TouchEvent) => {
      const t = e.touches[0];
      pulling = false; speed = 0;
      from = e.touches.length === 1 && free(e.target) ? { x: t.clientX, y: t.clientY } : null;
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const t = e.touches[0], dx = t.clientX - from.x, dy = t.clientY - from.y;
      if (!pulling) {
        if (Math.abs(dx) < START && Math.abs(dy) < START) return;
        // Vers le haut ou sur le côté : c'est un défilement, on n'y touche plus jusqu'au prochain geste
        if (dy < START || Math.abs(dx) > dy || !free(e.target) || !e.cancelable) { from = null; return; }
        pulling = true; from.y = t.clientY; last = { y: t.clientY, t: e.timeStamp };
        el.style.transition = 'none';
      }
      e.preventDefault();
      speed = 0.6 * ((t.clientY - last.y) / Math.max(1, e.timeStamp - last.t)) + 0.4 * speed;
      last = { y: t.clientY, t: e.timeStamp };
      el.style.translate = `0 ${Math.max(0, t.clientY - from.y)}px`;
    };
    const up = () => {
      if (!pulling || !from) { from = null; return; }
      const far = last.y - from.y;
      from = null; pulling = false;
      if (far < CLOSE && speed < FLICK) { back(); return; }
      live.current.onClose();
      // La feuille peut refuser de se fermer (« Quitter sans enregistrer ? ») : elle remonte
      window.setTimeout(() => { if (live.current.open) back(); }, 60);
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', up); };
  }, [open, ref]);
}
