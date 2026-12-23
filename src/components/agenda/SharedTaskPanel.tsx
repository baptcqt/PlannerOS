// Fiche d'une tâche de calendrier partagé : ce qui a changé, qui l'a faite, suppression par un autre membre.
import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import type { TaskItem } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { closeShared, creatorOf, metaOf, nameOf, openShared, openSharedSheet, progressOfAll, useShared, type News } from '@/lib/shared';
import { formatDuration } from '@/lib/dateUtils';
import { NewsDot } from '@/components/common/SharedCalBadge';

const day = (d?: string) => (d ? format(parseISO(d), 'EEE d MMM', { locale: fr }) : 'sans date');
const hour = (h?: string) => h || 'sans heure';

function sentence(n: News, task: TaskItem): string {
  const on = n.date && task.recurrence !== 'none' ? ` (${day(n.date)})` : '';
  switch (n.k) {
    case 'new': return 'a ajouté cette tâche';
    case 'deleted': return 'a supprimé cette tâche';
    case 'restored': return 'a remis cette tâche';
    case 'done': return `a terminé la tâche${on}`;
    case 'step': return `a fait « ${task.subtasks.find(s => s.id === n.sub)?.title ?? 'une étape'} »${on}`;
    case 'title': return `a changé le nom : ${n.from} → ${n.to}`;
    case 'date': return `a changé la date : ${day(n.from)} → ${day(n.to)}`;
    case 'time': return `a changé l'heure : ${hour(n.from)} → ${hour(n.to)}`;
    case 'duration': return `a changé la durée : ${formatDuration(Number(n.from))} → ${formatDuration(Number(n.to))}`;
    case 'steps': return 'a modifié les étapes';
    case 'notes': return 'a modifié les notes';
    case 'recurrence': return 'a changé la répétition';
    case 'occurrence': return `a retiré le ${day(n.to)}`;
  }
}

/** Compteur « 2/4 » : un toucher affiche les noms */
export function PeopleCount({ task, date, mine, sub, label }: { task: TaskItem; date: string; mine: boolean; sub?: string; label?: string }) {
  const rows = useShared(s => s.rows[task.sharedCal!]);
  const me = useShared(s => s.me[task.sharedCal!]);
  const [open, setOpen] = useState(false);
  const { done, todo } = progressOfAll(rows, me, task, date, mine, sub);
  const total = done.length + todo.length;
  if (total < 2) return null;
  const names = (l: typeof done) => [...l].sort((a, b) => Number(b.me) - Number(a.me)).map(p => (p.me ? 'toi' : p.name)).join(', ');
  const others = done.filter(p => !p.me);
  return (
    <>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        aria-label={`${done.length} personne${done.length > 1 ? 's' : ''} sur ${total}, voir les noms`}
        className="tap44 flex min-h-[36px] flex-shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold tabular-nums"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>
        <Users size={14} aria-hidden /> {done.length}/{total}
      </button>
      {(open || (label === undefined && others.length > 0)) && (
        <p className="w-full pb-2.5 pl-11 pr-2 text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
          {open ? <>
            <span className="block">Fait : {done.length ? <strong style={{ color: 'var(--text-primary)' }}>{names(done)}</strong> : 'personne'}</span>
            {todo.length > 0 && <span className="block">Pas encore : {names(todo)}</span>}
          </> : <>Fait par <strong style={{ color: 'var(--text-primary)' }}>{others.length > 2 ? `${others[0].name} et ${others.length - 1} autres` : others.map(p => p.name).join(' et ')}</strong></>}
        </p>
      )}
    </>
  );
}

export function SharedTaskPanel({ task, date, done, onClose }: { task: TaskItem; date: string; done: boolean; onClose: () => void }) {
  const id = task.id.split('__')[0];
  const cal = useAppStore(s => s.settings.sharedCalendars.find(c => c.id === task.sharedCal));
  const rows = useShared(s => s.rows[task.sharedCal!]);
  const me = useShared(s => s.me[task.sharedCal!]);
  const unread = useShared(s => s.unreadTasks.has(id));
  const opened = useShared(s => (s.opened?.taskId === id ? s.opened.news : null));
  // Ouvrir la fiche éteint la pastille ; une nouveauté qui arrive pendant qu'elle est ouverte s'ajoute
  useEffect(() => { if (unread) openShared(id, task.sharedCal!); }, [unread, id, task.sharedCal]);
  useEffect(() => closeShared, [id]);
  if (!cal) return null;
  const meta = metaOf(cal, rows);
  const by = creatorOf(rows, id);
  const btn = 'min-h-[44px] flex-1 rounded-xl px-3 text-sm font-semibold';

  return (
    <div className="mt-4 space-y-2">
      <button type="button" onClick={() => openSharedSheet({ mode: 'manage', cal: cal.id })} className="flex min-h-[36px] items-center gap-2 text-left text-sm" style={{ color: 'var(--text-secondary)' }}>
        <Users size={16} color={meta.color} aria-hidden />
        <span><strong style={{ color: 'var(--text-primary)' }}>{meta.name}</strong>{by && ` · ajoutée par ${by === me ? 'toi' : nameOf(rows, by)}`}</span>
      </button>
      {!!opened?.length && (
        <ul className="space-y-1.5 rounded-2xl p-3.5" style={{ backgroundColor: 'var(--bg-secondary)' }} aria-label="Nouveautés">
          {opened.slice(-8).map((n, i) => (
            <li key={i} className="flex gap-2.5 text-sm leading-snug" style={{ color: 'var(--text-primary)' }}>
              <NewsDot size={8} className="mt-[6px]" />
              <span className="min-w-0 break-words"><strong>{nameOf(rows, n.by)}</strong> {sentence(n, task)}</span>
            </li>
          ))}
        </ul>
      )}
      {task.sharedDeleted ? (
        <div className="space-y-3 rounded-2xl p-4" style={{ backgroundColor: 'var(--bg-secondary)' }}>
          <p className="text-sm" style={{ color: 'var(--text-primary)' }}><strong>{task.sharedDeleted}</strong> a supprimé cette tâche. « Remettre » la remet pour tout le monde.</p>
          <div className="flex gap-2">
            <button type="button" className={btn} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
              onClick={() => void useAppStore.getState().updateTask(id, { sharedDeleted: undefined })}>Remettre</button>
            <button type="button" className={btn} style={{ backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' }}
              onClick={() => { void useAppStore.getState().deleteTask(id); onClose(); }}>OK</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 rounded-xl pl-4 pr-2" style={{ backgroundColor: 'var(--bg-secondary)', minHeight: 48 }}>
          <span className="flex-1 text-sm" style={{ color: 'var(--text-primary)' }}>Qui a terminé la tâche ?</span>
          <PeopleCount task={task} date={date} mine={done} label="task" />
        </div>
      )}
    </div>
  );
}
