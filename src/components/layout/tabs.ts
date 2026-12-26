import type { ComponentType, CSSProperties } from 'react';
import { Inbox, Settings, ListTodo, Dumbbell, Wallet } from 'lucide-react';
import type { TabId } from '@/types';

export interface TabConfig {
  id: TabId;
  labelFr: string;
  labelEn: string;
  icon: ComponentType<{ size?: number; className?: string; style?: CSSProperties; strokeWidth?: number }>;
}

export const TABS: TabConfig[] = [
  { id: 'inbox', labelFr: 'Boîte', labelEn: 'Inbox', icon: Inbox },
  { id: 'agenda', labelFr: 'Agenda', labelEn: 'Timeline', icon: ListTodo },
  { id: 'sport', labelFr: 'Sport', labelEn: 'Sport', icon: Dumbbell },
  { id: 'budget', labelFr: 'Budget', labelEn: 'Budget', icon: Wallet },
  { id: 'settings', labelFr: 'Paramètres', labelEn: 'Settings', icon: Settings },
];
