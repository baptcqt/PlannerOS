// Tâches qui se chevauchent : affichées côte à côte en cartes réduites.
// Au-delà de 2, un bouton « Afficher plus » révèle les autres.
import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Layers } from 'lucide-react';
import type { TaskItem, DisplayDensity } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { playCompletionSound } from '@/lib/audio';
import { minutesToTime, timeToMinutes } from '@/lib/dateUtils';
import { SourceBadge } from '@/components/common/SourceBadge';
import { setOverride } from '@/lib/prefs';
import { DynamicIcon } from '@/components/common/DynamicIcon';

const VISIBLE = 2;

interface OverlapGroupProps {
  tasks: TaskItem[];
  date: string;
  onDetailOpen: (task: TaskItem) => void;
  /** Créneau passé ou entièrement fait : cartes réduites et en retrait */
  compact?: boolean;
  density?: DisplayDensity;
}

/** Hauteur selon la durée : une tâche de 15 min n'a pas besoin d'une grande carte */
function cardMinHeight(durationMinutes: number, compact: boolean, density: DisplayDensity): number {
  if (density === 'minimal') return 44;
  if (compact || density === 'simplified') return 56;
  if (durationMinutes <= 20) return 64;
  if (durationMinutes <= 45) return 78;
  return 92;
}

function isDone(task: TaskItem, date: string): boolean {
  return task.recurrence !== 'none' ? task.completedDates?.includes(date) ?? false : task.completed;
}

export function OverlapGroup({ tasks, date, onDetailOpen, compact = false, density = 'complete' }: OverlapGroupProps) {
  const minimal = density === 'minimal';
  const toggleTaskComplete = useAppStore(state => state.toggleTaskComplete);
  const settings = useAppStore(state => state.settings);
  const { vibrateSuccess } = useHaptics();
  const [expanded, setExpanded] = useState(false);

  const shown = expanded ? tasks : tasks.slice(0, VISIBLE);
  const hidden = tasks.length - VISIBLE;

  const complete = async (task: TaskItem) => {
    if (task.source === 'calendar_ics') setOverride(task.id, { done: !task.completed });
    if (!isDone(task, date)) {
      vibrateSuccess();
      if (settings.soundEnabled) playCompletionSound(settings.soundPreset);
    }
    await toggleTaskComplete(task.id, date);
  };

  return (
    <div className="flex gap-3 px-3 py-1.5">
      <div className="w-11 flex-shrink-0 pt-2 text-right">
        <span className="text-[11px] font-medium tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          {tasks[0].startTime}
        </span>
      </div>

      <div className="flex-1 min-w-0">
        <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
          <Layers size={12} /> {tasks.length} tâches en même temps
          {compact && tasks.every(t => isDone(t, date)) && ' · toutes faites ✓'}
        </p>

        <div className="grid grid-cols-2 gap-2">
          {shown.map(task => {
            const done = isDone(task, date);
            const isICS = task.source === 'calendar_ics';
            const end = minutesToTime(timeToMinutes(task.startTime!) + task.durationMinutes);
            return (
              <motion.div
                key={task.id}
                layout
                whileTap={{ scale: 0.97 }}
                onClick={() => onDetailOpen(task)}
                className={`relative flex cursor-pointer flex-col gap-1 select-none ${minimal ? 'rounded-xl px-2.5 py-1.5' : 'rounded-2xl p-2.5'}`}
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  borderLeft: `4px ${isICS ? 'dashed' : 'solid'} ${task.color}`,
                  opacity: done ? 0.58 : compact ? 0.5 : 1,
                  minHeight: cardMinHeight(task.durationMinutes, compact, density),
                }}
              >
                {!minimal && (
                  <div className="flex items-center gap-1.5 pr-8">
                    <DynamicIcon name={task.icon} size={15} color={task.color} />
                    <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      {task.startTime}–{end}
                    </span>
                    {isICS && <SourceBadge task={task} size={11} />}
                  </div>
                )}
                <span
                  className={`text-[13px] font-semibold leading-snug pr-8 ${minimal ? 'truncate my-auto' : 'line-clamp-2'}`}
                  style={{
                    color: done ? 'var(--text-secondary)' : 'var(--text-primary)',
                    textDecoration: done ? 'line-through' : 'none',
                  }}
                >
                  {task.title}
                </span>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    void complete(task);
                  }}
                  className={`absolute right-1 flex h-9 w-9 items-center justify-center rounded-full ${minimal ? 'top-1/2 -translate-y-1/2' : 'top-1'}`} 
                  aria-label={done ? 'Marquer comme non terminée' : 'Marquer comme terminée'}
                >
                  <div
                    className="flex h-5 w-5 items-center justify-center rounded-full border-2"
                    style={{ borderColor: task.color, backgroundColor: done ? task.color : 'transparent' }}
                  >
                    {done && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                  </div>
                </button>
              </motion.div>
            );
          })}
        </div>

        {hidden > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            className="mt-2 w-full rounded-xl py-2 text-xs font-semibold"
            style={{ backgroundColor: 'var(--bg-secondary)', color: settings.accentColor }}
          >
            {expanded ? 'Réduire' : `Afficher plus (+${hidden})`}
          </button>
        )}
      </div>
    </div>
  );
}
