// Fiche détaillée d'une tâche (bottom sheet avec ajustement rapide -15/+15m, Focus, sous-tâches)
import { motion, AnimatePresence } from 'framer-motion';
import { useState, useEffect } from 'react';
import { addDays, parseISO } from 'date-fns';
import {
  X, Trash2, Copy, Inbox, Clock, Calendar, Zap,
  Edit3, ChevronRight, CheckSquare, Square, Play, Minus, Plus, ArrowRight, Sparkles, Trophy, ExternalLink
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { TaskItem, SubTask } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { formatDuration, timeToMinutes, minutesToTime, toLocalDateStr, recurrenceLabel, isSubtaskDone } from '@/lib/dateUtils';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { ImportedEventPanel } from './ImportedEventPanel';
import { breakdownTask } from '@/lib/breakdown';
import { generateId } from '@/lib/dateUtils';
import { isSportTask } from '@/sport/hevy';
import { useSportStore } from '@/sport/useSportStore';
import { openHevy } from '@/components/sport/sportActions';

interface TaskDetailSheetProps {
  task: TaskItem | null;
  date: string;
  onClose: () => void;
  /** Appelé quand l'occurrence affichée devient une tâche indépendante */
  onReplace?: (task: TaskItem) => void;
}

type Scope = 'occurrence' | 'series';

interface PendingAction {
  label: string;
  run: (scope: Scope) => Promise<void>;
  /** Pour la suppression de la série : action destructive mise en évidence */
  destructiveSeries?: boolean;
}

const ENERGY_LABELS: Record<number, string> = {
  [-1]: '⚡ Recharge (-1)',
  0: '— Neutre (0)',
  1: '🔥 Faible (1)',
  2: '🔥🔥 Modéré (2)',
  3: '🔥🔥🔥 Élevé (3)',
};

export function TaskDetailSheet({ task, date, onClose, onReplace }: TaskDetailSheetProps) {
  const {
    tasks, deleteTask, duplicateTask, moveTaskToInbox,
    openEditModal, startFocus, updateTask, rescheduleTask, settings,
    excludeOccurrence, detachOccurrence,
  } = useAppStore(
    useShallow(state => ({
      tasks: state.tasks,
      deleteTask: state.deleteTask,
      duplicateTask: state.duplicateTask,
      moveTaskToInbox: state.moveTaskToInbox,
      openEditModal: state.openEditModal,
      startFocus: state.startFocus,
      updateTask: state.updateTask,
      rescheduleTask: state.rescheduleTask,
      settings: state.settings,
      excludeOccurrence: state.excludeOccurrence,
      detachOccurrence: state.detachOccurrence,
    }))
  );
  const { vibrateMedium, vibrateError } = useHaptics();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [splitting, setSplitting] = useState(false);
  const [splitNote, setSplitNote] = useState<string | null>(null);

  // Réinitialiser les confirmations quand on ouvre une autre tâche
  useEffect(() => {
    setConfirmDelete(false);
    setPending(null);
    setSplitNote(null);
  }, [task?.id]);

  if (!task) return null;

  // Récupérer la version la plus fraîche depuis le store (pour les sous-tâches ou horaires)
  const baseId = task.id.includes('__') ? task.id.split('__')[0] : task.id;
  const liveTask = tasks.find(t => t.id === baseId) ?? task;

  const isRecurring = liveTask.recurrence !== 'none';
  const isICS = liveTask.source === 'calendar_ics';
  // Date de l'occurrence affichée (l'id d'une occurrence est « série__date »)
  const occurrenceDate = task.id.includes('__') ? task.id.split('__')[1] : date;

  /** Pour une tâche récurrente, demande d'abord : cette occurrence ou toute la série ? */
  const withScope = (action: PendingAction) => {
    if (isRecurring) setPending(action);
    else void action.run('series');
  };

  const detach = async (updates?: Partial<TaskItem>) => {
    const detached = await detachOccurrence(liveTask.id, occurrenceDate, updates);
    if (detached) onReplace?.(detached);
    return detached;
  };

  const handleDelete = async () => {
    if (!isRecurring && !confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    withScope({
      label: 'Supprimer',
      destructiveSeries: true,
      run: async (scope) => {
        vibrateError();
        if (scope === 'occurrence') await excludeOccurrence(liveTask.id, occurrenceDate);
        else await deleteTask(liveTask.id);
        onClose();
      },
    });
  };

  const handleDuplicate = async () => {
    vibrateMedium();
    await duplicateTask(liveTask.id);
    onClose();
  };

  const handleMoveToInbox = () => {
    withScope({
      label: 'Déplacer dans la Boîte',
      run: async (scope) => {
        vibrateMedium();
        if (scope === 'occurrence') {
          await detach({ date: null, startTime: null, isAllDay: false });
        } else {
          await moveTaskToInbox(liveTask.id);
        }
        onClose();
      },
    });
  };

  const handleShiftTime = (deltaMinutes: number) => {
    if (!liveTask.startTime) return;
    const newTime = minutesToTime(
      Math.max(0, Math.min(23 * 60 + 45, timeToMinutes(liveTask.startTime) + deltaMinutes))
    );
    withScope({
      label: `Décaler de ${deltaMinutes > 0 ? '+' : ''}${deltaMinutes} min`,
      run: async (scope) => {
        vibrateMedium();
        if (scope === 'occurrence') await detach({ startTime: newTime });
        else await updateTask(liveTask.id, { startTime: newTime });
        setPending(null);
      },
    });
  };

  const handleMoveTomorrow = () => {
    // Lendemain de l'occurrence affichée ; pour une tâche passée, demain
    const today = toLocalDateStr();
    const base = occurrenceDate >= today ? parseISO(occurrenceDate) : new Date();
    const target = toLocalDateStr(addDays(base, 1));
    withScope({
      label: 'Reporter au lendemain',
      run: async (scope) => {
        vibrateMedium();
        if (scope === 'occurrence') await detach({ date: target });
        else await rescheduleTask(liveTask.id, target, liveTask.startTime);
        onClose();
      },
    });
  };

  const handleEdit = () => {
    withScope({
      label: 'Modifier',
      run: async (scope) => {
        if (scope === 'occurrence') {
          const detached = await detach();
          if (detached) openEditModal(detached);
        } else {
          openEditModal(liveTask);
        }
        onClose();
      },
    });
  };

  const handleFocus = () => {
    startFocus(liveTask.id, occurrenceDate);
    onClose();
  };

  const handleBreakdown = async () => {
    setSplitting(true);
    vibrateMedium();
    // Les étapes déjà cochées sont gardées ; les autres sont remplacées
    const done = liveTask.subtasks.filter(st => isSubtaskDone(liveTask, st.id, occurrenceDate));
    const { steps, source } = await breakdownTask(
      {
        title: liveTask.title,
        notes: liveTask.notes,
        durationMinutes: liveTask.durationMinutes,
        profile: settings.aiProfile,
        doneSteps: done.map(st => st.title),
      },
      settings.apiKey,
      settings.apiProvider
    );
    const doneTitles = new Set(done.map(st => st.title.toLowerCase()));
    const fresh = steps
      .filter(title => !doneTitles.has(title.toLowerCase()))
      .map(title => ({ id: generateId(), title, completed: false }));
    if (liveTask.recurrence !== 'none') {
      // Garde les coches de cette occurrence ; les étapes partagées restent décochées
      await updateTask(liveTask.id, {
        subtasks: [...done.map(st => ({ ...st, completed: false })), ...fresh],
        subtaskDates: { ...(liveTask.subtaskDates ?? {}), [occurrenceDate]: done.map(st => st.id) },
      });
    } else {
      await updateTask(liveTask.id, { subtasks: [...done, ...fresh] });
    }
    setSplitNote(source === 'ai'
      ? `${fresh.length} étapes proposées par l'IA${settings.aiProfile.trim() ? ' selon ton profil' : ''}.` +
        (settings.aiProfile.trim() ? '' : " Décris ton niveau et tes objectifs dans l'onglet IA › Mon profil pour des étapes sur mesure.")
      : `${fresh.length} étapes suggérées. Ajoute une clé API (Paramètres › Avancé) pour un découpage sur mesure.`);
    setSplitting(false);
  };

  const handleSubtaskToggle = async (subtask: SubTask) => {
    if (liveTask.recurrence !== 'none') {
      // Tâche récurrente : la coche ne vaut que pour cette occurrence
      const current = liveTask.subtasks.filter(s => isSubtaskDone(liveTask, s.id, occurrenceDate)).map(s => s.id);
      const next = current.includes(subtask.id) ? current.filter(id => id !== subtask.id) : [...current, subtask.id];
      await updateTask(liveTask.id, { subtaskDates: { ...(liveTask.subtaskDates ?? {}), [occurrenceDate]: next } });
      return;
    }
    const updatedSubtasks = liveTask.subtasks.map(s =>
      s.id === subtask.id ? { ...s, completed: !s.completed } : s
    );
    await updateTask(liveTask.id, { subtasks: updatedSubtasks });
  };

  return (
    <AnimatePresence>
      {task && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60"
            onClick={onClose}
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 400, damping: 35 }}
            className="fixed bottom-0 left-0 right-0 z-50 overflow-hidden rounded-t-3xl pb-safe mx-auto max-w-md"
            style={{ backgroundColor: 'var(--bg-card)', maxHeight: '88vh' }}
          >
            {/* En-tête coloré */}
            <div
              className="flex items-center gap-4 px-5 py-4"
              style={{ backgroundColor: `${liveTask.color}25` }}
            >
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl flex-shrink-0"
                style={{ backgroundColor: `${liveTask.color}30` }}
              >
                <DynamicIcon name={liveTask.icon} size={28} color={liveTask.color} />
              </div>

              <div className="flex-1 overflow-hidden">
                <h2 className="text-xl font-bold truncate" style={{ color: 'var(--text-primary)' }}>
                  {liveTask.title}
                </h2>
                <div className="flex items-center gap-2 mt-0.5">
                  {liveTask.startTime && (
                    <span className="text-sm tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {liveTask.startTime} – {minutesToTime(timeToMinutes(liveTask.startTime) + liveTask.durationMinutes)}
                    </span>
                  )}
                  <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    · {formatDuration(liveTask.durationMinutes)}
                  </span>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={onClose}
                className="flex h-11 w-11 items-center justify-center rounded-full"
                style={{ backgroundColor: 'var(--bg-secondary)' }}
                aria-label="Fermer"
              >
                <X size={18} style={{ color: 'var(--text-secondary)' }} />
              </motion.button>
            </div>

            <div className="overflow-y-auto scroll-touch px-5 pb-8" style={{ maxHeight: 'calc(88vh - 90px)' }}>
              {isICS ? (
                <ImportedEventPanel task={liveTask} date={date} onClose={onClose} />
              ) : (<>
              {/* Choix de portée pour une tâche récurrente */}
              {pending && (
                <div
                  className="mt-4 rounded-2xl p-4 space-y-2"
                  style={{ backgroundColor: 'var(--bg-secondary)', border: `1px solid ${liveTask.color}60` }}
                  role="dialog"
                  aria-label="Portée de la modification"
                >
                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {pending.label} : tâche récurrente
                  </p>
                  <button
                    type="button"
                    onClick={() => void pending.run('occurrence')}
                    className="w-full rounded-xl py-3 text-sm font-semibold text-white"
                    style={{ backgroundColor: liveTask.color }}
                  >
                    Cette occurrence uniquement
                  </button>
                  <button
                    type="button"
                    onClick={() => void pending.run('series')}
                    className="w-full rounded-xl py-3 text-sm font-semibold"
                    style={{
                      backgroundColor: pending.destructiveSeries ? '#F27979' : 'var(--bg-card)',
                      color: pending.destructiveSeries ? '#FFFFFF' : 'var(--text-primary)',
                    }}
                  >
                    Toute la série
                  </button>
                  <button
                    type="button"
                    onClick={() => setPending(null)}
                    className="w-full py-2 text-sm"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Annuler
                  </button>
                </div>
              )}

              {/* Séance de sport : performances (passée) ou Hevy (à venir) */}
              {isSportTask(liveTask) && (() => {
                const done = isRecurring ? (liveTask.completedDates ?? []).includes(occurrenceDate) : liveTask.completed;
                const past = done || occurrenceDate < toLocalDateStr();
                return (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      if (past) {
                        useSportStore.getState().setFocusDate(liveTask.sportFor ?? occurrenceDate);
                        onClose();
                        useAppStore.getState().setActiveTab('sport');
                      } else openHevy();
                    }}
                    className="mt-4 flex w-full items-center justify-center gap-2.5 rounded-2xl px-4 py-3.5 min-h-[48px] text-[15px] font-semibold text-white"
                    style={{ backgroundColor: liveTask.color }}
                  >
                    {past ? <Trophy size={18} /> : <ExternalLink size={18} />}
                    {past ? 'Voir performances' : 'Ouvrir Hevy'}
                  </motion.button>
                );
              })()}

              {/* Bouton Focus */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleFocus}
                className="mt-4 flex w-full items-center justify-center gap-2.5 rounded-2xl px-4 py-3.5 min-h-[48px]"
                style={{ backgroundColor: `${settings.accentColor}22` }}
              >
                <Play size={18} style={{ color: settings.accentColor }} />
                <span className="font-semibold" style={{ color: settings.accentColor }}>
                  Lancer le mode Focus
                </span>
              </motion.button>

              {/* Ajustement rapide horaire (-15m / +15m / Demain) */}
              {liveTask.startTime && (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() => handleShiftTime(-15)}
                    className="flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-semibold min-h-[44px]"
                    style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
                  >
                    <Minus size={14} /> 15 min
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={() => handleShiftTime(15)}
                    className="flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-semibold min-h-[44px]"
                    style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
                  >
                    <Plus size={14} /> 15 min
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={handleMoveTomorrow}
                    className="flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-semibold min-h-[44px]"
                    style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
                  >
                    Demain <ArrowRight size={14} />
                  </motion.button>
                </div>
              )}

              {/* Infos */}
              <div className="mt-4 space-y-2">
                <div className="flex items-center gap-3">
                  <Calendar size={16} style={{ color: 'var(--text-secondary)' }} />
                  <span className="text-sm" style={{ color: 'var(--text-primary)' }}>
                    {liveTask.date ?? date}
                  </span>
                </div>
                {liveTask.energyLevel !== 0 && (
                  <div className="flex items-center gap-3">
                    <Zap size={16} style={{ color: 'var(--text-secondary)' }} />
                    <span className="text-sm" style={{ color: 'var(--text-primary)' }}>
                      {ENERGY_LABELS[liveTask.energyLevel] ?? '—'}
                    </span>
                  </div>
                )}
                {liveTask.recurrence !== 'none' && (
                  <div className="flex items-center gap-3">
                    <Clock size={16} style={{ color: 'var(--text-secondary)' }} />
                    <span className="text-sm" style={{ color: 'var(--text-primary)' }}>
                      Récurrence : {recurrenceLabel(liveTask)}
                    </span>
                  </div>
                )}
              </div>

              {/* Notes */}
              {liveTask.notes && (
                <div className="mt-4 rounded-xl p-3" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                  <p className="text-sm whitespace-pre-wrap" style={{ color: 'var(--text-primary)' }}>
                    {liveTask.notes}
                  </p>
                </div>
              )}

              {/* Sous-tâches */}
              {liveTask.subtasks.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-xs font-semibold uppercase mb-2" style={{ color: 'var(--text-secondary)' }}>
                    Sous-tâches
                  </h3>
                  <div className="space-y-2">
                    {liveTask.subtasks.map(subtask => (
                      <motion.button
                        key={subtask.id}
                        type="button"
                        whileTap={{ scale: 0.98 }}
                        onClick={() => handleSubtaskToggle(subtask)}
                        className="flex w-full items-center gap-3 rounded-xl p-3 min-h-[44px]"
                        style={{ backgroundColor: 'var(--bg-secondary)' }}
                      >
                        {isSubtaskDone(liveTask, subtask.id, occurrenceDate) ? (
                          <CheckSquare size={18} style={{ color: liveTask.color }} />
                        ) : (
                          <Square size={18} style={{ color: 'var(--text-secondary)' }} />
                        )}
                        <span
                          className="text-sm text-left flex-1"
                          style={{
                            color: isSubtaskDone(liveTask, subtask.id, occurrenceDate) ? 'var(--text-secondary)' : 'var(--text-primary)',
                            textDecoration: isSubtaskDone(liveTask, subtask.id, occurrenceDate) ? 'line-through' : 'none',
                          }}
                        >
                          {subtask.title}
                        </span>
                      </motion.button>
                    ))}
                  </div>
                </div>
              )}

              {/* Découpage en petites étapes */}
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                disabled={splitting}
                onClick={() => void handleBreakdown()}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 min-h-[46px] disabled:opacity-60"
                style={{ backgroundColor: `${liveTask.color}20`, border: `1px dashed ${liveTask.color}70` }}
              >
                <Sparkles size={16} style={{ color: liveTask.color }} />
                <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {splitting ? 'Découpage…' : liveTask.subtasks.length > 0 ? 'Refaire les étapes' : 'Découper en petites étapes'}
                </span>
              </motion.button>
              {splitNote && (
                <p className="mt-2 text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                  {splitNote}
                </p>
              )}

              {/* Actions */}
              <div className="mt-5 space-y-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={handleEdit}
                  className="flex w-full items-center gap-3 rounded-xl px-4 py-3 min-h-[46px]"
                  style={{ backgroundColor: 'var(--bg-secondary)' }}
                >
                  <Edit3 size={18} style={{ color: 'var(--text-secondary)' }} />
                  <span className="text-sm flex-1 text-left" style={{ color: 'var(--text-primary)' }}>
                    Modifier
                  </span>
                  <ChevronRight size={16} style={{ color: 'var(--border-subtle)' }} />
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={handleDuplicate}
                  className="flex w-full items-center gap-3 rounded-xl px-4 py-3 min-h-[46px]"
                  style={{ backgroundColor: 'var(--bg-secondary)' }}
                >
                  <Copy size={18} style={{ color: 'var(--text-secondary)' }} />
                  <span className="text-sm flex-1 text-left" style={{ color: 'var(--text-primary)' }}>
                    Dupliquer
                  </span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={handleMoveToInbox}
                  className="flex w-full items-center gap-3 rounded-xl px-4 py-3 min-h-[46px]"
                  style={{ backgroundColor: 'var(--bg-secondary)' }}
                >
                  <Inbox size={18} style={{ color: 'var(--text-secondary)' }} />
                  <span className="text-sm flex-1 text-left" style={{ color: 'var(--text-primary)' }}>
                    Déplacer dans la Boîte
                  </span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={handleDelete}
                  className="flex w-full items-center gap-3 rounded-xl px-4 py-3 min-h-[46px]"
                  style={{ backgroundColor: confirmDelete ? '#F27979' : 'var(--bg-secondary)' }}
                >
                  <Trash2 size={18} color={confirmDelete ? '#fff' : '#F27979'} />
                  <span
                    className="text-sm flex-1 text-left font-medium"
                    style={{ color: confirmDelete ? '#fff' : '#F27979' }}
                  >
                    {confirmDelete ? 'Confirmer la suppression' : 'Supprimer'}
                  </span>
                </motion.button>
              </div>
              </>)}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
