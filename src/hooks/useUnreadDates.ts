// Jours où un calendrier partagé a une nouveauté, sans ceux que le filtre de l'agenda masque
import { useMemo } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useShared } from '@/lib/shared';
import { calFilterId } from '@/lib/categories';

export function useUnreadDates(): Set<string> {
  const dates = useShared(s => s.unreadDates);
  const filter = useAppStore(s => s.settings.agendaHidden);
  return useMemo(() => new Set([...dates].filter(([, cals]) => !filter?.length || [...cals].some(c => !filter.includes(calFilterId(c)))).map(([d]) => d)), [dates, filter]);
}
