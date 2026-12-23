// Premier partage : quel nom montrer à la personne ? Demandé une seule fois.
import { useState } from 'react';
import { BottomSheet } from '@/components/sport/BottomSheet';
import { cleanName, MAX_NAME } from '@/lib/share';

export function AskNameSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (name: string) => void }) {
  const [draft, setDraft] = useState('');
  const name = cleanName(draft);
  return (
    <BottomSheet open={open} onClose={onClose} size="compact" z={80}>
      <form onSubmit={e => { e.preventDefault(); onDone(name); }} className="space-y-3 px-5 pb-6">
        <label className="block text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
          Quel nom afficher à la personne ?
          <input autoFocus value={draft} maxLength={MAX_NAME} onChange={e => setDraft(e.target.value)}
            placeholder="Prénom ou pseudo" autoComplete="nickname" enterKeyHint="send"
            className="mt-3 w-full rounded-2xl px-4 py-3 text-[16px] font-normal outline-none" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }} />
        </label>
        <button type="submit" className="min-h-[48px] w-full rounded-2xl py-3 text-[15px] font-semibold" style={{ backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' }}>
          {name ? `Partager en tant que ${name}` : 'Partager sans nom'}
        </button>
        <p className="text-center text-[13px]" style={{ color: 'var(--text-secondary)' }}>Demandé une seule fois. Modifiable dans Paramètres › Ton nom.</p>
      </form>
    </BottomSheet>
  );
}
