// Carte de tâche interactive dans la timeline (drag vertical + complétion + détail)
import { motion, AnimatePresence } from 'framer-motion';
import { useState, useCallback, useMemo } from 'react';
import { Check, Repeat } from 'lucide-react';
import { SourceBadge } from '@/components/common/SourceBadge';
import { setOverride } from '@/lib/prefs';
import { isTrainEvent, TRAIN_CONFIRM_HOURS } from '@/lib/reminders';
import type { TaskItem } from '@/types';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { playCompletionSound } from '@/lib/audio';
import { formatDuration, subtaskDoneCount } from '@/lib/dateUtils';
import { DynamicIcon } from '@/components/common/DynamicIcon';

interface TaskCardProps {
  task: TaskItem;
  date: string;
  density: 'complete' | 'simplified' | 'minimal';
  onDetailOpen: (task: TaskItem) => void;
  /** Tâche déjà terminée dans le temps (heure de fin passée) : affichée en retrait */
  isPast?: boolean;
  /** Finie en avance : carte réduite jusqu'à cette heure de fin prévue (HH:mm) */
  doneEarlyPlannedEnd?: string;
  /** Remplace « Finie en avance · … » (ex. « Faite » une fois l'heure de fin passée) */
  collapsedLabel?: string;
}

function getCardHeight(durationMinutes: number, density: 'complete' | 'simplified' | 'minimal'): number {
  if (density === 'minimal') return 44;
  if (density === 'simplified') return Math.min(110, Math.max(54, durationMinutes * 0.5));
  return Math.min(240, Math.max(62, durationMinutes * 1.05));
}

