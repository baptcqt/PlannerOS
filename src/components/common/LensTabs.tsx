// Barre de pages en verre, à la façon d'iOS 26 : la pastille de la page choisie devient une loupe de verre sous le doigt.
// On la fait glisser d'une page à l'autre ; relâcher ouvre celle qui est dessous. Un simple toucher marche aussi.
//
// La loupe contient une copie des icônes, posée exactement sur les vraies, puis l'ensemble est agrandi : c'est ce qui donne
// le grossissement. Les vraies icônes sont découpées à cet endroit pour ne pas se voir à travers.
import { useEffect, useRef } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform, useVelocity } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import { useHaptics } from '@/hooks/useHaptics';

const TAB = 56, PAD = 4, H = 52, LENS_H = 44;
/** Agrandissement sous le doigt */
const ZOOM = 0.42;

export function LensTabs<T extends string>({ items, value, onChange }: { items: [T, string, LucideIcon][]; value: T; onChange: (v: T) => void }) {
  const { vibrateLight } = useHaptics();
  const still = useReducedMotion();
  const bar = useRef<HTMLDivElement>(null);
  const width = items.length * TAB + 2 * PAD;
  const centre = (i: number) => PAD + TAB * (i + 0.5);
  const index = Math.max(0, items.findIndex(x => x[0] === value));
  const now = useRef(index);
  useEffect(() => { now.current = index; });
  const press = useRef<{ id: number; over: number } | null>(null);

  // Centre de la loupe, et à quel point elle est sortie (0 : pastille posée, 1 : loupe)
  const goal = useMotionValue(centre(index)), out = useMotionValue(0);
  const x = useSpring(goal, { stiffness: 480, damping: 34, mass: 0.7 });
  const up = useSpring(out, { stiffness: 420, damping: 22, mass: 0.7 });
  const speed = useVelocity(x);
  // Comme une goutte : plus elle va vite, plus elle s'étire dans le sens du mouvement
  const stretch = useTransform([speed, up], ([v, u]: number[]) => Math.min(0.22, Math.abs(v) / 5200) * Math.max(0, u));
  const sx = useTransform([up, stretch], ([u, s]: number[]) => (1 + ZOOM * u) * (1 + s));
  const sy = useTransform([up, stretch], ([u, s]: number[]) => (1 + ZOOM * u) * (1 - s * 0.6));
  const left = useTransform(x, v => v - TAB / 2);
  const inner = useTransform(x, v => TAB / 2 - v);
  const rim = useTransform(up, u => Math.max(0, Math.min(1, u)));
  const hole = useTransform([x, sx, sy], ([c, a, b]: number[]) => {
    const w = (TAB * a) / 2, h = (LENS_H * b) / 2, r = Math.min(w, h), y = H / 2;
    return `path(evenodd, "M-40 -40H${width + 40}V${H + 40}H-40Z M${c - w + r} ${y - h}H${c + w - r}A${r} ${r} 0 0 1 ${c + w - r} ${y + h}H${c - w + r}A${r} ${r} 0 0 1 ${c - w + r} ${y - h}Z")`;
  });

  useEffect(() => { if (!press.current) { if (still) x.jump(centre(index)); goal.set(centre(index)); } }, [index, still]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = (clientX: number) => {
    const box = bar.current!.getBoundingClientRect();
    const px = Math.max(centre(0), Math.min(centre(items.length - 1), clientX - box.left));
    return { px, i: Math.round((px - centre(0)) / TAB) };
  };
  const end = (e: React.PointerEvent, keep: boolean) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    out.set(0);
    const i = keep ? p.over : index;
    goal.set(centre(i));
    if (i === index) return;
    onChange(items[i][0]);
    // La page peut ne pas changer (une séance en cours s'ouvre par-dessus) : la loupe retourne à sa place
    window.setTimeout(() => { if (!press.current) goal.set(centre(now.current)); }, 400);
  };
  const icons = (real: boolean) => items.map(([id, label, Icon], i) => {
    const look = { left: PAD + TAB * i, width: TAB, color: 'var(--text-primary)' };
    return real ? (
      <button key={id} type="button" aria-label={label} aria-current={value === id ? 'page' : undefined} onClick={e => { if (!e.detail) onChange(id); /* clavier et lecteur d'écran ; le doigt est suivi plus haut */ }}
        className="absolute inset-y-0 flex items-center justify-center rounded-full" style={look}><Icon size={23} strokeWidth={1.9} /></button>
    ) : <span key={id} className="absolute inset-y-0 flex items-center justify-center" style={look}><Icon size={23} strokeWidth={1.9} /></span>;
  });

  return (
    <div ref={bar} className="pointer-events-auto relative flex-shrink-0 select-none" style={{ width, height: H, touchAction: 'none', WebkitTouchCallout: 'none' }}
      onPointerDown={e => {
        if (press.current || (e.pointerType === 'mouse' && e.button)) return;
        const { px, i } = at(e.clientX);
        press.current = { id: e.pointerId, over: i };
        bar.current!.setPointerCapture(e.pointerId);
        vibrateLight(); goal.set(px); if (!still) out.set(1);
      }}
      onPointerMove={e => {
        const p = press.current;
        if (!p || p.id !== e.pointerId) return;
        const { px, i } = at(e.clientX);
        goal.set(px);
        if (i !== p.over) { p.over = i; vibrateLight(); }
      }}
      onPointerUp={e => end(e, true)} onPointerCancel={e => end(e, false)}>
      <div className="glass h-full w-full rounded-full" />
      <motion.div className="absolute inset-0" style={{ clipPath: hole }}>{icons(true)}</motion.div>
      <motion.div aria-hidden className="pointer-events-none absolute overflow-hidden rounded-full" style={{ top: (H - LENS_H) / 2, width: TAB, height: LENS_H, x: left, scaleX: sx, scaleY: sy, backgroundColor: 'var(--glass-on)' }}>
        <motion.div className="absolute" style={{ x: inner, left: 0, top: -(H - LENS_H) / 2, width, height: H }}>{icons(false)}</motion.div>
        {/* Reflets du bord : ils n'apparaissent que lorsque la loupe se soulève */}
        <motion.span className="lens-rim absolute inset-0 rounded-full" style={{ opacity: rim }} />
      </motion.div>
    </div>
  );
}
