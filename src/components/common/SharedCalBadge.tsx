// Marques d'une tâche de calendrier partagé : pastille rouge (nouveauté) et « 👥 Potes · 2/4 » (qui l'a faite)
import { Users } from 'lucide-react';
import type { TaskItem } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { metaOf, progressOfAll, useShared } from '@/lib/shared';

export const NEWS_RED = '#FF3B30';

/** Pastille rouge ; `ring` : couleur du fond, pour la détacher d'un rond coloré */
export function NewsDot({ size = 9, ring, className = '' }: { size?: number; ring?: string; className?: string }) {
  return <span role="img" aria-label="Nouveauté" className={`block flex-shrink-0 rounded-full ${className}`}
    style={{ width: size, height: size, backgroundColor: NEWS_RED, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }} />;
}

export function TaskNewsDot({ task, className }: { task: TaskItem; className?: string }) {
  const unread = useShared(s => !!task.sharedCal && s.unreadTasks.has(task.id.split('__')[0]));
  return unread ? <NewsDot className={className} /> : null;
}

export function SharedCalBadge({ task, date, done, short = false }: { task: TaskItem; date: string; done: boolean; short?: boolean }) {
  const cal = useAppStore(s => s.settings.sharedCalendars.find(c => c.id === task.sharedCal));
  const rows = useShared(s => (task.sharedCal ? s.rows[task.sharedCal] : undefined));
  const me = useShared(s => (task.sharedCal ? s.me[task.sharedCal] : undefined));
  if (!cal) return null;
  const meta = metaOf(cal, rows);
  const p = progressOfAll(rows, me, task, date, done);
  const total = p.done.length + p.todo.length;
  return (
    <span className="inline-flex min-w-0 max-w-[10rem] items-center gap-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
      <Users size={11} strokeWidth={2.4} color={meta.color} className="flex-shrink-0" aria-hidden />
      {task.sharedDeleted ? <span className="truncate">Supprimée par <strong>{task.sharedDeleted}</strong></span> : <>
        {!short && <strong className="truncate font-bold" style={{ color: 'var(--text-primary)' }}>{meta.name}</strong>}
        {total > 1 && <span className="flex-shrink-0 tabular-nums" aria-label={`Faite par ${p.done.length} personnes sur ${total}`}>{short ? '' : '· '}{p.done.length}/{total}</span>}
      </>}
    </span>
  );
}
