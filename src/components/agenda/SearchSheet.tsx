// Recherche dans les tâches (titre, notes, lieu, étapes) : toucher un résultat ouvre le bon jour et la fiche.
import { useMemo, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { enUS, fr } from 'date-fns/locale';
import { Search } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { getTasksForDate, toLocalDateStr } from '@/lib/dateUtils';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { BottomSheet } from '@/components/sport/BottomSheet';
import type { TaskItem } from '@/types';

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const MAX = 40, AHEAD = 60;

/** Jour à ouvrir : la prochaine fois pour une tâche qui se répète */
function dayOf(t: TaskItem, today: string): string | null {
  if (t.recurrence === 'none' || !t.date) return t.date;
  const from = parseISO(t.date > today ? t.date : today);
  for (let i = 0; i <= AHEAD; i++) { const d = toLocalDateStr(addDays(from, i)); if (getTasksForDate([t], d).length) return d; }
  return t.date;
}

export function SearchSheet({ open, onClose, onOpen }: { open: boolean; onClose: () => void; onOpen: (id: string, date: string | null) => void }) {
  return <BottomSheet open={open} onClose={onClose}><Results onOpen={onOpen} /></BottomSheet>;
}

function Results({ onOpen }: { onOpen: (id: string, date: string | null) => void }) {
  const tasks = useAppStore(s => s.tasks);
  const locale = useAppStore(s => s.settings.language) === 'en' ? enUS : fr;
  const [q, setQ] = useState('');
  const today = toLocalDateStr();
  const found = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return tasks.filter(t => !t.anchor && !t.fromTaskId && words.every(w => plain([t.title, t.notes, t.location, ...t.subtasks.map(s => s.title)].join(' ')).includes(w)))
      .slice(0, 300).map(t => ({ t, date: dayOf(t, today) }))
      // À venir d'abord (le plus proche en tête), puis le passé du plus récent au plus ancien, puis la Boîte
      .sort((a, b) => {
        const k = (d: string | null) => (d === null ? 2 : d >= today ? 0 : 1), ka = k(a.date), kb = k(b.date);
        return ka - kb || (ka === 1 ? b.date!.localeCompare(a.date!) : (a.date ?? '').localeCompare(b.date ?? ''));
      }).slice(0, MAX);
  }, [q, tasks, today]);
  return (
    <div className="px-5 pb-10">
      <label className="sticky top-0 z-[1] flex items-center gap-2.5 rounded-2xl px-3.5" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}>
        <Search size={18} />
        <input autoFocus type="search" enterKeyHint="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Rechercher" aria-label="Rechercher une tâche"
          className="min-h-[48px] min-w-0 flex-1 bg-transparent outline-none" style={{ color: 'var(--text-primary)' }} />
      </label>
      {!!q.trim() && !found.length && <p className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>Aucune tâche trouvée</p>}
      <div className="pt-2">
        {found.map(({ t, date }) => (
          <button key={t.id} type="button" onClick={() => onOpen(t.id, date)} className="flex min-h-[56px] w-full items-center gap-3 text-left" style={{ borderBottom: '1px solid var(--glass-line)' }}>
            <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: `${t.color}26` }}><DynamicIcon name={t.icon} size={17} color={t.color} /></span>
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold" style={{ color: t.completed ? 'var(--text-secondary)' : 'var(--text-primary)', textDecoration: t.completed ? 'line-through' : 'none' }}>{t.title}</span>
            <span className="flex-shrink-0 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              {date ? `${format(parseISO(date), date.slice(0, 4) === today.slice(0, 4) ? 'EEE d MMM' : 'd MMM yyyy', { locale })}${t.startTime && !t.isAllDay ? ` · ${t.startTime}` : ''}` : 'Boîte'}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
