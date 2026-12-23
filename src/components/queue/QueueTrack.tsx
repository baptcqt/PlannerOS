// Piste du cockpit (reprise du Cockpit EDN de Baptiste) : une bulle par micro-tâche, reliées par un filament.
// Les faites à gauche (pleines), la tâche en cours au centre (agrandie, halo), les suivantes à droite.
// Forme = la liste (une forme par liste), couleur = sa couleur. Quand on valide, une étincelle file vers la
// suivante, une onde et des particules partent, puis la piste avance d'un cran.
// On peut faire glisser la piste pour regarder avant / après ; elle revient seule au bout de 5 s.
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import type { SubTask, TaskItem } from '@/types';

export interface TrackNode { task: TaskItem; sub: SubTask; done: boolean }
export interface TrackHandle { celebrate: () => Promise<void> }

const SHAPES = [
  '<circle class="sh" cx="16" cy="16" r="14"/>',
  '<rect class="sh" x="2.5" y="2.5" width="27" height="27" rx="6"/>',
  '<polygon class="sh" points="16,1 31,16 16,31 1,16"/>',
  '<polygon class="sh" points="16,1.5 29,9 29,23 16,30.5 3,23 3,9"/>',
  '<polygon class="sh" points="16,1.5 30.5,12 25,29.5 7,29.5 1.5,12"/>',
  '<rect class="sh" x="0.5" y="7" width="31" height="18" rx="9"/>',
];
const RETURN_MS = 5000;

