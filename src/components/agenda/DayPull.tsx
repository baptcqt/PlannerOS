// Tirer la ligne de temps au-delà de son bout : on traverse la nuit et on arrive au jour suivant (ou précédent, par le haut).
// - Le geste doit commencer alors que la liste est déjà au bout et immobile : un défilement rapide ne change jamais de jour.
// - La liste résiste (élastique) ; il faut tirer franchement, sans être un simple coup de doigt.
// - Relâcher au bon moment joue un seul mouvement continu : fin du jour, nuit, début de l'autre jour.
// - Partir de « Toute la journée » vers le bas ne change pas de jour : ça baisse la feuille (calendrier).
// Tout est écrit directement dans le style pendant le geste, sans rendu React.
import { useEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Moon } from 'lucide-react';
import { useSelection } from '@/lib/selection';
import { TL_RAIL_X } from './timeline';

const LOCK_PX = 8;
const ARM = 130;        // px tirés au doigt
const MIN_MS = 260;     // plus court : un coup de doigt, pas une intention
const STILL_MS = 350;   // la liste doit être arrêtée depuis ce temps
const NIGHT = 250;      // hauteur de la nuit (voir .night)
const FILM = { duration: 950, easing: 'cubic-bezier(.55,.04,.14,1)' };
const stretch = (d: number) => 190 * (1 - Math.exp(-d / 170));
const STARS = [[22, 12, 2], [38, 40, 1.5], [52, 8, 2.5], [61, 58, 1.5], [70, 26, 2], [79, 70, 2], [86, 16, 1.5], [93, 46, 2.5], [6, 62, 1.5], [45, 82, 2], [11, 30, 2]];

export interface SheetDrag { start: (y: number, t: number) => void; move: (y: number, t: number) => void; end: () => void }

