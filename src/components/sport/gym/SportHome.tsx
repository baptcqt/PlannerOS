// Onglet Sport : trois pages (Calendrier, Entraînement, Carnet) choisies par la bulle du bas, et ce qui s'ouvre par-dessus.
import { useEffect } from 'react';
import { BookText, CalendarDays, Dumbbell, type LucideIcon } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useSportStore } from '@/sport/useSportStore';
import { useHaptics } from '@/hooks/useHaptics';
import { startSession } from '@/sport/gym/actions';
import { useLive } from '@/sport/gym/live';
import { useSportUI, type SportPage } from '@/sport/gym/ui';
import { ActivitySheet } from '../ActivitySheet';
import { SessionSheet } from '../SessionSheet';
import { SportScreen } from '../SportScreen';
import { FlameButton } from '../FlameButton';
import { LensTabs } from '@/components/common/LensTabs';
import { BookScreen } from './BookScreen';
import { ExoSheet } from './ExoSheet';
import { LiveBar, SessionScreen } from './SessionScreen';
import { TrainScreen } from './TrainScreen';

const PAGES: [SportPage, string, LucideIcon][] = [['calendar', 'Calendrier', CalendarDays], ['train', 'Entraînement', Dumbbell], ['book', 'Carnet', BookText]];

export function SportHome() {
  const page = useSportUI(s => s.page), start = useSportUI(s => s.start), view = useSportUI(s => s.view);
  const raised = useAppStore(s => !!s.settings.tabBar);
  const workout = useSportStore(s => (view ? s.workouts.find(w => w.id === view) ?? null : null));
  const focus = useSportStore(s => s.focusDate);
  const { vibrateLight } = useHaptics();
  // Une séance en cours prend la place de la page Entraînement : réduite, on se retrouve sur le Calendrier
  const live = useLive(s => !!s.live);
  useEffect(() => { if (live && page === 'train') useSportUI.setState({ page: 'calendar' }); }, [live, page]);
  // Séance demandée (bouton +, Agenda)
  useEffect(() => { if (start) { useSportUI.getState().done(); startSession(start.rt, start.type); } }, [start]);
  // Séance à montrer (Agenda, Entraînement) : c'est le Calendrier qui l'ouvre
  useEffect(() => { if (focus) useSportUI.getState().go('calendar'); }, [focus]);
  return (
    <>
      {page === 'calendar' ? <SportScreen /> : page === 'train' ? <TrainScreen /> : <BookScreen />}
      <LiveBar raised={raised} />
      <nav aria-label="Pages du sport" className={`pointer-events-none fixed inset-x-0 z-40 flex justify-center rail:left-[88px] ${raised ? 'mb-[64px] rail:mb-0' : ''}`} style={{ bottom: 'var(--bar-bottom)' }}>
        <div className="relative flex h-[52px] w-full max-w-[28rem] items-center justify-center px-6">
        <FlameButton onOpen={() => { vibrateLight(); useSportUI.getState().setFlame(true); }} />
        <LensTabs items={PAGES} value={page} onChange={id => { if (id === 'train' && live) useLive.getState().show('live'); else useSportUI.getState().go(id); }} />
        </div>
      </nav>
      <ActivitySheet />
      <ExoSheet />
      <SessionSheet workout={workout} z={60} onClose={() => useSportUI.getState().openView(null)} />
      <SessionScreen />
    </>
  );
}
