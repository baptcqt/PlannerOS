// Rond de sélection : prend la place du rond « fait » pendant une sélection multiple
import { Check } from 'lucide-react';
import type { PickState } from '@/lib/selection';

export const PICK_RING = 'inset 0 0 0 2px var(--accent-color)';

export function SelectCircle({ state, size = 24 }: { state: PickState; size?: number }) {
  return (
    <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center" {...(state === 'no' ? { 'aria-hidden': true } : { role: 'checkbox', 'aria-checked': state === true, 'aria-label': 'Sélectionner' })}>
      {state !== 'no' && (
        <span className="flex items-center justify-center rounded-full" style={{
          width: size, height: size,
          backgroundColor: state ? 'var(--accent-color)' : 'transparent',
          boxShadow: state ? 'none' : 'inset 0 0 0 2px var(--text-secondary)',
        }}>
          {state && <Check size={size * 0.6} strokeWidth={3} color="var(--on-accent)" />}
        </span>
      )}
    </span>
  );
}