export function DayPull({ scrollerRef, contentRef, onDay, sheet, onFilm, onArmed, labels }: {
  scrollerRef: RefObject<HTMLElement | null>;
  contentRef: RefObject<HTMLElement | null>;
  onDay: (dir: 1 | -1) => void;
  /** iPhone : la feuille des tâches se baisse aussi depuis « Toute la journée » */
  sheet: SheetDrag | null;
  /** Le passage d'un jour à l'autre commence / finit */
  onFilm: (on: boolean) => void;
  onArmed: () => void;
  labels: { next: string; prev: string };
}) {
  const nightRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const live = useRef({ onDay, sheet, onFilm, onArmed, labels });
  useEffect(() => { live.current = { onDay, sheet, onFilm, onArmed, labels }; });

  useEffect(() => {
    const sc = scrollerRef.current, night = nightRef.current, ghost = ghostRef.current;
    if (!sc || !night || !ghost) return;
    let mode: 'idle' | 'pending' | 'pull' | 'sheet' = 'idle';
    let dir: 1 | -1 = 1, x0 = 0, y0 = 0, t0 = 0, d = 0, shift = 0, armed = false, zone = false, atTop = false, atEnd = false, lastScroll = 0;
    let edge = 0;                 // où s'arrête (ou commence) la ligne, liste au repos
    let film: Animation[] = [], back = 0;

    const y = (el: Element) => el.getBoundingClientRect().top - sc.parentElement!.getBoundingClientRect().top;
    /** Bout de la ligne : le début de son estompage, sinon la fin du contenu */
    const endOf = () => {
      const tail = sc.querySelector('[data-tl-tail]');
      if (tail) return y(tail);
      const c = contentRef.current!;
      return y(c) + c.offsetHeight;
    };
    const paint = (animate: boolean) => {
      sc.style.transition = night.style.transition = animate ? 'transform .5s cubic-bezier(.2,1.25,.35,1), opacity .3s' : 'none';
      sc.style.transform = shift ? `translate3d(0,${shift}px,0)` : '';
      night.style.transform = `translate3d(0,${shift}px,0)`;
    };
    const setNight = () => {
      const p = Math.min(1, d / ARM);
      night.style.setProperty('--p', p.toFixed(3));
      night.style.opacity = d > 0 ? '1' : '0';
      night.dataset.armed = armed ? '1' : '0';
    };
    const place = () => {
      edge = dir > 0 ? endOf() : y(contentRef.current!);
      night.style.top = `${dir > 0 ? edge : edge - NIGHT}px`;
      // La lune se tient dans la partie que le doigt découvre
      const orb = dir > 0 ? 62 : NIGHT - 66;
      night.style.setProperty('--orb', `${orb}px`);
      if (labelRef.current) labelRef.current.textContent = dir > 0 ? live.current.labels.next : live.current.labels.prev;
    };
    const clean = () => {
      ghost.replaceChildren();
      night.style.opacity = '0'; night.style.transform = ''; night.dataset.armed = '0';
      sc.style.transition = sc.style.transform = '';
    };
    const stopFilm = () => { if (!film.length) return; film.forEach(a => a.cancel()); film = []; clean(); live.current.onFilm(false); };

    const pass = () => {
      const c = contentRef.current!;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) { shift = 0; clean(); live.current.onDay(dir); sc.scrollTop = dir > 0 ? 0 : sc.scrollHeight; return; }
      const from = shift, start = (dir > 0 ? edge : edge - NIGHT) + from;
      // Copie figée du jour qu'on quitte, puis le nouveau jour prend sa place dans la liste
      const copy = c.cloneNode(true) as HTMLElement;
      copy.style.cssText += `;position:absolute;left:0;right:0;top:${y(c)}px`;
      ghost.replaceChildren(copy);
      live.current.onFilm(true);
      flushSync(() => live.current.onDay(dir));
      sc.style.transition = 'none'; sc.style.transform = '';
      sc.scrollTop = dir > 0 ? 0 : sc.scrollHeight;
      const travel = dir > 0 ? start + NIGHT - y(contentRef.current!) : start - endOf();
      night.style.transition = 'none';
      night.style.setProperty('--p', '1'); night.dataset.armed = '1';
      const go = (el: HTMLElement, a: number, b: number) => el.animate([{ transform: `translate3d(0,${a}px,0)` }, { transform: `translate3d(0,${b}px,0)` }], { ...FILM, fill: 'both' });
      film = [go(sc, travel, 0), go(ghost, 0, -travel), go(night, from, from - travel)];
      const mine = film;
      film[0].onfinish = () => { if (film === mine) stopFilm(); };
      shift = 0;
    };

    const onScroll = () => { lastScroll = performance.now(); };
    const onStart = (e: TouchEvent) => {
      if (mode === 'sheet') live.current.sheet?.end();
      mode = 'idle';
      if (film.length) stopFilm();
      if (e.touches.length !== 1 || useSelection.getState().on) return;
      atTop = sc.scrollTop <= 1;
      atEnd = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2;
      if ((!atTop && !atEnd) || performance.now() - lastScroll < STILL_MS) return;
      window.clearTimeout(back);
      zone = !!(e.target as HTMLElement).closest('[data-allday]');
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = performance.now(); d = 0; armed = false;
      mode = 'pending';
    };
    const onMove = (e: TouchEvent) => {
      if (mode === 'idle') return;
      const t = e.touches[0], mx = t.clientX - x0, my = t.clientY - y0;
      if (mode === 'pending') {
        if (Math.abs(mx) < LOCK_PX && Math.abs(my) < LOCK_PX) return;
        if (Math.abs(mx) >= Math.abs(my) || useSelection.getState().on) { mode = 'idle'; return; }
        dir = my < 0 ? 1 : -1;
        if (dir > 0 ? !atEnd : !atTop) { mode = 'idle'; return; }
        if (dir < 0 && zone) {
          if (!live.current.sheet) { mode = 'idle'; return; }
          mode = 'sheet';
          live.current.sheet.start(t.clientY, e.timeStamp);
        } else {
          mode = 'pull';
          sc.style.transition = 'none'; sc.style.transform = ''; shift = 0;
          place();
        }
      }
      if (e.cancelable) e.preventDefault();
      if (mode === 'sheet') { live.current.sheet?.move(t.clientY, e.timeStamp); return; }
      d = Math.max(0, -dir * my - LOCK_PX);
      shift = -dir * stretch(d);
      const now = d >= ARM && performance.now() - t0 > MIN_MS;
      if (now !== armed) { armed = now; if (armed) live.current.onArmed(); }
      paint(false); setNight();
    };
    const onEnd = (e: TouchEvent) => {
      const m = mode;
      mode = 'idle';
      if (m === 'sheet') { live.current.sheet?.end(); return; }
      if (m !== 'pull') return;
      if (armed && e.type === 'touchend') { pass(); return; }
      shift = 0; d = 0; armed = false;
      paint(true); setNight();
      back = window.setTimeout(clean, 520);
    };
    sc.addEventListener('scroll', onScroll, { passive: true });
    sc.addEventListener('touchstart', onStart, { passive: true });
    sc.addEventListener('touchmove', onMove, { passive: false });
    sc.addEventListener('touchend', onEnd);
    sc.addEventListener('touchcancel', onEnd);
    return () => {
      window.clearTimeout(back);
      film.forEach(a => a.cancel());
      sc.removeEventListener('scroll', onScroll);
      sc.removeEventListener('touchstart', onStart);
      sc.removeEventListener('touchmove', onMove);
      sc.removeEventListener('touchend', onEnd);
      sc.removeEventListener('touchcancel', onEnd);
    };
  }, [scrollerRef, contentRef]);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-[6] overflow-hidden" data-day-pull>
      <div ref={ghostRef} className="absolute inset-0" />
      <div ref={nightRef} className="night">
        <div className="night-sky" />
        <div className="night-stars">{STARS.map(([l, t, s], i) => <i key={i} style={{ left: `${l}%`, top: `${t}%`, width: s, height: s, animationDelay: `${-i * 0.37}s` }} />)}</div>
        <div className="night-line" style={{ left: TL_RAIL_X - 1 }} />
        <div className="night-orb" style={{ left: TL_RAIL_X - 20, top: 'calc(var(--orb, 62px) - 20px)' }}><Moon size={19} fill="currentColor" strokeWidth={1.5} /></div>
        <span ref={labelRef} className="night-label" style={{ left: TL_RAIL_X + 34, top: 'calc(var(--orb, 62px) - 11px)' }} />
      </div>
    </div>
  );
}
