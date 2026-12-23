// Fiche détaillée d'une tâche (bottom sheet avec ajustement rapide -15/+15m, Focus, sous-tâches)
import { EnergyIcon } from '@/components/common/EnergyIcon';
import { onColor } from '@/lib/contrast';
import { motion, AnimatePresence, useDragControls } from 'framer-motion';
import { useState, useEffect } from 'react';
import { addDays, parseISO } from 'date-fns';
import {
  X, Trash2, Copy, Inbox, Clock, Calendar, Zap,
  Edit3, ChevronRight, CheckSquare, Square, Play, Minus, Plus, ArrowRight, Sparkles, Trophy, ExternalLink, BookmarkPlus, Hourglass, ListPlus, Check, Share2
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { TaskItem, SubTask } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { templateFromTask } from '@/lib/templates';
import { cleanName, MAX_NAME, shareTask, toShared } from '@/lib/share';
import { useOverflow } from '@/lib/overflow';
import { playCompletionSound } from '@/lib/audio';
import { formatDuration, timeToMinutes, minutesToTime, toLocalDateStr, recurrenceLabel, isSubtaskDone } from '@/lib/dateUtils';
import { SharedByBadge } from '@/components/common/SharedByBadge';
import { PeopleCount, SharedTaskPanel } from './SharedTaskPanel';
import { useShared } from '@/lib/shared';
import { NewsDot } from '@/components/common/SharedCalBadge';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { ImportedEventPanel } from './ImportedEventPanel';
import { BottomSheet, SHEET_LARGE } from '@/components/sport/BottomSheet';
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

/** La question de portée s'ouvre en haut de la fiche : on y remonte si l'action touchée est plus bas */
const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

interface PendingAction {
  label: string;
  run: (scope: Scope) => Promise<void>;
  /** Pour la suppression de la série : action destructive mise en évidence */
  destructiveSeries?: boolean;
}

const ENERGY_LABELS: Record<number, string> = {
  [-1]: 'Recharge (-1)',
  0: 'Neutre (0)',
  1: 'Faible (1)',
  2: 'Modéré (2)',
  3: 'Élevé (3)',
};

export function TaskDetailSheet({ task, date, onClose, onReplace }: TaskDetailSheetProps) {
  const {
    tasks, deleteTask, duplicateTask, moveTaskToInbox,
    openEditModal, startFocus, updateTask, rescheduleTask, settings,
    excludeOccurrence, detachOccurrence, toggleTaskComplete, updateSettings,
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
      toggleTaskComplete: state.toggleTaskComplete,
      updateSettings: state.updateSettings,
    }))
  );
  const { vibrateLight, vibrateMedium, vibrateError, vibrateSuccess } = useHaptics();
  const [editingSub, setEditingSub] = useState<string | null>(null);
  const openOverflow = useOverflow(s => s.open);
  const dragControls = useDragControls();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [splitting, setSplitting] = useState(false);
  const [splitNote, setSplitNote] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const [askName, setAskName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  const openedNews = useShared(s => s.opened);

  // Réinitialiser les confirmations quand on ouvre une autre tâche
  useEffect(() => {
    setConfirmDelete(false);
    setPending(null);
    setSplitNote(null);
    setShareNote(null);
    setAskName(false);
  }, [task?.id]);

  if (!task) return null;

  // Récupérer la version la plus fraîche depuis le store (pour les sous-tâches ou horaires)
  const baseId = task.id.includes('__') ? task.id.split('__')[0] : task.id;
  const liveTask = tasks.find(t => t.id === baseId) ?? task;

  const isRecurring = liveTask.recurrence !== 'none';
  const taskDone = isRecurring ? (liveTask.completedDates ?? []).includes(task.id.includes('__') ? task.id.split('__')[1] : date) : liveTask.completed;
  const isICS = liveTask.source === 'calendar_ics';
  const tplOf = (settings.templates ?? []).find(t => t.id === liveTask.templateId);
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

  const handleShare = (name: string | null) => {
    vibrateLight();
    // Premier partage : on demande une seule fois le nom à afficher
    if (name === null) { setAskName(true); return; }
    if (name !== settings.displayName) void updateSettings({ displayName: name });
    setAskName(false);
    withScope({
      label: 'Partager',
      run: async (scope) => {
        setPending(null);
        const result = await shareTask(toShared(liveTask, name, scope === 'occurrence' ? occurrenceDate : undefined));
        setShareNote(result === 'copied' ? 'Lien copié : colle-le dans un message.' : result === 'error' ? 'Partage impossible sur cet appareil.' : null);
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
    const recurring = liveTask.recurrence !== 'none';
    const wasDone = isSubtaskDone(liveTask, subtask.id, occurrenceDate);
    const doneIds = liveTask.subtasks.filter(s => isSubtaskDone(liveTask, s.id, occurrenceDate)).map(s => s.id);
    const nextIds = wasDone ? doneIds.filter(id => id !== subtask.id) : [...doneIds, subtask.id];
    if (recurring) {
      // Tâche récurrente : la coche ne vaut que pour cette occurrence
      await updateTask(liveTask.id, { subtaskDates: { ...(liveTask.subtaskDates ?? {}), [occurrenceDate]: nextIds } });
    } else {
      await updateTask(liveTask.id, { subtasks: liveTask.subtasks.map(s => s.id === subtask.id ? { ...s, completed: !s.completed } : s) });
    }
    // La tâche suit ses sous-tâches : toutes cochées → cochée ; une décochée → décochée
    const taskDone = recurring ? (liveTask.completedDates ?? []).includes(occurrenceDate) : liveTask.completed;
    const allDone = nextIds.length === liveTask.subtasks.length;
    if (allDone !== taskDone) {
      if (allDone) {
        vibrateSuccess();
        if (settings.soundEnabled) playCompletionSound(settings.soundPreset);
      }
      await toggleTaskComplete(liveTask.id, occurrenceDate);
    }
  };

  const renameSubtask = async (id: string, title: string) => {
    setEditingSub(null);
    const t = title.trim();
    const cur = liveTask.subtasks.find(s => s.id === id);
    if (!cur || t === cur.title) return;
    // Texte vidé : la sous-tâche est supprimée
    await updateTask(liveTask.id, { subtasks: t ? liveTask.subtasks.map(s => s.id === id ? { ...s, title: t } : s) : liveTask.subtasks.filter(s => s.id !== id) });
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
            // Glisser l'en-tête vers le bas pour fermer (comme les autres feuilles)
            drag="y"
            dragListener={false}
            dragControls={dragControls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.7 }}
            onDragEnd={(_, info) => { if (info.offset.y > 110 || info.velocity.y > 600) onClose(); }}
            className="fixed bottom-0 left-0 right-0 z-50 flex flex-col overflow-hidden rounded-t-3xl pb-safe mx-auto max-w-[var(--sheet-w)]"
            style={{ backgroundColor: 'var(--bg-card)', height: SHEET_LARGE }}
          >
            {/* En-tête coloré : on le tire vers le bas pour fermer */}
            <div
              className="flex-shrink-0"
              style={{ backgroundColor: `${liveTask.color}25`, touchAction: 'none' }}
              onPointerDown={e => dragControls.start(e)}
            >
            <div className="flex justify-center pt-2">
              <div className="h-1 w-10 rounded-full opacity-30" style={{ backgroundColor: 'var(--text-secondary)' }} />
            </div>
            <div className="flex items-center gap-4 px-5 pb-4 pt-2">
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl flex-shrink-0"
                style={{ backgroundColor: `${liveTask.color}30` }}
              >
                <DynamicIcon name={liveTask.icon} size={28} color={liveTask.color} />
              </div>

              <div className="flex-1 overflow-hidden">
                <h2 className="text-xl font-bold leading-tight break-words" style={{ color: 'var(--text-primary)' }}>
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
                onPointerDown={e => e.stopPropagation()}
                className="flex h-11 w-11 items-center justify-center rounded-full"
                style={{ backgroundColor: 'var(--bg-secondary)' }}
                aria-label="Fermer"
              >
                <X size={18} style={{ color: 'var(--text-secondary)' }} />
              </motion.button>
            </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto scroll-touch px-5 pb-8">
              {isICS ? (
                <ImportedEventPanel task={liveTask} date={date} onClose={onClose} />
              ) : (<>
              {/* Choix de portée pour une tâche récurrente */}
              {pending && (
                <div
                  ref={reveal}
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
                    className="w-full rounded-xl py-3 text-sm font-semibold"
                    style={{ backgroundColor: liveTask.color, color: onColor(liveTask.color) }}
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

              {liveTask.sharedCal && <SharedTaskPanel key={liveTask.id} task={liveTask} date={occurrenceDate} done={taskDone} onClose={onClose} />}
              {!liveTask.sharedDeleted && (<>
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
                    className="mt-4 flex w-full items-center justify-center gap-2.5 rounded-2xl px-4 py-3.5 min-h-[48px] text-[15px] font-semibold"
                    style={{ backgroundColor: liveTask.color, color: onColor(liveTask.color) }}
                  >
                    {past ? <Trophy size={18} /> : <ExternalLink size={18} />}
                    {past ? 'Voir performances' : 'Ouvrir Hevy'}
                  </motion.button>
                );
              })()}

              {/* Focus + ajouter les étapes à la file de la boîte (copie sans horaire : pas de minuteur lié à l'agenda) */}
              {(() => {
                // Toute tâche à étapes sauf les événements importés (une tâche créée par l'IA compte aussi)
                const canQueue = liveTask.source !== 'calendar_ics' && !liveTask.anchor;
                const inQueue = canQueue && tasks.some(t => t.fromTaskId === liveTask.id && t.date === null && !t.completed && t.queued && t.subtasks.some(x => !x.completed));
                const addToQueue = async () => {
                  if (inQueue) return;
                  vibrateLight();
                  const now = Date.now();
                  await useAppStore.getState().importTasksBulk([{
                    ...liveTask, id: generateId(), date: null, startTime: null, isAllDay: false, recurrence: 'none', recurrenceDays: undefined,
                    alerts: [], completed: false, completedDates: [], completionTimes: undefined, fixedTime: undefined, anchor: undefined, sharedCal: undefined, sharedDeleted: undefined,
                    externalId: undefined, feedId: undefined, focusMode: undefined, queued: true, fromTaskId: liveTask.id, source: 'user',
                    // Avec étapes : leurs noms ; sans étapes : une seule étape au nom de la tâche
                    subtasks: liveTask.subtasks.length ? liveTask.subtasks.map(x => ({ id: generateId(), title: x.title, completed: false })) : [{ id: generateId(), title: liveTask.title, completed: false, solo: true }],
                    createdAt: now, updatedAt: now,
                  }]);
                };
                return (
                  <div className="mt-4 flex gap-2">
                    <motion.button type="button" whileTap={{ scale: 0.97 }} onClick={handleFocus}
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-[15px] font-semibold"
                      style={{ backgroundColor: `${settings.accentColor}22`, color: 'var(--accent-ink)' }}>
                      <Play size={16} /> Mode Focus
                    </motion.button>
                    {canQueue && (
                      <motion.button type="button" whileTap={{ scale: 0.97 }} onClick={() => void addToQueue()} disabled={inQueue}
                        className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-[15px] font-semibold"
                        style={{ backgroundColor: 'var(--bg-secondary)', color: inQueue ? 'var(--text-secondary)' : 'var(--text-primary)' }}>
                        {inQueue ? <Check size={16} /> : <ListPlus size={16} />} {inQueue ? 'Dans la file' : 'Ajouter à la file'}
                      </motion.button>
                    )}
                  </div>
                );
              })()}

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
              {/* Ça déborde : rallonger la tâche et décaler ce qui suit (aperçu avant d'appliquer) */}
              {liveTask.startTime && !liveTask.isAllDay && !isICS && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => { onClose(); openOverflow(liveTask, occurrenceDate); }}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold min-h-[44px]"
                  style={{ backgroundColor: `${liveTask.color}22`, color: 'var(--text-primary)' }}
                >
                  <Hourglass size={14} style={{ color: liveTask.color }} /> Ça déborde : rallonger et décaler la suite
                </motion.button>
              )}

              {/* Infos */}
              <div className="mt-4 space-y-2">
                {liveTask.sharedBy && <SharedByBadge name={liveTask.sharedBy} long />}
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
                      <span className="inline-flex items-center gap-1.5"><EnergyIcon level={liveTask.energyLevel} size={13} />{ENERGY_LABELS[liveTask.energyLevel] ?? '—'}</span>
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
                    {liveTask.subtasks.map(subtask => {
                      const done = isSubtaskDone(liveTask, subtask.id, occurrenceDate);
                      return (
                        <div key={subtask.id} className="flex w-full flex-wrap items-center gap-x-1 rounded-xl pr-2 min-h-[44px]" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                          {/* La case coche, le texte se modifie */}
                          <motion.button type="button" whileTap={{ scale: 0.9 }} onClick={() => void handleSubtaskToggle(subtask)}
                            className="flex h-11 w-11 flex-shrink-0 items-center justify-center" aria-label={done ? 'Décocher' : 'Cocher'}>
                            {done ? <CheckSquare size={18} style={{ color: liveTask.color }} /> : <Square size={18} style={{ color: 'var(--text-secondary)' }} />}
                          </motion.button>
                          {editingSub === subtask.id ? (
                            <input
                              autoFocus
                              defaultValue={subtask.title}
                              onBlur={e => void renameSubtask(subtask.id, e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditingSub(null); }}
                              className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none"
                              style={{ color: 'var(--text-primary)' }}
                              aria-label="Modifier la sous-tâche"
                            />
                          ) : (
                            <button type="button" onClick={() => setEditingSub(subtask.id)}
                              className="min-w-0 flex-1 py-2 text-left text-sm"
                              style={{ color: done ? 'var(--text-secondary)' : 'var(--text-primary)', textDecoration: done ? 'line-through' : 'none' }}>
                              {subtask.title}
                            </button>
                          )}
                          {liveTask.sharedCal && openedNews?.taskId === liveTask.id && openedNews.news.some(n => n.k === 'step' && n.sub === subtask.id) && <NewsDot className="mr-1" />}
                          {liveTask.sharedCal && <PeopleCount task={liveTask} date={occurrenceDate} mine={done} sub={subtask.id} />}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Découpage en petites étapes */}
              {settings.labsEnabled && (<motion.button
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
              </motion.button>)}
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

                {/* Modèle : la tâche devient prête à replanifier en un toucher */}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  disabled={!!tplOf}
                  onClick={() => {
                    const tpl = templateFromTask(liveTask);
                    void updateSettings({ templates: [...(settings.templates ?? []), tpl] });
                    void updateTask(liveTask.id, { templateId: tpl.id });
                    vibrateMedium();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-4 py-3 min-h-[46px]"
                  style={{ backgroundColor: 'var(--bg-secondary)' }}
                >
                  <BookmarkPlus size={18} style={{ color: tplOf ? liveTask.color : 'var(--text-secondary)' }} />
                  <span className="text-sm flex-1 text-left" style={{ color: 'var(--text-primary)' }}>
                    {tplOf ? `Modèle « ${tplOf.title} »` : 'Enregistrer comme modèle'}
                  </span>
                </motion.button>

                {!liveTask.sharedCal && <motion.button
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
                </motion.button>}

                {/* Partage par lien : la personne reçoit une copie, sans compte ni serveur */}
                {!liveTask.anchor && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => handleShare(settings.displayName)}
                    className="flex w-full items-center gap-3 rounded-xl px-4 py-3 min-h-[46px]"
                    style={{ backgroundColor: 'var(--bg-secondary)' }}
                  >
                    <Share2 size={18} style={{ color: 'var(--text-secondary)' }} />
                    <span className="flex-1 text-left">
                      <span className="block text-sm" style={{ color: 'var(--text-primary)' }}>Partager la tâche</span>
                      <span className="block text-xs" role="status" style={{ color: 'var(--text-secondary)' }}>
                        {shareNote ?? `Lien avec l'horaire${liveTask.subtasks.length ? ', les étapes' : ''}${liveTask.notes ? ' et tes notes' : ''}`}
                      </span>
                    </span>
                  </motion.button>
                )}
                <BottomSheet open={askName} onClose={() => setAskName(false)} size="compact" z={80}>
                  <form onSubmit={e => { e.preventDefault(); handleShare(cleanName(nameDraft)); }} className="space-y-3 px-5 pb-6">
                    <label className="block text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                      Quel nom afficher à la personne ?
                      <input autoFocus value={nameDraft} maxLength={MAX_NAME} onChange={e => setNameDraft(e.target.value)}
                        placeholder="Prénom ou pseudo" autoComplete="nickname" enterKeyHint="send"
                        className="mt-3 w-full rounded-2xl px-4 py-3 text-[16px] font-normal outline-none" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }} />
                    </label>
                    <button type="submit" className="min-h-[48px] w-full rounded-2xl py-3 text-[15px] font-semibold" style={{ backgroundColor: settings.accentColor, color: 'var(--on-accent)' }}>
                      {cleanName(nameDraft) ? `Partager en tant que ${cleanName(nameDraft)}` : 'Partager sans nom'}
                    </button>
                    <p className="text-center text-[13px]" style={{ color: 'var(--text-secondary)' }}>Demandé une seule fois. Modifiable dans Paramètres › Ton nom.</p>
                  </form>
                </BottomSheet>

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
                    {confirmDelete ? (liveTask.sharedCal ? 'Supprimer pour tout le monde ?' : 'Confirmer la suppression') : 'Supprimer'}
                  </span>
                </motion.button>
              </div>
              </>)}
              </>)}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
