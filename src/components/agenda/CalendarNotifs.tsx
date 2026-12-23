// Notifications d'un calendrier partagé : un interrupteur général, puis un par type.
import { useState } from 'react';
import { Bell, BellRing, ChevronDown } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { activatePush } from '@/lib/push';
import { NOTIFS, notifsOf, setNotifs } from '@/lib/calendarPush';
import { useShared } from '@/lib/shared';
import type { SharedCalendar } from '@/types';

const line = '1px solid var(--border-subtle)';

function Row({ label, hint, on, onClick, strong, border = true }: { label: string; hint?: string; on: boolean; onClick: () => void; strong?: boolean; border?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onClick}
      className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left" style={{ borderTop: border ? line : undefined }}>
      <span className="min-w-0 flex-1">
        <span className={`block text-[15px] ${strong ? 'font-semibold' : ''}`} style={{ color: 'var(--text-primary)' }}>{label}</span>
        {hint && <span className="block text-[13px] leading-snug" style={{ color: 'var(--text-secondary)' }}>{hint}</span>}
      </span>
      <span aria-hidden className="h-7 w-12 flex-shrink-0 rounded-full p-1 transition-colors" style={{ backgroundColor: on ? 'var(--accent-color)' : 'var(--border-subtle)' }}>
        <span className="block h-5 w-5 rounded-full bg-white shadow transition-transform" style={{ transform: on ? 'translateX(20px)' : undefined }} />
      </span>
    </button>
  );
}

export function CalendarNotifs({ cal }: { cal: SharedCalendar }) {
  const enabled = useAppStore(s => s.settings.pushEnabled);
  const pushError = useShared(s => s.pushErrors[cal.id]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = notifsOf(cal), all = on.length === NOTIFS.length;

  const activate = async () => {
    setBusy(true);
    setError(null);
    try { await activatePush(); } catch (e) { setError(e instanceof Error ? e.message : 'Activation impossible'); }
    setBusy(false);
  };
  const summary = !enabled ? 'Pas activées sur cet appareil' : all ? 'Toutes' : on.length ? `${on.length} sur ${NOTIFS.length}` : 'Aucune';
  const problem = error ?? (enabled ? pushError : null);

  return (
    <div className="overflow-hidden rounded-2xl" style={{ backgroundColor: 'var(--bg-secondary)' }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left">
        <Bell size={20} style={{ color: 'var(--text-secondary)' }} />
        <span className="flex-1 text-[15px]" style={{ color: 'var(--text-primary)' }}>Notifications</span>
        <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>{summary}</span>
        <ChevronDown size={18} className="transition-transform" style={{ color: 'var(--text-secondary)', transform: open ? 'rotate(180deg)' : undefined }} />
      </button>
      {open && (
        <>
          {!enabled && (
            <div className="px-4 py-3" style={{ borderTop: line }}>
              <button type="button" disabled={busy} onClick={() => void activate()}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-[15px] font-semibold disabled:opacity-60" style={{ backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' }}>
                <BellRing size={18} /> {busy ? 'Activation…' : 'Activer sur cet appareil'}
              </button>
            </div>
          )}
          <Row strong label="Toutes les notifications" on={all} onClick={() => void setNotifs(cal.id, all ? [] : NOTIFS.map(n => n.id))} />
          {NOTIFS.map(n => (
            <Row key={n.id} label={n.label} hint={n.hint} on={on.includes(n.id)}
              onClick={() => void setNotifs(cal.id, NOTIFS.map(x => x.id).filter(x => (x === n.id ? !on.includes(x) : on.includes(x))))} />
          ))}
          <p className="px-4 py-3 text-[13px] leading-snug" style={{ color: 'var(--text-secondary)', borderTop: line }}>
            Envoyées environ 2 min après, regroupées. De 22:00 à 8:00, seulement si la tâche a lieu dans les 12 h ; le reste arrive à 8:00.
          </p>
        </>
      )}
      {problem && <p role="alert" className="px-4 pb-3 text-[13px] leading-snug" style={{ color: '#F27979' }}>{problem}</p>}
    </div>
  );
}
