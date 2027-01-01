// Feuille qui monte du bas, même allure que la feuille de l'Agenda (coins arrondis, poignée).
// Se ferme en la tirant vers le bas (poignée, ou contenu quand il est en haut), ou en touchant le fond : pas de croix.
import { useEffect, useRef, type ReactNode } from 'react';
import { useSheetPull } from '@/hooks/useSheetPull';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { useNotice } from '@/lib/notice';

/** Deux hauteurs de feuille pour toute l'app : grande (contenu riche) et compacte (question, petit choix).
 *  Toujours la même hauteur à l'ouverture ; jamais sous la barre d'état. */
export const SHEET_LARGE = 'min(92dvh, calc(100dvh - env(safe-area-inset-top) - 24px))';
/** (clavier ouvert, la petite feuille grandit juste assez pour garder son contenu visible) */
export const SHEET_COMPACT = `max(60dvh, min(${SHEET_LARGE}, calc(var(--kb, 0px) + 300px)))`;

export function BottomSheet({ open, onClose, children, header, size = 'large', z = 50, scroll = true }: {
  open: boolean; onClose: () => void; children: ReactNode; z?: number;
  /** large : grande feuille (par défaut) ; compact : question ou petit choix */
  size?: 'large' | 'compact';
  /** false : le contenu gère lui-même son défilement (ex. pages qu'on fait glisser) */
  scroll?: boolean;
  /** En-tête (titre…) : on peut aussi le tirer vers le bas pour fermer */
  header?: ReactNode;
}) {
  const controls = useDragControls();
  const box = useRef<HTMLDivElement>(null);
  useSheetPull(box, open, onClose);
  useEffect(() => { if (!open) return; useNotice.setState(s => ({ sheets: s.sheets + 1 })); return () => useNotice.setState(s => ({ sheets: s.sheets - 1 })); }, [open]);
  const height = size === 'compact' ? SHEET_COMPACT : SHEET_LARGE;
  // Rendu à la racine de la page : rien (défilement, barre d'onglets) ne peut la couper
  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60" style={{ zIndex: z }}
            onClick={onClose}
          />
          <motion.div ref={box}
            initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 400, damping: 38 }}
            drag="y" dragListener={false} dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.9 }}
            onDragEnd={(_, info) => { if (info.offset.y > 110 || info.velocity.y > 600) onClose(); }}
            className="fixed bottom-0 left-0 right-0 mx-auto max-w-[var(--sheet-w)] flex flex-col overflow-hidden rounded-t-[28px]"
            style={{
              backgroundColor: 'var(--bg-card)', zIndex: z + 1,
              // Clavier ouvert : la feuille ne bouge pas (poignée et boutons restent là), seul son bas laisse la place. Voir lib/keyboard.ts
              height, paddingBottom: 'var(--kb, 0px)',
            }}
            role="dialog"
          >
            {/* Poignée et en-tête : on les tire vers le bas pour fermer */}
            <div
              className="flex-shrink-0 cursor-grab"
              style={{ touchAction: 'none' }}
              onPointerDown={e => controls.start(e)}
            >
              <div className="flex justify-center pt-2.5 pb-3">
                <div className="h-1 w-10 rounded-full opacity-25" style={{ backgroundColor: 'var(--text-secondary)' }} />
              </div>
              {header}
            </div>
            <button type="button" onClick={onClose} className="sr-only">Fermer</button>
            <div className={scroll ? 'flex-1 overflow-y-auto overflow-x-hidden scroll-touch pb-safe' : 'flex min-h-0 flex-1 flex-col overflow-hidden'}>{children}</div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
