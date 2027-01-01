// Racine de l'application Routine (clone complet Structured PWA)
import { inkOn, onColor } from '@/lib/contrast';
import { seedSettings, applyRemoteSettings, watchSettings } from '@/lib/settingsSync';
import { getFeeds, usePrefs } from '@/lib/prefs';
import type { CalendarFeed } from '@/types';
import { AIBubble } from '@/components/layout/AIBubble';
import { useEffect, Suspense } from 'react';
import { lazyWithReload } from '@/lib/lazyWithReload';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { AgendaScreen } from '@/components/agenda/AgendaScreen';
import { InboxScreen } from '@/components/inbox/InboxScreen';
// Écrans secondaires chargés à la demande : l'agenda s'affiche plus vite.
const SportHome = lazyWithReload(() => import('@/components/sport/gym/SportHome'), m => m.SportHome);
const LiveManager = lazyWithReload(() => import('@/components/sport/gym/LiveManager'), m => m.LiveManager);
const SharedRoutineSheet = lazyWithReload(() => import('@/components/sport/gym/SharedRoutineSheet'), m => m.SharedRoutineSheet);
const BudgetScreen = lazyWithReload(() => import('@/components/budget/BudgetScreen'), m => m.BudgetScreen);
const MovementSheet = lazyWithReload(() => import('@/components/budget/MovementSheet'), m => m.MovementSheet);
const AIScreen = lazyWithReload(() => import('@/components/ai/AIScreen'), m => m.AIScreen);
const SettingsScreen = lazyWithReload(() => import('@/components/settings/SettingsScreen'), m => m.SettingsScreen);
const RescheduleScreen = lazyWithReload(() => import('@/components/reschedule/RescheduleScreen'), m => m.RescheduleScreen);
import { BottomNav, SideRail } from '@/components/layout/BottomNav';
import { QueueScreen } from '@/components/queue/QueueScreen';
import { TaskModal } from '@/components/task/TaskModal';
import { SharedTaskSheet } from '@/components/task/SharedTaskSheet';
import { readShareHash } from '@/lib/share';
import { focusTask, readInviteHash, startShared } from '@/lib/shared';
import { useSelection } from '@/lib/selection';
import { SharedCalendarSheet } from '@/components/agenda/SharedCalendarSheet';
import { FocusTimer } from '@/components/focus/FocusTimer';
import { LateCard } from '@/components/layout/LateCard';
import { ReminderCenter } from '@/components/layout/ReminderCenter';
import { SyncManager } from '@/components/layout/SyncManager';
import { HevyManager } from '@/components/sport/HevyManager';
import { GymManager } from '@/components/sport/GymManager';
import { useLive } from '@/sport/gym/live';
import { readRoutineHash, useRoutineShare } from '@/sport/gym/share';
import { Notices } from '@/components/layout/Notices';
import { toLocalDateStr } from '@/lib/dateUtils';
import { guessIcon, guessColor } from '@/lib/nlp';
import { importICSFromURL } from '@/lib/icsParser';

let lastFeedRefresh = 0;
/** Abonnements (adresses .ics) et choix par événement : partagés entre appareils avec le code de synchro */
const feedsKey = (feeds: CalendarFeed[]) => JSON.stringify(feeds.map(({ lastSynced: _l, ...f }) => f));
/** Abonnements partagés par le code de synchro ; true si ceux d'un autre appareil ont été appliqués ici */
async function syncCalendarPrefs(): Promise<boolean> {
  const { settings, updateSettings } = useAppStore.getState();
  usePrefs.getState().setCode(settings.syncCode ?? null);
  if (!settings.syncCode) return false;
  const local = settings.calendarFeeds ?? [];
  if (!getFeeds() && local.length) usePrefs.getState().put('cfg:feeds', local); // premier appareil : on envoie
  await usePrefs.getState().sync();
  const remote = getFeeds();
  if (remote && feedsKey(remote.feeds) !== feedsKey(local)) {
    // Garde la date de dernière actualisation locale de chaque abonnement
    await updateSettings({ calendarFeeds: remote.feeds.map(f => ({ ...f, lastSynced: local.find(l => l.id === f.id)?.lastSynced })) });
    // Abonnement supprimé sur un autre appareil : ses événements disparaissent ici aussi
    for (const f of local) if (!remote.feeds.some(r => r.id === f.id)) await useAppStore.getState().mirrorFeed(f.id, []);
    return true;
  }
  return false;
}
/** Synchro des abonnements à chaque fois (rapide) ; relecture des calendriers au plus toutes les 30 min,
 *  ou tout de suite si un autre appareil a ajouté / retiré un calendrier */
