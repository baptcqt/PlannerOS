// Barre du bas de l'Agenda, en verre : aujourd'hui à gauche, calendriers / file / recherche au centre.
// Le bouton + (coloré) reste à droite dans toute l'app : voir BottomNav.
import { CalendarDays, ListVideo, Search } from 'lucide-react';
import { motion } from 'framer-motion';
import { format, parseISO } from 'date-fns';
import { enUS, fr } from 'date-fns/locale';

export function AgendaBar({ today, english, raised, filtered, onToday, onCalendars, onQueue, onSearch }: {
  today: string; english: boolean;
  /** Barre d'onglets affichée (option) : on se place au-dessus */
  raised: boolean;
  /** Des calendriers sont masqués */
  filtered: boolean;
  onToday: () => void; onCalendars: () => void; onQueue: () => void; onSearch: () => void;
}) {
  const d = parseISO(today), locale = english ? enUS : fr;
  const items = [
    { label: 'Calendriers', Icon: CalendarDays, run: onCalendars, dot: filtered },
    { label: 'Ouvrir la file', Icon: ListVideo, run: onQueue, dot: false },
    { label: 'Rechercher', Icon: Search, run: onSearch, dot: false },
  ];
  return (
    <div className={`pointer-events-none fixed inset-x-0 z-40 flex justify-center rail:left-[88px] ${raised ? 'mb-[64px] rail:mb-0' : ''}`} style={{ bottom: 'var(--bar-bottom)' }}>
      <div className="relative flex h-[52px] w-full max-w-[28rem] items-center justify-center px-6">
        <motion.button type="button" whileTap={{ scale: 1.12 }} onClick={onToday} aria-label={`Revenir à aujourd'hui, ${format(d, 'EEEE d MMMM', { locale })}`}
          className="pointer-events-auto absolute left-6 top-0 h-[52px] w-[52px]" style={{ color: 'var(--text-primary)' }}>
          <span className="glass flex h-full w-full flex-col items-center justify-center rounded-full">
            <span className="text-[10px] font-bold uppercase leading-none tracking-wide">{format(d, 'EEE', { locale }).replace('.', '')}</span>
            <span className="mt-0.5 text-[20px] font-medium leading-none tabular-nums">{format(d, 'd')}</span>
          </span>
        </motion.button>
        <div className="glass pointer-events-auto flex h-[52px] items-center rounded-full px-1.5" role="toolbar" aria-label="Agenda">
          {items.map(({ label, Icon, run, dot }) => (
            <motion.button key={label} type="button" whileTap={{ scale: 1.18 }} onClick={run} aria-label={label}
              className="relative flex h-[52px] w-[52px] items-center justify-center" style={{ color: 'var(--text-primary)' }}>
              <Icon size={23} strokeWidth={1.9} />
              {dot && <span className="absolute right-[10px] top-[11px] h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--accent-ink)' }} />}
            </motion.button>
          ))}
        </div>
      </div>
    </div>
  );
}
