// Bouton + : un toucher ajoute, un appui long ouvre la molette des onglets.
// Sans lever le pouce, l'angle choisit l'onglet ; relâcher y va. Relâcher sans avoir bougé laisse la molette ouverte
// (on touche alors l'onglet voulu). Tout ce qui bouge est calculé dans une seule boucle, sans rendu React par image.
import { useNotice } from '@/lib/notice';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { playTick } from '@/lib/audio';
import { BLOBS, createGlass, type Glass } from '@/lib/liquidGlass';
import type { TabId } from '@/types';
import { TABS } from './tabs';

const HOLD_MS = 240;
const FAB_R = 26, ITEM_R = 28, ACTIVE_R = 34;
const DEAD = 38;       // autour du bouton : aucun onglet
const PAD = 62;        // du centre du bouton au bord bas / droit du dessin
const SEEN_KEY = 'planneros:wheel-seen';
const N = TABS.length;
// Même ordre que l'ancienne barre : de gauche (à l'horizontale) vers le haut
const ANGLES = TABS.map((_, i) => Math.PI - (i * Math.PI) / 2 / (N - 1));

interface Spring { x: number; v: number }
const spring = (x = 0): Spring => ({ x, v: 0 });
function step(s: Spring, to: number, k: number, c: number, dt: number) {
  s.v += (k * (to - s.x) - c * s.v) * dt;
  s.x += s.v * dt;
}