export const QueueTrack = forwardRef<TrackHandle, { nodes: TrackNode[]; current: number; shapeOf: (taskId: string) => number }>(
  function QueueTrack({ nodes, current, shapeOf }, ref) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const fxRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ w: 360, h: 236 });
    // Décalage de la piste quand on la fait glisser : appliqué directement (pas de rendu React à chaque image)
    const pan = useRef(0);
    const [panned, setPanned] = useState(false);
    const [noAnim, setNoAnim] = useState(true);

    // Taille réelle (iPhone, iPad) : espacement des bulles et hauteur
    useLayoutEffect(() => {
      const el = wrapRef.current;
      if (!el) return;
      const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
      ro.observe(el);
      return () => ro.disconnect();
    }, []);
    useEffect(() => { const id = window.setTimeout(() => setNoAnim(false), 50); return () => window.clearTimeout(id); }, []);

    const step = Math.max(84, Math.min(150, size.w / 3.6));
    const y = Math.round(size.h * 0.44);
    const center = Math.max(0, Math.min(current, nodes.length - 1));
    // Tout l'historique et toute la suite restent visibles en faisant défiler (bornés pour les très longues files)
    const from = Math.max(0, center - 60), to = Math.min(nodes.length, center + 60);
    const min = (center - (to - 1)) * step, max = (center - from) * step;
    const base = size.w / 2 - center * step;

    // ─── Glisser : élan (inertie), bords élastiques, retour doux à la tâche en cours après 5 s ───
    const drag = useRef<{ x: number; start: number; moved: boolean; t: number; lx: number; v: number } | null>(null);
    const back = useRef<number | null>(null);
    const raf = useRef<number | null>(null);
    const apply = (p: number, ease: string | null) => {
      const el = trackRef.current;
      if (!el) return;
      el.style.transition = ease ?? 'none';
      el.style.transform = `translate3d(${base + p}px,0,0)`;
    };
    const rubber = (p: number) => (p > max ? max + (p - max) * 0.3 : p < min ? min + (p - min) * 0.3 : p);
    const stopFling = () => { if (raf.current) cancelAnimationFrame(raf.current); raf.current = null; };
    const armReturn = () => {
      if (back.current) window.clearTimeout(back.current);
      back.current = window.setTimeout(() => goHome(), RETURN_MS);
    };
    const goHome = () => {
      stopFling();
      if (back.current) window.clearTimeout(back.current);
      pan.current = 0;
      apply(0, 'transform .9s cubic-bezier(.22, 1, .36, 1)');
      setPanned(false);
    };
    const settle = (v: number) => {
      // Élan : la vitesse du doigt décroît (frottement), puis retour dans les bornes si on a dépassé
      stopFling();
      let p = pan.current, vel = v, last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(32, now - last); last = now;
        p += vel * dt;
        vel *= Math.pow(0.995, dt);
        if (p > max || p < min) vel *= Math.pow(0.9, dt);
        pan.current = p;
        apply(rubber(p), null);
        if (Math.abs(vel) > 0.02) { raf.current = requestAnimationFrame(tick); return; }
        raf.current = null;
        const c = Math.max(min, Math.min(max, p));
        if (c !== p) { pan.current = c; apply(c, 'transform .45s cubic-bezier(.22, 1, .36, 1)'); }
        if (Math.abs(pan.current) > 2) armReturn(); else setPanned(false);
      };
      raf.current = requestAnimationFrame(tick);
    };
    useEffect(() => () => { stopFling(); if (back.current) window.clearTimeout(back.current); }, []);
    // Un seul mouvement à la fois : dès que le doigt part sur le côté, la page ne défile plus (et inversement)
    const axis = useRef<'x' | 'y' | null>(null);
    useEffect(() => {
      const el = wrapRef.current;
      if (!el) return;
      let sx = 0, sy = 0;
      const start = (e: TouchEvent) => { axis.current = null; sx = e.touches[0].clientX; sy = e.touches[0].clientY; };
      const move = (e: TouchEvent) => {
        const t = e.touches[0];
        if (!axis.current) {
          // Décidé au tout premier mouvement : c'est là que le navigateur choisit de faire défiler la page ou non
          const dx = Math.abs(t.clientX - sx), dy = Math.abs(t.clientY - sy);
          axis.current = dx >= dy ? 'x' : 'y';
        }
        if (axis.current === 'x' && e.cancelable) e.preventDefault();
      };
      el.addEventListener('touchstart', start, { passive: true });
      el.addEventListener('touchmove', move, { passive: false });
      return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); };
    }, [nodes.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

    // La piste avance (étape validée) ou change de taille : on recentre sur la tâche en cours
    useLayoutEffect(() => {
      if (drag.current) return;
      stopFling();
      pan.current = 0; setPanned(false);
      apply(0, noAnim ? 'none' : '');
    }, [center, base, noAnim]); // eslint-disable-line react-hooks/exhaustive-deps

    useImperativeHandle(ref, () => ({
      // Étincelle vers la suivante, onde, particules ; la piste avance ensuite d'elle-même
      celebrate: () => new Promise<void>(resolve => {
        // Toujours résolue (même si une animation échoue ou n'arrive pas au bout) : l'étape doit être validée quoi qu'il arrive
        let settled = false;
        const finish = () => { if (!settled) { settled = true; resolve(); } };
        const fx = fxRef.current;
        const cur = nodes[center];
        if (!fx || !cur || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { finish(); return; }
        try {
          goHome();
          const sc = cur.task.color;
          const last = center + 1 >= nodes.length;
          // Dernière étape : pas de bulle suivante, on fête sur place
          const x0 = center * step, x1 = last ? x0 : (center + 1) * step;
          const burst = () => {
            const rip = document.createElement('div');
            rip.className = 'qk-ripple';
            rip.style.left = `${x1}px`; rip.style.top = `${y}px`;
            rip.style.setProperty('--sc', sc);
            fx.appendChild(rip);
            window.setTimeout(() => rip.remove(), 950);
            for (let k = 0; k < 10; k++) {
              const p = document.createElement('div');
              p.className = 'qk-particle';
              p.style.setProperty('--sc', sc);
              p.style.left = `${x1}px`; p.style.top = `${y}px`;
              fx.appendChild(p);
              const a = (Math.PI * 2 * k) / 10 + Math.random() * 0.4, r = 36 + Math.random() * 40;
              const an = p.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * r}px,${Math.sin(a) * r}px) scale(.2)`, opacity: 0 }],
                { duration: 700 + Math.random() * 300, easing: 'cubic-bezier(.1,.7,.3,1)' });
              an.onfinish = () => p.remove();
              window.setTimeout(() => p.remove(), 1200);
            }
          };
          if (last) { burst(); window.setTimeout(finish, 250); return; }
          const spark = document.createElement('div');
          spark.className = 'qk-spark';
          spark.style.setProperty('--sc', sc);
          spark.style.top = `${y}px`;
          spark.style.transform = `translate3d(${x1}px,0,0) scale(1.2)`; // position finale, même si l'animation ne joue pas
          fx.appendChild(spark);
          const dur = 420;
          let ended = false;
          const end = () => { if (ended) return; ended = true; spark.remove(); try { burst(); } finally { finish(); } };
          const anim = spark.animate([
            { transform: `translate3d(${x0}px,0,0) scale(.6)`, opacity: .2 },
            { transform: `translate3d(${x0 + step * 0.15}px,0,0) scale(1.2)`, opacity: 1, offset: .15 },
            { transform: `translate3d(${x1}px,0,0) scale(1.2)`, opacity: 1 },
          ], { duration: dur, easing: 'cubic-bezier(.5,0,.3,1)' });
          // Deux garde-fous indépendants : fin de l'animation et minuterie
          anim.finished.then(end, end);
          window.setTimeout(end, dur + 60);
        } catch { finish(); }
      }),
    }), [nodes, center, step, y]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!nodes.length) return null;
    return (
      <div ref={wrapRef} data-own-swipe className="qk-wrap h-[236px] rounded-3xl wide:h-[300px]" style={{ backgroundColor: 'var(--bg-card)' }}
        onPointerDown={e => {
          stopFling();
          if (back.current) window.clearTimeout(back.current);
          drag.current = { x: e.clientX, start: pan.current, moved: false, t: performance.now(), lx: e.clientX, v: 0 };
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d) return;
          if (axis.current === 'y') return;
          if (!d.moved && Math.abs(e.clientX - d.x) > 6) {
            d.moved = true; setPanned(true);
            try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
          }
          if (!d.moved) return;
          const now = performance.now(), dt = Math.max(1, now - d.t);
          d.v = 0.8 * ((e.clientX - d.lx) / dt) + 0.2 * d.v; d.t = now; d.lx = e.clientX;
          pan.current = d.start + (e.clientX - d.x);
          apply(rubber(pan.current), null);
        }}
        onPointerUp={() => {
          const d = drag.current; drag.current = null;
          if (!d?.moved) return;
          // Doigt resté immobile avant de lever : pas d'élan
          settle(performance.now() - d.t > 80 ? 0 : d.v);
        }}
        onPointerCancel={() => { const d = drag.current; drag.current = null; if (d?.moved) settle(0); }}>
        <div ref={trackRef} className={`qk-track${noAnim ? ' no-anim' : ''}`} style={{ transform: `translate3d(${base}px,0,0)` }}>
          {nodes.slice(from, to - 1).map((n, k) => {
            const i = from + k, nx = nodes[i + 1];
            const lit = n.done && (nx.done || i + 1 === center);
            return <div key={`f${n.sub.id}`} className={`qk-fil${lit ? ' done' : ''}`}
              style={{ left: i * step, width: step, top: y - 1.5, ['--fc' as string]: n.task.color, ['--fc2' as string]: nx.task.color }} />;
          })}
          {nodes.slice(from, to).map((n, k) => {
            const i = from + k;
            const active = i === center && !n.done;
            const cls = ['qk-node', n.done ? 'done' : '', active ? 'active' : '', i > center + 4 ? 'far' : ''].join(' ');
            return (
              <div key={n.sub.id} className={cls} style={{ left: i * step, top: y, ['--c' as string]: n.task.color }} title={`${n.sub.title} · ${n.task.title}`}>
                {active && !n.sub.solo && <span className="qk-tag">{n.task.title}</span>}
                <span className="qk-shape">
                  <svg className="sh-svg" viewBox="0 0 32 32" aria-hidden dangerouslySetInnerHTML={{ __html: SHAPES[shapeOf(n.task.id) % SHAPES.length] }} />
                  <span className="ic"><DynamicIcon name={n.task.icon} size={12} /></span>
                </span>
                <span className="qk-lbl">{n.sub.title}</span>
              </div>
            );
          })}
          <div ref={fxRef} className="absolute inset-0" />
        </div>
        {panned && (
          <button type="button" onClick={goHome} className="absolute bottom-3 right-3 z-[5] flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-semibold"
            style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
            <RotateCcw size={14} /> Tâche en cours
          </button>
        )}
      </div>
    );
  });
