// Prénom ou pseudo affiché aux personnes à qui on partage une tâche (pas de compte : simple texte)
import { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { cleanName, MAX_NAME } from '@/lib/share';

export function DisplayNameField() {
  const saved = useAppStore(s => s.settings.displayName) ?? '';
  const [value, setValue] = useState(saved);
  useEffect(() => setValue(saved), [saved]);
  const save = () => {
    const v = cleanName(value);
    setValue(v);
    if (v !== saved) void useAppStore.getState().updateSettings({ displayName: v });
  };
  return (
    <label className="flex min-h-[50px] items-center gap-3.5 px-4 py-2" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: '#0A84FF' }}><UserRound size={17} color="#FFFFFF" /></span>
      <span className="flex-shrink-0 text-[15px] font-medium" style={{ color: 'var(--text-primary)' }}>Ton nom</span>
      <input value={value} maxLength={MAX_NAME} onChange={e => setValue(e.target.value)} onBlur={save}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        placeholder="Prénom ou pseudo" autoComplete="nickname" enterKeyHint="done"
        className="min-w-0 flex-1 bg-transparent py-1.5 text-right text-[16px] outline-none" style={{ color: 'var(--text-secondary)' }} />
    </label>
  );
}
