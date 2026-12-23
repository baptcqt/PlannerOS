// Ligne façon iOS : glisser vers la gauche révèle « Supprimer » en rouge.
// Glisser loin (plus de la moitié de la ligne) supprime directement.
// Le scroll vertical reste prioritaire (verrouillage de direction).
// Option : glisser vers la droite déclenche une autre action (ex. mettre dans la file / retirer de la file).
import { DUR } from '@/lib/motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useMotionValue, useTransform, animate, type PanInfo } from 'framer-motion';
import { Trash2 } from 'lucide-react';
import { useHaptics } from '@/hooks/useHaptics';

const ACTION_WIDTH = 92;
const SPRING = { type: 'spring' as const, stiffness: 520, damping: 42 };

interface Props {
  id: string;
  /** Ligne ouverte actuellement (une seule à la fois) */
  openId: string | null;
  setOpenId: (id: string | null) => void;
  disabled?: boolean;
  onDelete: () => void;
  onTap: () => void;
  /** Action en glissant vers la droite (au-delà d'un tiers de la ligne) */
  right?: { label: string; color: string; icon: ReactNode; onAction: () => void };
  children: ReactNode;
}

export function SwipeToDeleteRow({ id, openId, setOpenId, disabled, onDelete, onTap, right, children }: Props) {
  const x = useMotionValue(0);
  const rowRef = useRef<HTMLDivElement>(null);
  const [armed, setArmed] = useState(false);
  const draggedRef = useRef(false);
  const { vibrateLight, vibrateMedium } = useHaptics();

  // Le bouton rouge s'élargit avec le doigt
  const actionWidth = useTransform(x, v => Math.max(ACTION_WIDTH, -v));
  const actionOpacity = useTransform(x, [-40, -8, 0], [1, 0.6, 0]);
  const rightOpacity = useTransform(x, [0, 8, 40], [0, 0.6, 1]);
  const [rightArmed, setRightArmed] = useState(false);
  const rightAt = () => (rowRef.current?.offsetWidth ?? 360) * 0.33;

  const fullSwipeAt = () => (rowRef.current?.offsetWidth ?? 360) * 0.55;

  // Fermer quand une autre ligne s'ouvre, ou en mode sélection
  useEffect(() => {
    if ((openId !== id || disabled) && x.get() !== 0) animate(x, 0, SPRING);
  }, [openId, id, disabled, x]);

  useEffect(() => x.on('change', v => {
    const r = v > rightAt();
    setRightArmed(prev => { if (r && !prev) vibrateMedium(); return r; });
    const isArmed = -v > fullSwipeAt();
    setArmed(prev => {
      if (isArmed && !prev) vibrateMedium();
      return isArmed;
    });
  }), [x, vibrateMedium]);

  const remove = () => {
    const width = rowRef.current?.offsetWidth ?? 360;
    animate(x, -width - 40, { duration: DUR.fast, ease: 'easeIn' }).then(() => onDelete());
  };

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    window.setTimeout(() => { draggedRef.current = false; }, 0);
    const offset = x.get();
    if (right && offset > 0) {
      if (offset > rightAt()) {
        const width = rowRef.current?.offsetWidth ?? 360;
        animate(x, width + 40, { duration: DUR.fast, ease: 'easeIn' }).then(() => { right.onAction(); x.set(0); });
      } else animate(x, 0, SPRING);
      return;
    }
    if (-offset > fullSwipeAt()) {
      remove();
      return;
    }
    if (-offset > ACTION_WIDTH * 0.5 || info.velocity.x < -500) {
      animate(x, -ACTION_WIDTH, SPRING);
      if (openId !== id) vibrateLight();
      setOpenId(id);
    } else {
      animate(x, 0, SPRING);
      if (openId === id) setOpenId(null);
    }
  };

  return (
    <div ref={rowRef} className="relative overflow-hidden rounded-2xl">
      {right && (
        <motion.div className="absolute inset-0 flex items-center rounded-2xl pl-5" style={{ opacity: rightOpacity, backgroundColor: right.color }} aria-hidden>
          <span className="flex flex-col items-center gap-1 text-white transition-transform" style={{ transform: rightArmed ? 'scale(1.1)' : 'scale(1)' }}>
            {right.icon}
            <span className="text-xs font-semibold">{right.label}</span>
          </span>
        </motion.div>
      )}
      {/* Action révélée derrière la ligne */}
      <motion.div
        className="absolute inset-0 flex justify-end rounded-2xl"
        style={{ opacity: actionOpacity, backgroundColor: 'var(--danger-bg)' }}
      >
        <motion.button
          type="button"
          style={{ width: actionWidth, backgroundColor: 'var(--danger-bg)' }}
          className="flex h-full items-center justify-end"
          onClick={(e) => { e.stopPropagation(); remove(); }}
          aria-label="Supprimer"
          tabIndex={openId === id ? 0 : -1}
        >
          <span
            className="flex w-[92px] flex-shrink-0 flex-col items-center justify-center gap-1 transition-transform"
            style={{ transform: armed ? 'scale(1.08)' : 'scale(1)' }}
          >
            <Trash2 size={20} color="#FFFFFF" />
            <span className="text-xs font-semibold text-white">Supprimer</span>
          </span>
        </motion.button>
      </motion.div>

      <motion.div
        style={{ x, touchAction: 'pan-y' }}
        drag={disabled ? false : 'x'}
        dragDirectionLock
        dragConstraints={{ left: -2000, right: right ? 2000 : 0 }}
        dragElastic={{ left: 0.05, right: right ? 0.05 : 0.02 }}
        dragMomentum={false}
        onDragStart={() => { draggedRef.current = true; }}
        onDragEnd={handleDragEnd}
        // Après un glisser, aucun clic ne doit atteindre les boutons de la ligne
        onClickCapture={e => { if (draggedRef.current) { e.stopPropagation(); e.preventDefault(); } }}
        onClick={() => {
          if (draggedRef.current) return;
          if (openId === id) { animate(x, 0, SPRING); setOpenId(null); return; }
          if (openId) { setOpenId(null); return; } // un tap ailleurs referme la ligne ouverte
          onTap();
        }}
        className="relative"
      >
        {children}
      </motion.div>
    </div>
  );
}
