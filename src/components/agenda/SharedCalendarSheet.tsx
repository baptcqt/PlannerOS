// Calendriers partagés : créer, inviter, voir les membres, rejoindre, quitter.
import { useState, type ReactNode } from 'react';
import { Check, Copy, Link2Off, Share2, Users } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { BottomSheet } from '@/components/sport/BottomSheet';
import { PALETTE } from '@/lib/palette';
import { onColor } from '@/lib/contrast';
import { CopyForOtherApp } from '@/components/common/CopyForOtherApp';
import { cleanName, MAX_NAME } from '@/lib/share';
import { needsHomeScreenInstall } from '@/lib/push';
import { formatSyncCode, generateSyncCode, resetSyncState } from '@/lib/sync';
import { CalendarNotifs } from './CalendarNotifs';
import { createCalendar, hostOf, inviteLink, joinCalendar, leaveCalendar, membersOf, metaOf, openSharedSheet, updateCalendar, useShared } from '@/lib/shared';
import type { SharedCalendar } from '@/types';

const BTN = 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[15px] font-semibold disabled:opacity-60';
const soft = { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' };
const accent = { backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' };
const muted = { color: 'var(--text-secondary)' };
const close = () => openSharedSheet(null);

export function SharedCalendarSheet() {
  const sheet = useShared(s => s.sheet);
  const cal = useAppStore(s => (sheet?.mode === 'manage' ? s.settings.sharedCalendars.find(c => c.id === sheet.cal) : undefined));
  return (
    <BottomSheet open={!!sheet && (sheet.mode !== 'manage' || !!cal)} onClose={close} z={75}>
      <div className="px-5 pb-8">
        {sheet?.mode === 'create' && <Create />}
        {sheet?.mode === 'manage' && cal && <Manage key={cal.id} cal={cal} />}
        {sheet?.mode === 'join' && <Join key={sheet.code} {...sheet} />}
        {sheet?.mode === 'broken' && (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <Link2Off size={32} style={muted} />
            <Title>Invitation illisible</Title>
            <p className="text-sm" style={muted}>Le lien a peut-être été coupé en route. Demande à la personne de te le renvoyer.</p>
            <button type="button" onClick={close} className={BTN} style={soft}>Fermer</button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

const Title = ({ children }: { children: ReactNode }) => <h2 className="text-[22px] font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>{children}</h2>;
const Problem = ({ text }: { text: string | null }) => <p role="alert" className="text-center text-sm" style={{ color: '#F27979' }}>{text}</p>;

function Field({ label, value, onChange, placeholder, max, auto }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; max: number; auto?: string }) {
  return (
    <label className="block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{label}
      <input value={value} maxLength={max} onChange={e => onChange(e.target.value)} placeholder={placeholder} autoComplete={auto ?? 'off'} enterKeyHint="done"
        className="mt-1.5 w-full rounded-2xl px-4 py-3 text-[16px] font-normal outline-none" style={soft} />
    </label>
  );
}
function Colors({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Couleur">
      {PALETTE.map(c => (
        <button key={c} type="button" role="radio" aria-checked={c === value} aria-label={`Couleur ${c}`} onClick={() => onChange(c)}
          className="flex h-10 w-10 items-center justify-center rounded-full" style={{ backgroundColor: c }}>
          {c === value && <Check size={18} strokeWidth={3} color={onColor(c)} />}
        </button>
      ))}
    </div>
  );
}

/** Ce qu'il faut avant de créer ou rejoindre : un nom, et la synchro (elle dit qui est qui, et garde tout si l'app est réinstallée) */
function useIdentity() {
  const saved = useAppStore(s => s.settings.displayName) ?? '';
  const synced = useAppStore(s => !!s.settings.syncCode);
  const [name, setName] = useState(saved);
  const fields = (
    <>
      {!saved && <Field label="Ton nom, vu par les autres membres" value={name} onChange={setName} placeholder="Prénom ou pseudo" max={MAX_NAME} auto="nickname" />}
      {!synced && (
        <p className="rounded-2xl p-3.5 text-[13px] leading-snug" style={{ ...soft, color: 'var(--text-secondary)' }}>
          La synchro sera activée : elle sert à te reconnaître dans le calendrier. Tu as déjà un code sur un autre appareil ? Entre-le d'abord dans Paramètres › Sauvegarde et synchro.
        </p>
      )}
    </>
  );
  const apply = async () => {
    const { settings, updateSettings } = useAppStore.getState();
    const n = cleanName(name);
    if (n && n !== settings.displayName) await updateSettings({ displayName: n });
    if (!settings.syncCode) { resetSyncState(); await updateSettings({ syncCode: formatSyncCode(generateSyncCode()) }); }
  };
  return { fields, apply, ready: !!cleanName(name) };
}

function Create() {
  const [name, setName] = useState('');
  const [color, setColor] = useState(PALETTE[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = useIdentity();
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      if (!navigator.onLine) throw new Error('Pas de connexion : réessaie quand tu seras en ligne.');
      await who.apply();
      const cal = await createCalendar(name.trim(), color);
      openSharedSheet({ mode: 'manage', cal: cal.id });
    } catch (e) { setError(e instanceof Error ? e.message : 'Création impossible'); setBusy(false); }
  };
  return (
    <form onSubmit={e => { e.preventDefault(); if (name.trim() && who.ready && !busy) void submit(); }} className="space-y-4">
      <Title>Nouveau calendrier partagé</Title>
      <Field label="Nom du calendrier" value={name} onChange={setName} placeholder="Potes, Coloc, Vacances…" max={40} />
      <Colors value={color} onChange={setColor} />
      {who.fields}
      <button type="submit" disabled={busy || !name.trim() || !who.ready} className={BTN} style={accent}>{busy ? 'Création…' : 'Créer'}</button>
      <Problem text={error} />
    </form>
  );
}

function Join({ code, name, color, by, server, pasted }: { code: string; name: string; color: string; by?: string; server?: string; pasted: boolean }) {
  const known = useAppStore(s => s.settings.sharedCalendars.find(c => c.code === code));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const who = useIdentity();
  const inSafari = !pasted && needsHomeScreenInstall();
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      if (!navigator.onLine) throw new Error('Pas de connexion : réessaie quand tu seras en ligne.');
      await who.apply();
      const cal = await joinCalendar(code, color, server);
      openSharedSheet({ mode: 'manage', cal: cal.id });
    } catch (e) { setError(e instanceof Error ? e.message : 'Impossible de rejoindre'); setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(inviteLink({ id: '', code, name, color, server }, { name, color }, by ?? '')); setCopied(true); }
    catch { setError('Copie impossible : copie le lien depuis le message reçu.'); }
  };
  const joinBtn = <button type="button" disabled={busy || !who.ready} onClick={() => void submit()} className={BTN} style={inSafari ? soft : accent}>{busy ? 'Connexion…' : 'Rejoindre'}</button>;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl" style={{ backgroundColor: `${color}30` }}><Users size={26} color={color} /></span>
        <div className="min-w-0"><Title>{name}</Title>
          <p className="text-sm" style={muted}>{by ? <><strong style={{ color: 'var(--text-primary)' }}>{by}</strong> t'invite dans ce calendrier</> : 'Invitation à un calendrier partagé'}</p></div>
      </div>
      {known ? <button type="button" onClick={() => openSharedSheet({ mode: 'manage', cal: known.id })} className={BTN} style={accent}>Tu en fais déjà partie : l'ouvrir</button> : (
        <>
          <p className="text-sm leading-snug" style={muted}>Tous les membres voient les tâches, peuvent les modifier et voient qui les a faites. Tes autres tâches restent privées.{server && <> Ce calendrier est hébergé sur <strong>{hostOf(server)}</strong>.</>}</p>
          {inSafari && (
            <>
              <button type="button" onClick={() => void copy()} className={BTN} style={accent}>{copied ? <Check size={18} /> : <Copy size={18} />} {copied ? 'Copiée' : 'Copier pour mon app PlannerOS'}</button>
              <p role="status" className="text-center text-[13px] leading-snug" style={muted}>
                {copied ? 'Ouvre maintenant PlannerOS depuis ton écran d’accueil et colle dans ' : 'Ensuite, dans l’app installée, colle dans '}Boîte de réception › « Ajouter une tâche… ».
              </p>
              <p className="text-center text-[13px] font-semibold" style={muted}>Tu utilises PlannerOS ici, dans le navigateur ?</p>
            </>
          )}
          {who.fields}
          {joinBtn}
          {!pasted && !inSafari && <CopyForOtherApp done={copied} failed={false} onCopy={() => void copy()} />}
        </>
      )}
      <Problem text={error} />
    </div>
  );
}

function Manage({ cal }: { cal: SharedCalendar }) {
  const rows = useShared(s => s.rows[cal.id]);
  const me = useShared(s => s.me[cal.id]);
  const syncError = useShared(s => s.errors[cal.id]);
  const syncCode = useAppStore(s => s.settings.syncCode);
  const meta = metaOf(cal, rows);
  const members = membersOf(rows, me);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(meta.name);
  const [color, setColor] = useState(meta.color);
  const [leaving, setLeaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const invite = async () => {
    const by = useAppStore.getState().settings.displayName ?? '';
    const url = inviteLink(cal, meta, by);
    if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: meta.name, text: `Rejoins « ${meta.name} » sur PlannerOS`, url }); return; }
      catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); setNote('Lien copié : colle-le dans un message.'); } catch { setNote('Partage impossible sur cet appareil.'); }
  };
  const leave = async () => {
    try { if (!navigator.onLine) throw new Error('Pas de connexion : réessaie quand tu seras en ligne.'); await leaveCalendar(cal); close(); }
    catch (e) { setLeaving(false); setError(e instanceof Error ? e.message : 'Impossible de quitter'); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl" style={{ backgroundColor: `${meta.color}30` }}><Users size={26} color={meta.color} /></span>
        <div className="min-w-0 flex-1"><Title>{meta.name}</Title><p className="text-sm" style={muted}>{members.length} membre{members.length > 1 ? 's' : ''}{cal.server && ` · sur ${hostOf(cal.server)}`}</p></div>
        <button type="button" onClick={() => { setName(meta.name); setColor(meta.color); setEditing(e => !e); }} className="tap44 min-h-[36px] rounded-xl px-3 text-sm font-semibold" style={soft}>{editing ? 'Annuler' : 'Modifier'}</button>
      </div>
      {editing && (
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (!name.trim()) return; void updateCalendar(cal, name.trim(), color); setEditing(false); }}>
          <Field label="Nom (changé pour tout le monde)" value={name} onChange={setName} placeholder="Nom du calendrier" max={40} />
          <Colors value={color} onChange={setColor} />
          <button type="submit" disabled={!name.trim()} className={BTN} style={accent}>Enregistrer</button>
        </form>
      )}
      <button type="button" onClick={() => void invite()} className={BTN} style={editing ? soft : accent}><Share2 size={18} /> Inviter quelqu'un</button>
      <p role="status" className="text-center text-[13px] leading-snug" style={muted}>{note ?? 'Toute personne qui a ce lien peut rejoindre et modifier : envoie-le seulement aux membres.'}</p>
      <ul className="overflow-hidden rounded-2xl" style={{ backgroundColor: 'var(--bg-secondary)' }} aria-label="Membres">
        {members.map((p, i) => (
          <li key={p.id} className="flex min-h-[48px] items-center gap-3 px-4 text-[15px]" style={{ color: 'var(--text-primary)', borderTop: i ? '1px solid var(--border-subtle)' : undefined }}>
            <span className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold" style={{ backgroundColor: `${meta.color}30` }} aria-hidden>{p.name.slice(0, 1).toUpperCase()}</span>
            {p.name}{p.me && <span style={muted}>(toi)</span>}
          </li>
        ))}
      </ul>
      <CalendarNotifs cal={cal} />
      <p className="text-[13px] leading-snug" style={muted}>Pour ajouter une tâche ici : bouton +, puis choisis «&nbsp;{meta.name}&nbsp;» dans Calendrier.</p>
      {(!syncCode || syncError) && <Problem text={syncCode ? syncError ?? null : 'Synchro désactivée : réactive-la dans Paramètres › Sauvegarde et synchro.'} />}
      <Problem text={error} />
      {leaving ? (
        <div className="space-y-2 rounded-2xl p-3.5" style={{ backgroundColor: 'var(--bg-secondary)' }}>
          <p className="text-sm" style={{ color: 'var(--text-primary)' }}>Quitter « {meta.name} » ? Ses tâches disparaissent de ton agenda, pas de celui des autres.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setLeaving(false)} className={BTN} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Annuler</button>
            <button type="button" onClick={() => void leave()} className={BTN} style={{ backgroundColor: 'var(--danger-bg)', color: '#FFFFFF' }}>Quitter</button>
          </div>
        </div>
      ) : <button type="button" onClick={() => setLeaving(true)} className={BTN} style={{ color: '#F27979' }}>Quitter le calendrier</button>}
    </div>
  );
}