export function TaskCard({ task, date, density, onDetailOpen, isPast = false, doneEarlyPlannedEnd, collapsedLabel }: TaskCardProps) {
  const { toggleTaskComplete, settings } = useAppStore(
    useShallow(state => ({
      toggleTaskComplete: state.toggleTaskComplete,
      settings: state.settings,
    }))
  );

  const { vibrateSuccess } = useHaptics();
  const [completing, setCompleting] = useState(false);

  const isCompleted =
    task.recurrence !== 'none'
      ? task.completedDates?.includes(date) ?? false
      : task.completed;

  const handleComplete = useCallback(async (e: React.MouseEvent | React.TouchEvent) => {
    // Événement importé : la case « fait » est gardée dans les préférences synchronisées
    if (task.source === 'calendar_ics') setOverride(task.id, { done: !task.completed });
    e.stopPropagation();
    if (completing) return;

    setCompleting(true);
    vibrateSuccess();

    if (settings.soundEnabled) {
      playCompletionSound(settings.soundPreset);
    }

    await toggleTaskComplete(task.id, date);
    setTimeout(() => setCompleting(false), 350);
  }, [task.id, date, completing, toggleTaskComplete, vibrateSuccess, settings.soundEnabled, settings.soundPreset]);

  const cardHeight = getCardHeight(task.durationMinutes, density);
  const showDuration = density !== 'minimal';
  const showNotes = density === 'complete' && Boolean(task.notes) && task.durationMinutes >= 45;
  const isICS = task.source === 'calendar_ics';
  // Train : la confirmation TGV Max est ouverte (48 h avant le départ) et pas encore faite
  const trainToConfirm = useMemo(() => {
    if (!settings.trainConfirmReminderEnabled || task.trainConfirmed || !task.startTime || !task.date || !isTrainEvent(task)) return false;
    const start = new Date(`${task.date}T${task.startTime}:00`).getTime();
    return Date.now() >= start - TRAIN_CONFIRM_HOURS * 3_600_000 && Date.now() < start;
  }, [settings.trainConfirmReminderEnabled, task]);

  // Finie en avance : une ligne compacte, le temps gagné apparaît en dessous
  // comme temps libre ; la carte reprend sa taille à l'heure de fin prévue.
  if (doneEarlyPlannedEnd && isCompleted) {
    return (
      <motion.div
        layout
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="flex items-center gap-3 px-3 py-1 select-none"
        onClick={() => onDetailOpen(task)}
      >
        <div className="w-11 flex-shrink-0 text-right">
          <span className="text-[11px] font-medium tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {task.startTime}
          </span>
        </div>
        <div className="flex w-11 flex-shrink-0 justify-center">
          <div className="flex h-7 w-7 items-center justify-center rounded-full" style={{ backgroundColor: task.color }}>
            <Check size={15} color="#FFFFFF" strokeWidth={3} />
          </div>
        </div>
        <div
          className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2 min-w-0 cursor-pointer"
          style={{ backgroundColor: `${task.color}18`, border: `1px solid ${task.color}40` }}
        >
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold truncate line-through" style={{ color: 'var(--text-secondary)' }}>
              {task.title}
            </p>
            <p className="text-[11px] font-medium" style={{ color: '#10B981' }}>
              {collapsedLabel ?? `Finie en avance · fin prévue ${doneEarlyPlannedEnd}`}
            </p>
          </div>
          <button
            type="button"
            onClick={handleComplete}
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full"
            aria-label="Marquer comme non terminée"
          >
            <div className="flex h-5 w-5 items-center justify-center rounded-full" style={{ backgroundColor: task.color }}>
              <Check size={12} color="#FFFFFF" strokeWidth={3} />
            </div>
          </button>
        </div>
      </motion.div>
    );
  }

  // Minimaliste : une ligne par tâche (heure · titre · case)
  if (density === 'minimal') {
    return (
      <motion.div
        layout
        className="flex items-center gap-3 px-3 py-0.5 select-none"
        style={{ opacity: isCompleted ? 0.58 : isPast ? 0.5 : 1 }}
        onClick={() => onDetailOpen(task)}
      >
        <div className="w-11 flex-shrink-0 text-right">
          <span className="text-[11px] font-medium tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {task.startTime ?? (task.isAllDay ? 'Jour' : '')}
          </span>
        </div>
        <div
          className="flex flex-1 items-center gap-2.5 rounded-xl pl-3 pr-1 min-w-0 cursor-pointer"
          style={{ backgroundColor: 'var(--bg-secondary)', borderLeft: `3px solid ${task.color}`, minHeight: 44 }}
        >
          <DynamicIcon name={task.icon} size={15} color={task.color} />
          <span
            className="flex-1 truncate text-sm font-semibold"
            style={{
              color: isCompleted ? 'var(--text-secondary)' : 'var(--text-primary)',
              textDecoration: isCompleted ? 'line-through' : 'none',
            }}
          >
            {task.title}
          </span>
          <button
            type="button"
            onClick={handleComplete}
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full"
            aria-label={isCompleted ? 'Marquer comme non terminée' : 'Marquer comme terminée'}
          >
            <div
              className="flex h-5 w-5 items-center justify-center rounded-full border-2"
              style={{ borderColor: task.color, backgroundColor: isCompleted ? task.color : 'transparent' }}
            >
              {isCompleted && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
            </div>
          </button>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: isCompleted ? 0.58 : isPast ? 0.5 : 1, x: 0 }}
      // Pas de glisser-déposer : sur mobile, faire défiler la liste déplaçait
      // des tâches par erreur. On décale une tâche depuis sa fiche.
      className="flex items-stretch gap-3 px-3 py-1.5 select-none"
      onClick={() => onDetailOpen(task)}
      style={{ minHeight: `${cardHeight}px` }}
    >
      {/* Colonne horaire à gauche (style Structured) */}
      <div className="w-11 flex-shrink-0 pt-3 text-right">
        <span className="text-[11px] font-medium tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          {task.startTime ?? (task.isAllDay ? 'Jour' : '')}
        </span>
      </div>

      {/* Rail vertical + badge circulaire 44px */}
      <div className="flex flex-col items-center flex-shrink-0 w-11">
        <div
          className="flex h-11 w-11 items-center justify-center rounded-full flex-shrink-0 shadow-sm"
          style={{
            backgroundColor: `${task.color}25`,
            border: `2px solid ${task.color}45`,
          }}
        >
          <DynamicIcon name={task.icon} size={20} color={task.color} />
        </div>

        <div
          className="w-0.5 flex-1 mt-1 rounded-full opacity-25"
          style={{ backgroundColor: task.color, minHeight: '10px' }}
        />
      </div>

      {/* Contenu principal de la tâche */}
      <motion.div
        className="flex flex-1 items-center gap-2 rounded-2xl px-3.5 py-2.5 cursor-pointer"
        style={{
          backgroundColor: 'var(--bg-secondary)',
          border: isICS ? `1.5px dashed ${task.color}55` : '1px solid var(--border-subtle)',
        }}
        whileTap={{ scale: 0.985 }}
      >
        <div className="flex flex-1 flex-col gap-0.5 overflow-hidden">
          {/* Ligne durée + récurrence + énergie (l'heure est dans la colonne de gauche) */}
          {(
            <div className="flex items-center gap-1.5 flex-wrap">
              {task.recurrence !== 'none' && (
                <Repeat size={11} style={{ color: 'var(--text-secondary)' }} />
              )}
              {isICS && <SourceBadge task={task} />}
              {trainToConfirm && (
                <span className="rounded-full px-1.5 py-px text-[10px] font-bold" style={{ backgroundColor: '#FF9F0A26', color: '#FF9F0A' }}>TGV Max à confirmer</span>
              )}
              {showDuration && (
                <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  ({formatDuration(task.durationMinutes)})
                </span>
              )}
              {settings.energyMonitorEnabled && task.energyLevel > 0 && density === 'complete' && (
                <span className="text-[10px]">
                  {'🔥'.repeat(task.energyLevel)}
                </span>
              )}
              {settings.energyMonitorEnabled && task.energyLevel === -1 && density === 'complete' && (
                <span className="text-[10px]">⚡</span>
              )}
            </div>
          )}

          {/* Titre */}
          <span
            className="text-[15px] font-semibold leading-snug line-clamp-2"
            style={{
              color: isCompleted ? 'var(--text-secondary)' : 'var(--text-primary)',
              textDecoration: isCompleted ? 'line-through' : 'none',
            }}
          >
            {task.title}
          </span>

          {/* Notes (mode complet) */}
          {showNotes && (
            <span className="text-xs line-clamp-1 opacity-75" style={{ color: 'var(--text-secondary)' }}>
              {task.notes}
            </span>
          )}

          {/* Sous-tâches */}
          {density === 'complete' && task.subtasks.length > 0 && (
            <div className="flex items-center gap-1.5 mt-1">
              <div className="h-1 flex-1 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--border-subtle)' }}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.round((subtaskDoneCount(task, date) / task.subtasks.length) * 100)}%`,
                    backgroundColor: task.color,
                  }}
                />
              </div>
              <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                {subtaskDoneCount(task, date)}/{task.subtasks.length}
              </span>
            </div>
          )}
        </div>

        {/* Cercle de complétion tactile ≥ 44px (pas pour un événement importé : lecture seule) */}
        {<motion.button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onClick={handleComplete}
          whileTap={{ scale: 0.85 }}
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full"
          aria-label={isCompleted ? 'Marquer comme non terminée' : 'Marquer comme terminée'}
        >
          <div
            className="flex h-6 w-6 items-center justify-center rounded-full border-2 transition-colors"
            style={{
              borderColor: task.color,
              backgroundColor: isCompleted ? task.color : 'transparent',
            }}
          >
            <AnimatePresence mode="wait">
              {isCompleted && (
                <motion.div
                  key="checked"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                >
                  <Check size={14} strokeWidth={3} color="#FFFFFF" />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.button>}
      </motion.div>
    </motion.div>
  );
}
