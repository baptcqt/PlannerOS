// Mode File en plein écran (iPhone, iPad en portrait, ou lancé depuis le Focus d'une tâche à étapes).
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useQueueStore } from '@/store/useQueueStore';
import { QueuePanel } from './QueuePanel';

export function QueueScreen() {
  const { open, closeQueue, onlyTaskId } = useQueueStore(useShallow(s => ({ open: s.open, closeQueue: s.closeQueue, onlyTaskId: s.onlyTaskId })));
  return (
    <AnimatePresence>
      {open && (
        <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }}
          className="fixed inset-0 z-[55] flex flex-col" style={{ backgroundColor: 'var(--bg-app)', paddingBottom: 'var(--kb, 0px)' }} role="dialog" aria-label="File">
          <div className="mx-auto flex w-full max-w-[var(--container-md)] flex-shrink-0 items-center justify-between px-4 pt-safe pt-4 pb-2">
            <h1 className="text-[28px] font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>Focus</h1>
            <button type="button" onClick={closeQueue} aria-label="Fermer la file" className="flex h-10 w-10 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}><X size={20} /></button>
          </div>
          <div className="mx-auto w-full max-w-[var(--container-md)] flex-1 overflow-y-auto overflow-x-hidden px-4 pb-32">
            <QueuePanel onlyTaskId={onlyTaskId} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
