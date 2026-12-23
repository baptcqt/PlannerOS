// Barre de navigation flottante en bas – pilule à gauche + FAB + à droite (style Structured)
import type { ComponentType, CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { Inbox, Settings, ListTodo, Plus, Dumbbell, Wallet } from 'lucide-react';
import { useBudgetStore } from '@/budget/useBudgetStore';
import { useSportStore } from '@/sport/useSportStore';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import type { TabId } from '@/types';
import { useHaptics } from '@/hooks/useHaptics';

interface TabConfig {
  id: TabId;
  labelFr: string;
  labelEn: string;
  icon: ComponentType<{ size?: number; className?: string; style?: CSSProperties; strokeWidth?: number }>;
}

const TABS: TabConfig[] = [
  { id: 'inbox', labelFr: 'Boîte', labelEn: 'Inbox', icon: Inbox },
  { id: 'agenda', labelFr: 'Agenda', labelEn: 'Timeline', icon: ListTodo },
  { id: 'sport', labelFr: 'Sport', labelEn: 'Sport', icon: Dumbbell },
  { id: 'budget', labelFr: 'Budget', labelEn: 'Budget', icon: Wallet },
  { id: 'settings', labelFr: 'Paramètres', labelEn: 'Settings', icon: Settings },
];

function useNav() {
  const { activeTab, setActiveTab, settings, openCreateModal, selectedDate } = useAppStore(
    useShallow(state => ({
      activeTab: state.activeTab,
      setActiveTab: state.setActiveTab,
      settings: state.settings,
      openCreateModal: state.openCreateModal,
      selectedDate: state.selectedDate,
    }))
  );
  const { vibrateLight, vibrateMedium } = useHaptics();
  const handleTabPress = (tabId: TabId) => {
    vibrateLight();
    setActiveTab(tabId);
  };
  const handleFabPress = () => {
    vibrateMedium();
    if (activeTab === 'budget') {
      useBudgetStore.getState().openEditor({ type: 'expense' });
    } else if (activeTab === 'sport') {
      useSportStore.getState().openActivityForm(null);
    } else if (activeTab === 'inbox') {
      openCreateModal({ date: null, startTime: null });
    } else {
      openCreateModal({ date: selectedDate });
    }
  };
  return { activeTab, settings, handleTabPress, handleFabPress };
}

export function BottomNav() {
  const { activeTab, settings, handleTabPress, handleFabPress } = useNav();
  const visibleTabs = TABS;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none flex justify-center pb-safe rail:hidden">
      <div className="w-full max-w-[28rem] px-4 mb-3 flex items-center gap-2.5 pointer-events-auto">
        {/* Pilule de navigation gauche */}
        <nav
          aria-label="Navigation principale"
          className="flex flex-1 items-center justify-around rounded-full px-1.5 py-1.5 shadow-2xl"
          style={{
            backgroundColor: 'var(--nav-pill-bg)',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          {visibleTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            const Icon = tab.icon;
            const label = settings.language === 'en' ? tab.labelEn : tab.labelFr;

            return (
              <motion.button
                key={tab.id}
                type="button"
                onClick={() => handleTabPress(tab.id)}
                whileTap={{ scale: 0.92 }}
                className="relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full py-1.5 min-h-[48px] transition-colors"
                style={{
                  backgroundColor: isActive ? 'rgba(255,255,255,0.08)' : 'transparent',
                }}
              >
                <Icon
                  size={20}
                  strokeWidth={isActive ? 2.3 : 1.8}
                  style={{
                    color: isActive ? 'var(--accent-ink)' : 'var(--text-primary)',
                    opacity: isActive ? 1 : 0.78,
                  }}
                />
                <span
                  className="text-[11px] font-medium leading-tight"
                  style={{
                    color: isActive ? 'var(--accent-ink)' : 'var(--text-primary)',
                    opacity: isActive ? 1 : 0.78,
                  }}
                >
                  {label}
                </span>
              </motion.button>
            );
          })}
        </nav>

        {/* Bouton d'action flottant (FAB) à droite */}
        <motion.button
          type="button"
          onClick={handleFabPress}
          whileTap={{ scale: 0.88 }}
          whileHover={{ scale: 1.04 }}
          className="flex h-[58px] w-[58px] flex-shrink-0 items-center justify-center rounded-full shadow-2xl"
          style={{
            backgroundColor: settings.accentColor,
            boxShadow: `0 6px 24px ${settings.accentColor}55`,
          }}
          aria-label={activeTab === 'budget' ? 'Ajouter une dépense' : 'Ajouter une tâche'}
        >
          <Plus size={28} className="text-[color:var(--on-accent)]" strokeWidth={2.5} />
        </motion.button>
      </div>
    </div>
  );
}

/**
 * iPad (dès 700 px de large) : navigation en colonne à gauche, comme les apps iPadOS. Le bouton + est en haut,
 * à portée du pouce gauche ; les onglets dessous. Remplace la barre du bas, qui recouvrait le contenu.
 */
export function SideRail() {
  const { activeTab, settings, handleTabPress, handleFabPress } = useNav();
  return (
    <nav aria-label="Navigation latérale" className="fixed left-0 top-0 bottom-0 z-40 hidden w-[88px] flex-col items-center gap-2 pt-safe pb-safe rail:flex"
      style={{ backgroundColor: 'var(--bg-card)', borderRight: '1px solid var(--border-subtle)' }}>
      <motion.button type="button" onClick={handleFabPress} whileTap={{ scale: 0.9 }}
        className="mt-4 mb-3 flex h-[56px] w-[56px] items-center justify-center rounded-2xl"
        style={{ backgroundColor: settings.accentColor, boxShadow: `0 6px 20px ${settings.accentColor}55` }}
        aria-label={activeTab === 'budget' ? 'Ajouter une dépense' : 'Ajouter une tâche'}>
        <Plus size={28} className="text-[color:var(--on-accent)]" strokeWidth={2.5} />
      </motion.button>
      {TABS.map(tab => {
        const isActive = activeTab === tab.id;
        const Icon = tab.icon;
        const color = isActive ? 'var(--accent-ink)' : 'var(--text-primary)';
        return (
          <motion.button key={tab.id} type="button" onClick={() => handleTabPress(tab.id)} whileTap={{ scale: 0.92 }}
            aria-current={isActive ? 'page' : undefined}
            className="flex w-[72px] flex-col items-center gap-1 rounded-2xl py-2.5"
            style={{ backgroundColor: isActive ? `${settings.accentColor}22` : 'transparent' }}>
            <Icon size={24} strokeWidth={isActive ? 2.3 : 1.8} style={{ color, opacity: isActive ? 1 : 0.78 }} />
            <span className="text-xs font-medium leading-tight" style={{ color, opacity: isActive ? 1 : 0.78 }}>
              {settings.language === 'en' ? tab.labelEn : tab.labelFr}
            </span>
          </motion.button>
        );
      })}
    </nav>
  );
}