async function refreshCalendarFeeds(force = false) {
  // Réglages (chiffrés) et calendriers passent par la même synchro des préférences
  await seedSettings().catch(() => undefined);
  const changed = await syncCalendarPrefs().catch(() => false);
  await applyRemoteSettings().catch(() => undefined);
  if (!force && !changed && Date.now() - lastFeedRefresh < 30 * 60_000) return;
  lastFeedRefresh = Date.now();
  for (const feed of useAppStore.getState().settings.calendarFeeds ?? []) {
    if (!feed.enabled) continue;
    try {
      await useAppStore.getState().mirrorFeed(feed.id, await importICSFromURL(feed.url, feed.color, feed.id));
    } catch {
      // hors ligne : on réessaiera au prochain retour sur l'app
    }
  }
}

export function App() {
  const {
    activeTab, settings, initialize, rescheduleOpen,
    setRescheduleOpen, addTask, importTasksBulk,
  } = useAppStore(
    useShallow(state => ({
      activeTab: state.activeTab,
      settings: state.settings,
      initialize: state.initialize,
      rescheduleOpen: state.rescheduleOpen,
      setRescheduleOpen: state.setRescheduleOpen,
      addTask: state.addTask,
      importTasksBulk: state.importTasksBulk,
    }))
  );

  // Sélection multiple dans l'agenda : sa barre d'actions remplace les onglets
  const selecting = useSelection(s => s.on) && activeTab === 'agenda';

  // Musculation : séance en cours, routine reçue par lien (chargées seulement quand il y en a une)
  const gymLive = useLive(s => !!s.live);
  const routineLink = useRoutineShare(s => !!s.incoming);

  // Initialisation IndexedDB + pont URL Raccourcis iOS (?add=...&time=...) + sync .ics
  useEffect(() => {
    void initialize().then(async () => {
      const params = new URLSearchParams(window.location.search);
      const addTitle = params.get('add');
      if (addTitle) {
        const time = params.get('time');
        const dateParam = params.get('date');
        await addTask({
          title: addTitle,
          notes: 'Ajouté via Raccourcis iOS',
          date: dateParam ?? (time ? toLocalDateStr() : null),
          startTime: time ?? null,
          durationMinutes: 30,
          isAllDay: false,
          completed: false,
          completedDates: [],
          color: guessColor(addTitle),
          icon: guessIcon(addTitle),
          recurrence: 'none',
          alerts: time ? [0] : [],
          energyLevel: 1,
          subtasks: [],
          source: 'user',
        });
        window.history.replaceState({}, '', window.location.pathname);
      }

      // Tâche reçue par lien (#tache=…) : aperçu avant d'ajouter
      readShareHash();
      window.addEventListener('hashchange', readShareHash);
      // Routine de musculation reçue par lien (#routine=…)
      readRoutineHash();
      window.addEventListener('hashchange', readRoutineHash);
      // Calendriers partagés : synchro, et invitation reçue par lien (#calendrier=…)
      startShared();
      readInviteHash();
      window.addEventListener('hashchange', readInviteHash);

      // Lien d'une notification « Fais le point » : ouvrir directement Replanifier
      if (params.get('replanifier')) {
        setRescheduleOpen(true);
        window.history.replaceState({}, '', window.location.pathname);
      }

      // Notification d'un calendrier partagé : ouvrir la tâche
      const wanted = params.get('tache'), day = params.get('jour');
      if (wanted) {
        focusTask(wanted, day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null);
        window.history.replaceState({}, '', window.location.pathname);
      }

      // Calendriers importés : au démarrage, puis au retour sur l'app (au plus toutes les 30 min)
      void refreshCalendarFeeds();
      watchSettings();
      useAppStore.subscribe((st, prev) => {
        // Code de synchro saisi ou changé : on récupère (ou on envoie) les calendriers tout de suite
        if (st.settings.syncCode !== prev.settings.syncCode) void refreshCalendarFeeds(true);
        if (st.settings.calendarFeeds === prev.settings.calendarFeeds) return;
        const feeds = st.settings.calendarFeeds ?? [];
        const cur = getFeeds();
        if (!cur || feedsKey(cur.feeds) !== feedsKey(feeds)) usePrefs.getState().put('cfg:feeds', feeds);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void refreshCalendarFeeds();
      });
      window.addEventListener('planneros:calendars-refresh', () => void refreshCalendarFeeds(true));
      // App ouverte (ordinateur) : on regarde toutes les 2 min si un autre appareil a changé les calendriers
      window.setInterval(() => { if (document.visibilityState === 'visible') void refreshCalendarFeeds(); }, 120_000);
    });
  }, [initialize, addTask, importTasksBulk, setRescheduleOpen]);

  // Application dynamique du thème et de la police sur <html>
  useEffect(() => {
    const applyTheme = () => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const resolved =
        settings.themeMode === 'system'
          ? prefersDark
            ? 'dark'
            : 'light'
          : settings.themeMode;
      document.documentElement.setAttribute('data-theme', resolved);
      // Couleur de la barre d'état iOS assortie au thème (sinon bande noire en mode clair)
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'light' ? '#F2F2F7' : '#000000');
      document.documentElement.setAttribute('data-font', settings.fontFamily);
      document.documentElement.style.setProperty('--accent-color', settings.accentColor);
      // Lisibilité de l'accent (audit) : texte posé dessus (blanc ou noir) et version « encre » pour écrire avec
      document.documentElement.style.setProperty('--on-accent', onColor(settings.accentColor));
      document.documentElement.style.setProperty('--accent-ink', inkOn(settings.accentColor, resolved === 'light' ? '#D8D8DC' : '#3A3A3C'));
    };

    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [settings.themeMode, settings.fontFamily, settings.accentColor]);

  // App installée sur iOS : une bande en bas de l'écran (hauteur de la barre
  // d'état) est hors de la page ; iOS la peint avec la couleur de fond du
  // document. On lui donne la couleur du bas de l'écran affiché pour qu'elle
  // se fonde dans l'app (carte grise de l'agenda, fond noir ailleurs).
  useEffect(() => {
    const root = document.documentElement;
    root.style.background = '';
    root.style.backgroundColor = activeTab === 'agenda' ? 'var(--bg-card)' : 'var(--bg-app)';
    document.body.style.background = '';
  }, [activeTab]);

  return (
    // « Réduire les animations » d'iOS respecté aussi par les animations JS (audit ui-ux-pro-max)
    <MotionConfig reducedMotion="user">
    <div
      className="fixed top-0 left-0 right-0 w-full mx-auto max-w-md overflow-hidden flex flex-col rail:left-[88px] rail:w-auto"
      style={{ backgroundColor: 'var(--bg-app)', height: '100%' }}
    >
      <div className="status-strip" aria-hidden />
      <main className="min-h-0 flex-1 overflow-hidden" style={{ marginBottom: 'var(--kb-page, 0px)' }}>
        {activeTab === 'inbox' && <InboxScreen />}
        {activeTab === 'agenda' && <AgendaScreen />}
        <Suspense fallback={null}>
          {activeTab === 'sport' && <SportHome />}
          {activeTab === 'budget' && <BudgetScreen />}
          {activeTab === 'ai' && <AIScreen />}
          {activeTab === 'settings' && <SettingsScreen />}
        </Suspense>
      </main>

      {/* Barre de navigation flottante + FAB */}
      {!selecting && <BottomNav />}
      <SideRail />
      {!selecting && <AIBubble />}
      <Suspense fallback={null}>{activeTab === 'budget' && <MovementSheet />}</Suspense>

      {/* Modale de création / édition */}
      <TaskModal />
      <SharedTaskSheet />
      <SharedCalendarSheet />

      {/* Replanification par swipe cards */}
      <AnimatePresence>
        {rescheduleOpen && (
          <Suspense fallback={null}>
            <RescheduleScreen onClose={() => setRescheduleOpen(false)} />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Rappels des tâches (bandeau, son, notification) */}
      <ReminderCenter />
      <LateCard />

      {/* Synchro des tâches entre appareils */}
      <SyncManager />
      <HevyManager />
      <GymManager />
      <Suspense fallback={null}>
        {gymLive && <LiveManager />}
        {routineLink && <SharedRoutineSheet />}
      </Suspense>

      {/* Mode File (micro-tâches une par une) */}
      <QueueScreen />

      {/* Minuteur Focus plein écran */}
      <AnimatePresence>
        <FocusTimer />
      </AnimatePresence>

      {/* Réponses aux gestes : supprimée, ajoutée, annuler… */}
      <Notices />
    </div>
    </MotionConfig>
  );
}

export default App;