export function NavWheel({ onTap, label }: { onTap: () => void; label: string }) {
  const noticed = useNotice(st => !!st.item);
  const accent = useAppStore(s => s.settings.accentColor);
  const english = useAppStore(s => s.settings.language === 'en');
  const sound = useAppStore(s => s.settings.soundEnabled);
  const activeTab = useAppStore(s => s.activeTab);
  const setActiveTab = useAppStore(s => s.setActiveTab);
  const { vibrateLight, vibrateMedium } = useHaptics();
  const reduced = useReducedMotion();

  const fabRef = useRef<HTMLButtonElement>(null);
  /** Le verre coloré du bouton : laisse la place au dessin liquide pendant la molette */
  const skinRef = useRef<HTMLSpanElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const icons = useRef<(HTMLElement | null)[]>([]);
  const names = useRef<(HTMLElement | null)[]>([]);
  const glass = useRef<Glass | null>(null);
  const [liquid, setLiquid] = useState(true);
  /** closed → open (doigt posé) → sticky (relâché, on touche un onglet) */
  const [mode, setMode] = useState<'closed' | 'open' | 'sticky'>('closed');
  const [hover, setHover] = useState<number | null>(null);
  const [pressed, setPressed] = useState(false);
  const [seen, setSeen] = useState(() => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } });

  // État de l'animation (hors React)
  const sim = useRef({
    raf: 0, last: 0, t: 0, open: false, active: -1, R: 172, finger: { x: 0, y: 0 }, size: 0,
    grow: ANGLES.map(() => spring()), radius: ANGLES.map(() => spring(6)), push: ANGLES.map(() => spring()),
    dx: spring(), dy: spring(), dr: spring(), fab: spring(FAB_R),
    blobs: new Float32Array(BLOBS * 3),
  });
  const press = useRef<{ id: number; timer: number; cx: number; cy: number; opened: boolean; left: boolean } | null>(null);
  const eatClick = useRef(false);
  const releasedAt = useRef(0);
  const tapped = useRef(false);
  /** Termine le geste en cours (sans effet s'il est déjà terminé) */
  const releaseRef = useRef<(cancelled: boolean) => void>(() => undefined);
  const tapRef = useRef(onTap);
  useEffect(() => { tapRef.current = onTap; });


  // Le dessin est préparé une fois, au calme : l'ouvrir ne coûte rien
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const make = () => { glass.current = createGlass(cv); setLiquid(!!glass.current); };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const id = ric ? ric(make) : window.setTimeout(make, 400);
    // iOS libère parfois le contexte en arrière-plan
    const onLost = (e: Event) => { e.preventDefault(); glass.current = null; };
    cv.addEventListener('webglcontextlost', onLost);
    cv.addEventListener('webglcontextrestored', make);
    return () => {
      if (!ric) window.clearTimeout(id);
      cancelAnimationFrame(sim.current.raf); // eslint-disable-line react-hooks/exhaustive-deps
      cv.removeEventListener('webglcontextlost', onLost);
      cv.removeEventListener('webglcontextrestored', make);
    };
  }, []);

  // iOS : sans bloquer le toucher lui-même, l'appui long sélectionnait la page (Copier / Chercher…) et coupait le geste.
  // Le clic n'arrive alors plus : le toucher simple est traité ici.
  useEffect(() => {
    const fab = fabRef.current;
    if (!fab) return;
    const start = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    // Filet de sécurité : iOS n'envoie pas toujours `pointerup`. Le toucher, lui, arrive toujours : il termine le geste s'il est resté en suspens.
    const end = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); releaseRef.current(e.type === 'touchcancel'); if (tapped.current) { tapped.current = false; tapRef.current(); } };
    fab.addEventListener('touchstart', start, { passive: false });
    fab.addEventListener('touchend', end, { passive: false });
    fab.addEventListener('touchcancel', end, { passive: false });
    return () => { fab.removeEventListener('touchstart', start); fab.removeEventListener('touchend', end); fab.removeEventListener('touchcancel', end); };
  }, []);

  const frame = useCallback((now: number) => {
    const s = sim.current;
    const dt = Math.min(0.032, s.last ? (now - s.last) / 1000 : 1 / 60); // écran figé un instant : on reprend sans saut
    s.last = now;
    s.t += dt;
    const c = s.size - PAD;
    const act = s.active;
    const n = Math.ceil(dt / 0.004);
    for (let q = 0; q < n; q++) {
      const h = dt / n;
      ANGLES.forEach((_, i) => {
        const on = s.open && s.t > Math.abs(i - (N - 1) / 2) * 0.014;
        step(s.grow[i], on ? 1 : 0, s.open ? 260 : 420, s.open ? 21 : 40, h);
        const near = act < 0 ? 0 : i === act ? 1 : Math.abs(i - act) === 1 ? -0.35 : 0;
        step(s.radius[i], !on ? 6 : i === act ? ACTIVE_R : ITEM_R, 340, 22, h);
        step(s.push[i], near, 300, 24, h);
      });
      // La goutte : aimantée par l'onglet visé, sinon elle suit le doigt, un peu en retenue
      let tx = c, ty = c, tr = 0;
      if (s.open && act >= 0) {
        const r = s.R * s.grow[act].x + 7 * s.push[act].x;
        tx = c + Math.cos(ANGLES[act]) * r; ty = c - Math.sin(ANGLES[act]) * r; tr = ACTIVE_R - 1;
      } else if (s.open) {
        const d = Math.hypot(s.finger.x, s.finger.y), f = d > 1 ? Math.min(d, 60) / d : 0;
        tx = c + s.finger.x * f; ty = c + s.finger.y * f; tr = 17;
      }
      step(s.dx, tx, 330, 25, h); step(s.dy, ty, 330, 25, h); step(s.dr, tr, 300, 26, h);
      step(s.fab, s.open ? (act >= 0 ? 21 : 26) : FAB_R, 300, 22, h);
    }

    const b = s.blobs;
    b[0] = c; b[1] = c; b[2] = s.fab.x;
    b[3] = s.dx.x; b[4] = s.dy.x; b[5] = Math.max(0, s.dr.x);
    let most = 0;
    ANGLES.forEach((a, i) => {
      const g = s.grow[i].x, r = s.R * g + 7 * s.push[i].x;
      const x = c + Math.cos(a) * r, y = c - Math.sin(a) * r;
      b[6 + i * 3] = x; b[7 + i * 3] = y; b[8 + i * 3] = Math.max(0, s.radius[i].x);
      most = Math.max(most, g);
      const vis = Math.max(0, Math.min(1, (g - 0.45) * 2.4));
      const el = icons.current[i], nm = names.current[i];
      if (el) { el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) scale(${(0.55 + 0.45 * g) * (s.radius[i].x / ITEM_R) ** 0.7})`; el.style.opacity = String(vis); }
      if (nm) {
        const lr = r + s.radius[i].x + 9, cx = Math.cos(a), sy = Math.sin(a);
        nm.style.transform = `translate3d(${c + cx * lr}px,${c - sy * lr}px,0) translate(${-50 + cx * 50}%,${-50 - sy * 50}%)`;
        nm.style.opacity = String(vis * (act < 0 || act === i ? 1 : 0.55));
      }
    });
    const dist = Math.hypot(s.dx.x - c, s.dy.x - c);
    glass.current?.draw({
      blobs: b, k: 8 + 9 * Math.min(1, most), // Filet : seulement une fois la goutte sortie du bouton (dedans, il y dessinait une cassure)
      neck: s.dr.x > 4 ? Math.max(0, 11 * (1 - dist / 128)) * Math.min(1, Math.max(0, (dist - 20) / 22)) : 0,
      light: (() => { const a = -Math.PI * 0.68 + (s.finger.x + s.finger.y) * 0.0016; return [Math.cos(a), Math.sin(a)]; })(),
      fade: s.open ? 1 : Math.min(1, most * 6),
    });
    if (!s.open && most < 0.02 && Math.abs(s.fab.x - FAB_R) < 0.4) {
      s.raf = 0;
      if (boxRef.current) boxRef.current.style.visibility = 'hidden';
      if (skinRef.current) skinRef.current.style.visibility = '';
      return;
    }
    s.raf = requestAnimationFrame(frame);
  }, []);

  const open = () => {
    const fab = fabRef.current, box = boxRef.current, s = sim.current;
    if (!fab || !box) return;
    const r = fab.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    s.R = Math.min(172, cx - ACTIVE_R - 12);
    const size = Math.ceil(s.R + ACTIVE_R + 22 + PAD);
    if (size !== s.size) { s.size = size; box.style.width = box.style.height = `${size}px`; glass.current?.resize(size, size); }
    glass.current?.accent(accent);
    box.style.left = `${cx - (size - PAD)}px`; box.style.top = `${cy - (size - PAD)}px`;
    box.style.visibility = 'visible';
    if (glass.current && skinRef.current) skinRef.current.style.visibility = 'hidden';
    s.open = true; s.active = -1; s.t = 0; s.last = 0; s.finger = { x: 0, y: 0 };
    s.dx = spring(size - PAD); s.dy = spring(size - PAD);
    if (!s.raf) s.raf = requestAnimationFrame(frame);
    setMode('open'); setHover(null);
    // iOS peint le bas de l'écran avec la couleur du document : on l'assombrit avec le reste
    document.documentElement.classList.add('wheel-open');
    window.getSelection()?.removeAllRanges();
    vibrateMedium();
    if (sound) playTick(0);
    if (!seen) { setSeen(true); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* privé */ } }
  };
  const close = useCallback(() => {
    const s = sim.current;
    s.open = false; s.active = -1; s.t = 0;
    document.documentElement.classList.remove('wheel-open');
    if (!s.raf) { s.last = 0; s.raf = requestAnimationFrame(frame); }
    setMode('closed'); setHover(null);
  }, [frame]);
  const go = (id: TabId) => {
    vibrateMedium();
    close();
    if (id !== activeTab) requestAnimationFrame(() => setActiveTab(id)); // la goutte se détend d'abord
  };
  const aim = (i: number) => {
    const s = sim.current;
    if (s.active === i) return;
    s.active = i;
    setHover(i < 0 ? null : i);
    if (i >= 0) { vibrateLight(); if (sound) playTick(i + 1); }
  };

  const onDown = (e: React.PointerEvent) => {
    if (!e.isPrimary || e.button !== 0) return;
    eatClick.current = false; tapped.current = false;
    if (mode === 'sticky') return;
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    setPressed(true);
    press.current = {
      id: e.pointerId, cx: r.left + r.width / 2, cy: r.top + r.height / 2, opened: false, left: false,
      timer: window.setTimeout(() => { if (press.current) { press.current.opened = true; open(); } }, HOLD_MS),
    };
  };
  const onMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || e.pointerId !== p.id) return;
    const x = e.clientX - p.cx, y = e.clientY - p.cy, d = Math.hypot(x, y);
    // Geste franc vers le haut ou la gauche : pas besoin d'attendre
    if (!p.opened) { if (d < 44) return; window.clearTimeout(p.timer); p.opened = true; open(); }
    const s = sim.current;
    s.finger = { x, y };
    if (d < DEAD) { aim(-1); return; }
    p.left = true;
    const a = Math.atan2(-y, x); // −π…π, 0 à droite
    const deg = a < -Math.PI / 2 ? a + 2 * Math.PI : a;
    if (deg < 0.7 || deg > 3.9) { aim(-1); return; } // vers le bas ou la droite : annuler
    let best = 0, gap = 9;
    ANGLES.forEach((t, i) => { const g = Math.abs(t - deg) - (i === s.active ? 0.06 : 0); if (g < gap) { gap = g; best = i; } }); // léger maintien : pas de clignotement
    aim(best);
  };
  const release = (cancelled: boolean) => {
    const p = press.current;
    if (!p) return;
    press.current = null;
    window.clearTimeout(p.timer);
    setPressed(false);
    if (!p.opened) { tapped.current = !cancelled; return; } // simple toucher : touchend (doigt) ou clic (souris, clavier)
    eatClick.current = true;
    const i = sim.current.active;
    if (cancelled) close();
    else if (i >= 0) go(TABS[i].id);
    else if (p.left) close();
    else { releasedAt.current = Date.now(); setMode('sticky'); }
  };
  const onUp = (e: React.PointerEvent) => { if (press.current?.id === e.pointerId) release(e.type === 'pointercancel'); };

  // Menu resté ouvert : on lit le doigt directement (position), sans attendre un clic du navigateur.
  // Toucher un onglet (ou son nom) y va, toucher la croix ou ailleurs ferme ; on peut aussi glisser d'un onglet à l'autre.
  const fresh = useRef(false);
  const touchRef = useRef<(e: TouchEvent) => void>(() => undefined);
  const onScreenTouch = (e: TouchEvent) => {
    // Le doigt qui a ouvert le menu (encore posé, ou en train de se lever) ne compte pas : il faut un nouveau toucher
    if (press.current) return;
    if (e.type === 'touchstart') fresh.current = true; else if (!fresh.current) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    const fab = fabRef.current;
    if (e.type === 'touchcancel' || !fab) { close(); return; }
    if (e.type === 'touchend') { const i = sim.current.active; if (i >= 0) go(TABS[i].id); else close(); return; }
    const f = fab.getBoundingClientRect(), t = e.touches[0];
    const x = t.clientX - f.left - f.width / 2, y = t.clientY - f.top - f.height / 2, d = Math.hypot(x, y), R = sim.current.R;
    const a = Math.atan2(-y, x), deg = a < -Math.PI / 2 ? a + 2 * Math.PI : a;
    aim(d < R - 46 || d > R + 84 ? -1 : ANGLES.findIndex(v => Math.abs(v - deg) < 0.2));
  };
  useEffect(() => { releaseRef.current = release; touchRef.current = onScreenTouch; });
  useEffect(() => {
    if (mode === 'closed') { fresh.current = false; return; }
    const on = (e: TouchEvent) => touchRef.current(e);
    const types = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const;
    types.forEach(t => document.addEventListener(t, on, { capture: true, passive: false }));
    const away = () => { if (document.visibilityState === 'hidden') { press.current = null; setPressed(false); close(); } };
    document.addEventListener('visibilitychange', away);
    return () => { types.forEach(t => document.removeEventListener(t, on, { capture: true })); document.removeEventListener('visibilitychange', away); };
  }, [mode, close]);

  useEffect(() => {
    if (mode !== 'sticky') return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [mode, close]);

  const shown = mode !== 'closed';
  const name = (i: number) => (english ? TABS[i].labelEn : TABS[i].labelFr);
  return (
    <>
      <button ref={fabRef} type="button" aria-label={shown ? 'Fermer la molette' : label}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onContextMenu={e => e.preventDefault()}
        onClick={() => {
          if (eatClick.current) { eatClick.current = false; return; }
          if (mode === 'sticky') close(); else onTap();
        }}
        className={`pointer-events-auto relative flex h-[52px] w-[52px] flex-shrink-0 select-none items-center justify-center rounded-full ${shown ? 'z-[2]' : ''}`}
        style={{
          touchAction: 'none', WebkitTouchCallout: 'none',
          transform: shown ? 'none' : pressed ? 'scale(1.1)' : 'none', transition: `transform ${pressed ? `${HOLD_MS}ms` : '220ms'} cubic-bezier(.3,1.5,.5,1)`,
        }}>
        <span ref={skinRef} className="glass glass-accent !absolute inset-0 rounded-full" />
        <Plus size={26} strokeWidth={2.5} className="relative text-[color:var(--on-accent)] transition-transform duration-300" style={{ transform: shown ? 'rotate(135deg) scale(.72)' : undefined }} />
      </button>
      {/* Tant que la molette n'a jamais servi ; s'efface devant une notification, à la même place */}
      {!seen && !shown && !noticed && (
        <span className="wheel-tip pointer-events-none absolute bottom-[62px] right-6 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold shadow-xl" style={{ backgroundColor: 'var(--nav-pill-bg)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}>
          Reste appuyé pour changer d'onglet
        </span>
      )}
      {createPortal(
        <div className="rail:hidden">
          <div aria-hidden /* le clic du doigt qui se relève peut tomber ici */ onClick={() => { if (mode === 'sticky' && Date.now() - releasedAt.current > 350) close(); }} className="fixed inset-0 z-[38]"
            style={{ backgroundColor: 'rgba(0,0,0,.5)', backdropFilter: 'blur(14px) saturate(1.3)', WebkitBackdropFilter: 'blur(14px) saturate(1.3)', opacity: shown ? 1 : 0, pointerEvents: shown ? 'auto' : 'none', transition: `opacity ${shown ? '.24s' : '.2s'} ease-out` }} />
          <div ref={boxRef} data-wheel={mode} className="pointer-events-none fixed z-[39]" style={{ visibility: 'hidden' }} role={mode === 'sticky' ? 'menu' : undefined} aria-hidden={mode !== 'sticky' || undefined}>
            <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
            {/* Au centre : relâcher ici (ou toucher) ferme */}
            <span aria-hidden className="absolute flex h-10 w-10 items-center justify-center" style={{ right: PAD - 20, bottom: PAD - 20, color: 'var(--on-accent)', opacity: shown && hover === null ? 1 : 0, transform: shown && hover === null ? 'none' : 'scale(.5) rotate(-90deg)', transition: 'opacity .16s, transform .24s cubic-bezier(.3,1.5,.5,1)' }}><X size={22} strokeWidth={2.6} /></span>
            {TABS.map((tab, i) => {
              const Icon = tab.icon, on = hover === i, here = activeTab === tab.id;
              return (
                <div key={tab.id}>
                  <button ref={el => { icons.current[i] = el; }} type="button" role="menuitem" tabIndex={mode === 'sticky' ? 0 : -1} aria-label={name(i)} aria-current={here ? 'page' : undefined}
                    onClick={() => { aim(i); go(tab.id); }}
                    className={`absolute left-0 top-0 flex h-14 w-14 items-center justify-center rounded-full ${mode === 'sticky' ? 'pointer-events-auto' : ''}`}
                    style={{
                      color: on ? 'var(--on-accent)' : '#fff', transition: 'color .16s', opacity: 0,
                      // Sans WebGL : bulles de verre simples
                      ...(liquid ? {} : { backgroundColor: on ? accent : 'rgba(255,255,255,.18)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.3)' }),
                    }}>
                    <Icon size={24} strokeWidth={on ? 2.4 : 2} />
                    {here && <span className="absolute bottom-[7px] h-1 w-1 rounded-full" style={{ backgroundColor: 'currentColor' }} />}
                  </button>
                  <span ref={el => { names.current[i] = el; }} aria-hidden className="absolute left-0 top-0 whitespace-nowrap text-[13px] font-semibold text-white" style={{ opacity: 0 }}>
                    <span className="block" style={{ transform: on && !reduced ? 'scale(1.28)' : 'none', transformOrigin: i === 0 ? '100% 50%' : i === N - 1 ? '50% 100%' : '100% 100%', transition: 'transform .22s cubic-bezier(.3,1.6,.5,1)' }}>{name(i)}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>, document.body)}
      {/* Lecteurs d'écran et clavier : les onglets restent accessibles sans la molette */}
      <nav aria-label="Navigation principale" className="sr-only pointer-events-auto rail:hidden">
        {TABS.map((tab, i) => <button key={tab.id} type="button" aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => setActiveTab(tab.id)}>{name(i)}</button>)}
      </nav>
    </>
  );
}
