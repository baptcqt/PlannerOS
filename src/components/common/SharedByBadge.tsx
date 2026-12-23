// « par Léa » : tâche reçue par lien. Bordure pleine comme les autres tâches, car c'est ta copie :
// les pointillés sont réservés à ce qu'on ne peut pas modifier ici (calendriers importés).
import { UserRound } from 'lucide-react';

export function SharedByBadge({ name, long = false }: { name: string; long?: boolean }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1 ${long ? 'text-sm' : 'max-w-[9rem] text-xs'}`} style={{ color: 'var(--text-secondary)' }}>
      <UserRound size={long ? 13 : 11} strokeWidth={2.2} className="flex-shrink-0" aria-hidden />
      <span className="truncate">{long ? 'Partagé par ' : 'par '}<strong className="font-bold" style={{ color: 'var(--text-primary)' }}>{name}</strong></span>
    </span>
  );
}
