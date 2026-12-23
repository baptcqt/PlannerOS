// Niveau d'énergie en icônes (remplace les emoji 🔥 / ⚡ — audit ui-ux-pro-max : pas d'emoji comme icône)
import { Flame, Minus, Zap } from 'lucide-react';


/** mono : couleur du texte (ex. sur un bouton sélectionné coloré) */
export function EnergyIcon({ level, size = 12, mono = false }: { level: number; size?: number; mono?: boolean }) {
  const c = (col: string) => (mono ? 'currentColor' : col);
  if (level === -1) return <Zap size={size} color={c('#30D158')} fill={c('#30D158')} aria-hidden />;
  if (level <= 0) return <Minus size={size} aria-hidden />;
  return (
    <span className="inline-flex items-center" aria-hidden>
      {Array.from({ length: level }, (_, i) => <Flame key={i} size={size} color={c('#FF9F0A')} fill={c('#FF9F0A')} />)}
    </span>
  );
}
