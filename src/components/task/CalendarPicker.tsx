// À qui est la tâche : « Moi » ou un calendrier partagé. Masqué tant qu'il n'y a aucun calendrier partagé.
import { Lock, UserRound, Users } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { metaOf, useShared } from '@/lib/shared';
import { onColor } from '@/lib/contrast';

export function CalendarPicker({ selected, locked, onSelect }: { selected?: string; locked: boolean; onSelect: (cal: string | undefined, color?: string) => void }) {
  const cals = useAppStore(s => s.settings.sharedCalendars);
  const rows = useShared(s => s.rows);
  const accent = useAppStore(s => s.settings.accentColor);
  if (!cals.length) return null;
  const all = [{ id: undefined as string | undefined, name: 'Moi', color: accent }, ...cals.map(c => ({ id: c.id as string | undefined, ...metaOf(c, rows[c.id]) }))];
  // Une tâche déjà partagée reste dans son calendrier (la retirer la supprimerait chez les autres)
  const shown = locked ? all.filter(c => c.id === selected) : all;
  return (
    <div>
      <h4 className="mb-2.5 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>Calendrier</h4>
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 scroll-touch" style={{ scrollbarWidth: 'none' }}>
        {shown.map(c => {
          const on = c.id === selected;
          const ink = on ? onColor(c.color) : c.color;
          return (
            <button key={c.id ?? 'me'} type="button" disabled={locked} aria-pressed={on} onClick={() => onSelect(c.id, c.id ? c.color : undefined)}
              className="tap44 flex flex-shrink-0 items-center gap-1.5 rounded-full py-2 pl-3 pr-3.5 text-sm font-semibold"
              style={{ backgroundColor: on ? c.color : 'var(--bg-secondary)', color: on ? onColor(c.color) : 'var(--text-primary)' }}>
              {c.id ? <Users size={15} color={ink} /> : <UserRound size={15} color={ink} />} {c.name} {locked && <Lock size={12} color={ink} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
