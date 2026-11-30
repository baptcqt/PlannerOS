// Boîte de réception – tâches non planifiées (capture déstructurée)
import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Inbox, Plus, Calendar, Check, Trash2 } from 'lucide-react';
import type { TaskItem } from '@/types';
import { SwipeToDeleteRow } from './SwipeToDeleteRow';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { formatDuration, minutesToTime, toLocalDateStr } from '@/lib/dateUtils';

export function InboxScreen() {
  const { tasks, settings, openCreateModal, openEditModal, selectedDate, deleteTasks, restoreTasks } = useAppStore(
    useShallow(state => ({
      tasks: state.tasks,
      settings: state.settings,
      openCreateModal: state.openCreateModal,
      openEditModal: state.openEditModal,
      selectedDate: state.selectedDate,
      deleteTasks: state.deleteTasks,
      restoreTasks: state.restoreTasks,
    }))
  );
  const { vibrateMedium, vibrateLight } = useHaptics();

  // Ordre stable (une tâche restaurée reprend sa place)
  const inboxTasks = tasks.filter(t => t.date === null).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));

  // Glisser pour supprimer : une seule ligne ouverte à la fois
  const [openId, setOpenId] = useState<string | null>(null);
  // Mode sélection
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Annulation de la dernière suppression
  const [undo, setUndo] = useState<{ tasks: TaskItem[]; key: number } | null>(null);

  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => setUndo(null), 5000);
    return () => window.clearTimeout(id);
  }, [undo]);

  // Quitter la sélection si la boîte se vide
  useEffect(() => {
    if (selecting && inboxTasks.length === 0) setSelecting(false);
  }, [selecting, inboxTasks.length]);

  const removeTasks = async (ids: string[]) => {
    const removed = tasks.filter(t => ids.includes(t.id));
    if (!removed.length) return;
    vibrateMedium();
    setOpenId(null);
    await deleteTasks(ids);
    setUndo({ tasks: removed, key: Date.now() });
  };

  const toggleSelect = (id: string) => {
    vibrateLight();
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const allSelected = inboxTasks.length > 0 && inboxTasks.every(t => selected.has(t.id));

  const handleScheduleTask = (taskId: string) => {
    vibrateMedium();
    const task = tasks.find(t => t.id === taskId);
    if (task) {
      // Aujourd'hui : prochain quart d'heure ; autre jour : 9h
      let startTime = '09:00';
      if (selectedDate === toLocalDateStr()) {
        const now = new Date();
        const next = Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 15) * 15;
        startTime = minutesToTime(Math.min(next, 23 * 60 + 45));
      }
      openEditModal(task, { date: selectedDate, startTime });
    }
  };

  const handleAddTask = () => {
    vibrateMedium();
    openCreateModal({ date: null, startTime: null });
  };

  return (
    <div className="flex h-full flex-col" style={{ backgroundColor: 'var(--bg-app)' }}>
      {/* En-tête */}
      <div className="flex-shrink-0 px-4 pt-safe pt-4 pb-2">
        <h1 className="text-[30px] font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
          Boîte de réception
        </h1>
        {inboxTasks.length > 0 && (
          <div className="mt-1 flex items-center justify-between gap-3">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {selecting
                ? `${selected.size} sélectionnée${selected.size > 1 ? 's' : ''}`
                : `${inboxTasks.length} tâche${inboxTasks.length > 1 ? 's' : ''} à planifier`}
            </p>
            <button
              type="button"
              onClick={() => {
                vibrateLight();
                setOpenId(null);
                setSelected(new Set());
                setSelecting(v => !v);
              }}
              className="flex-shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold"
              style={{
                backgroundColor: selecting ? settings.accentColor : 'var(--bg-secondary)',
                color: selecting ? '#FFFFFF' : 'var(--text-primary)',
              }}
            >
              {selecting ? 'OK' : 'Sélectionner'}
            </button>
          </div>
        )}
      </div>

      {/* Contenu */}
      <div className="flex-1 overflow-y-auto scroll-touch px-4 pb-32 flex flex-col">
        {inboxTasks.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-1 flex-col items-center justify-center pb-16 text-center"
          >
            <div className="mb-5 flex h-24 w-24 items-center justify-center">
              <Inbox size={80} strokeWidth={1.8} style={{ color: settings.accentColor }} />
            </div>

            <h2 className="text-lg font-bold mb-2" style={{ color: 'var(--text-primary)' }}>
              Vos pensées déstructurées
            </h2>
            <p className="text-sm mb-7 max-w-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Capturez vos tâches et pensées au fur et à mesure qu'elles surviennent. Déplacez-les vers votre ligne de temps dès que tout est prêt pour planifier.
            </p>

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={handleAddTask}
              className="flex items-center gap-2.5 rounded-full px-6 py-3.5 min-h-[48px]"
              style={{ backgroundColor: `${settings.accentColor}26` }}
            >
              <span
                className="flex h-5 w-5 items-center justify-center rounded-full"
                style={{ backgroundColor: settings.accentColor }}
              >
                <Plus size={13} color="#000000" strokeWidth={3} />
              </span>
              <span className="font-semibold text-[15px]" style={{ color: settings.accentColor }}>
                Nouvelle tâche de la boîte
              </span>
            </motion.button>
          </motion.div>
        ) : (
          <AnimatePresence mode="popLayout">
            <div className="space-y-3 pt-2">
              {inboxTasks.map((task) => {
                const isSelected = selected.has(task.id);
                return (
                  <motion.div
                    key={task.id}
                    layout
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    transition={{ duration: 0.2 }}
                  >
                    <SwipeToDeleteRow
                      id={task.id}
                      openId={openId}
                      setOpenId={setOpenId}
                      disabled={selecting}
                      onDelete={() => void removeTasks([task.id])}
                      onTap={() => (selecting ? toggleSelect(task.id) : openEditModal(task))}
                    >
                      <div
                        className="flex items-center gap-3 rounded-2xl p-3.5 cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          border: `1px solid ${isSelected ? settings.accentColor : 'var(--border-subtle)'}`,
                        }}
                      >
                        <AnimatePresence initial={false}>
                          {selecting && (
                            <motion.div
                              initial={{ width: 0, opacity: 0 }}
                              animate={{ width: 26, opacity: 1 }}
                              exit={{ width: 0, opacity: 0 }}
                              className="flex flex-shrink-0 items-center"
                            >
                              <span
                                className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-2"
                                style={{
                                  borderColor: isSelected ? settings.accentColor : 'var(--text-secondary)',
                                  backgroundColor: isSelected ? settings.accentColor : 'transparent',
                                }}
                              >
                                {isSelected && <Check size={13} color="#FFFFFF" strokeWidth={3} />}
                              </span>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        <div
                          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full"
                          style={{ backgroundColor: `${task.color}25` }}
                        >
                          <DynamicIcon name={task.icon} size={20} color={task.color} />
                        </div>

                        <div className="flex-1 overflow-hidden">
                          <span className="block text-[15px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                            {task.title}
                          </span>
                          <span className="block text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                            {formatDuration(task.durationMinutes)}
                            {task.notes ? ` · ${task.notes}` : ''}
                          </span>
                        </div>

                        {!selecting && (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.9 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (openId) { setOpenId(null); return; }
                              handleScheduleTask(task.id);
                            }}
                            className="flex flex-shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 min-h-[40px]"
                            style={{ backgroundColor: `${settings.accentColor}22` }}
                          >
                            <Calendar size={14} style={{ color: settings.accentColor }} />
                            <span className="text-xs font-semibold" style={{ color: settings.accentColor }}>
                              Planifier
                            </span>
                          </motion.button>
                        )}
                      </div>
                    </SwipeToDeleteRow>
                  </motion.div>
                );
              })}

              {!selecting && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleAddTask}
                className="flex w-full items-center gap-3 rounded-2xl p-3.5"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border: '1px dashed var(--border-subtle)',
                }}
              >
                <div
                  className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full"
                  style={{ backgroundColor: 'var(--bg-secondary)' }}
                >
                  <Plus size={20} style={{ color: 'var(--text-secondary)' }} />
                </div>
                <span className="text-[15px]" style={{ color: 'var(--text-secondary)' }}>
                  Ajouter une tâche…
                </span>
              </motion.button>
              )}
            </div>
          </AnimatePresence>
        )}
      </div>

      {/* Barre d'actions du mode sélection */}
      <AnimatePresence>
        {selecting && (
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            className="fixed left-4 right-4 z-[45] mx-auto flex max-w-md items-center gap-2 rounded-2xl p-2 shadow-xl"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 104px)', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => {
                vibrateLight();
                setSelected(allSelected ? new Set() : new Set(inboxTasks.map(t => t.id)));
              }}
              className="flex-1 rounded-xl py-3 text-sm font-semibold"
              style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
            >
              {allSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
            </button>
            <button
              type="button"
              disabled={selected.size === 0}
              onClick={() => {
                const ids = [...selected];
                setSelected(new Set());
                setSelecting(false);
                void removeTasks(ids);
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-3 text-sm font-semibold text-white disabled:opacity-40"
              style={{ backgroundColor: '#FF3B30' }}
            >
              <Trash2 size={15} />
              Supprimer{selected.size > 0 ? ` (${selected.size})` : ''}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Annuler la suppression */}
      <AnimatePresence>
        {undo && (
          <motion.div
            key={undo.key}
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 30, opacity: 0 }}
            className="fixed left-4 right-4 z-[45] mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl px-4 py-3 shadow-xl"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 104px)', backgroundColor: '#2C2C2E' }}
            role="status"
          >
            <span className="text-sm text-white">
              {undo.tasks.length > 1 ? `${undo.tasks.length} tâches supprimées` : 'Tâche supprimée'}
            </span>
            <button
              type="button"
              onClick={() => {
                vibrateLight();
                void restoreTasks(undo.tasks);
                setUndo(null);
              }}
              className="text-sm font-bold"
              style={{ color: settings.accentColor }}
            >
              Annuler
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
