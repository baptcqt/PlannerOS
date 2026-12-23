// Sélection multiple de l'agenda : barre d'actions en bas (à la place des onglets) et ses questions.
// Toute action se rattrape avec « Annuler » pendant quelques secondes, sauf le partage.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, Plus, Repeat, Share2, Tag, Trash2, Users, X } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import type { SharedCalendar, TaskCategory, TaskItem } from '@/types';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { useSelection } from '@/lib/selection';
import { shareTasks, toShared } from '@/lib/share';
import { metaOf, openSharedSheet, useShared } from '@/lib/shared';
import { generateId } from '@/lib/dateUtils';
import { BottomSheet } from '@/components/sport/BottomSheet';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { AskNameSheet } from '@/components/task/AskNameSheet';

interface Item { task: TaskItem; date: string }
type Ask = null | 'name' | 'share' | 'delete' | 'category' | 'calendar';
interface Toast { text: string; undo?: () => Promise<void>; key: number }

const BTN = 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[15px] font-semibold';
const soft = { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' };
const accent = { backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' };
const danger = { backgroundColor: 'var(--danger-bg)', color: '#FFFFFF' };
const s = (n: number) => (n > 1 ? 's' : '');
const plural = (n: number) => `${n} tâche${s(n)}`;
const uniq = (items: Item[]) => [...new Map(items.map(i => [i.task.id, i.task])).values()];
const when = (i: Item) => `${format(parseISO(i.date), 'EEE d MMM', { locale: fr })}${i.task.startTime && !i.task.isAllDay ? ` · ${i.task.startTime}` : ''}`;

export function SelectionBar({ dayKeys }: { /** tâches visibles du jour affiché, pour « Tout le jour » */ dayKeys: string[] }) {
  const on = useSelection(st => st.on);
  const picks = useSelection(st => st.picks);
  const tasks = useAppStore(st => st.tasks);
  const settings = useAppStore(st => st.settings);
  const { vibrateLight, vibrateMedium } = useHaptics();
  const [ask, setAsk] = useState<Ask>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const { setMany, stop } = useSelection.getState();

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), toast.undo ? 7000 : 4000);
    return () => window.clearTimeout(id);
  }, [toast]);
  // Échap (ordinateur, iPad avec clavier) ; quitter l'agenda termine la sélection
  useEffect(() => {
    if (!on) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (ask) setAsk(null); else stop(); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [on, ask, stop]);
  useEffect(() => () => useSelection.getState().stop(), []);

  const items: Item[] = on
    ? Object.values(picks).flatMap(p => { const task = tasks.find(t => t.id === p.id); return task ? [{ task, date: p.date }] : []; })
      .sort((a, b) => a.date.localeCompare(b.date) || (a.task.startTime ?? '').localeCompare(b.task.startTime ?? ''))
    : [];
  const n = items.length;
  const elsewhere = items.length - Object.keys(picks).filter(k => dayKeys.includes(k)).length;
  const allDay = dayKeys.length > 0 && dayKeys.every(k => picks[k]);
  const repeating = items.some(i => i.task.recurrence !== 'none');
  // Événements Google / iCloud : on peut les partager, pas les modifier ici
  const own = items.filter(i => i.task.source !== 'calendar_ics');
  const imported = n - own.length;
  const inShared = uniq(own.filter(i => i.task.sharedCal)).length;
  const mine = own.filter(i => !i.task.sharedCal);

  const finish = (text: string, undo?: Toast['undo']) => { setAsk(null); stop(); setToast({ text, undo, key: Date.now() }); };

  // ───── Partager ─────
  const share = async (scope: 'occurrence' | 'series', name: string) => {
    setAsk(null);
    const seen = new Set<string>();
    const list = items.flatMap(i => {
      const single = scope === 'occurrence' && i.task.recurrence !== 'none';
      if (!single) { if (seen.has(i.task.id)) return []; seen.add(i.task.id); }
      return [toShared(i.task, name, single ? i.date : undefined)];
    });
    const r = await shareTasks(list);
    if (r === 'shared') finish(`${plural(list.length)} partagée${s(list.length)}`);
    else if (r === 'copied') finish('Lien copié : colle-le dans un message.');
    else if (r === 'toolong') setToast({ text: 'Trop de tâches pour un seul lien : partage-les en deux fois.', key: Date.now() });
    else if (r === 'error') setToast({ text: 'Partage impossible sur cet appareil.', key: Date.now() });
  };
  const askShare = (name = settings.displayName) => {
    vibrateLight();
    if (name === null) { setAsk('name'); return; }
    if (name !== settings.displayName) void useAppStore.getState().updateSettings({ displayName: name });
    if (repeating) setAsk('share'); else void share('series', name);
  };

  // ───── Supprimer ─────
  const remove = async (scope: 'occurrence' | 'series') => {
    vibrateMedium();
    const app = useAppStore.getState();
    const before = uniq(own);
    const count = scope === 'series' ? before.length : own.length;
    for (const t of before) {
      if (scope === 'series' || t.recurrence === 'none') continue;
      const dates = own.filter(i => i.task.id === t.id).map(i => i.date);
      await app.updateTask(t.id, { excludedDates: [...new Set([...(t.excludedDates ?? []), ...dates])] });
    }
    const gone = before.filter(t => scope === 'series' || t.recurrence === 'none').map(t => t.id);
    if (gone.length) await app.deleteTasks(gone);
    finish(`${plural(count)} supprimée${s(count)}`, () => app.restoreTasks(before));
  };

  // ───── Catégorie (tâches perso) ─────
  const setCategory = async (cat: TaskCategory | null) => {
    vibrateLight();
    const app = useAppStore.getState();
    const before = uniq(mine);
    for (const t of before) await app.updateTask(t.id, cat ? { categoryId: cat.id, color: cat.color } : { categoryId: undefined });
    finish(cat ? `${plural(before.length)} dans « ${cat.name} »` : `${plural(before.length)} sans catégorie`, () => app.restoreTasks(before));
  };

  // ───── Calendrier partagé (tâches perso) ─────
  const moveTo = async (cal: SharedCalendar, meta: { name: string; color: string }) => {
    vibrateLight();
    const app = useAppStore.getState();
    const before = uniq(mine);
    // Nouvel identifiant : la tâche quitte l'espace perso pour celui du calendrier
    const moved = before.map(t => ({ ...t, id: generateId(), sharedCal: cal.id, color: meta.color, queued: undefined, updatedAt: undefined }));
    await app.importTasksBulk(moved);
    await app.deleteTasks(before.map(t => t.id));
    finish(`${plural(before.length)} dans « ${meta.name} »`, async () => { await app.deleteTasks(moved.map(t => t.id)); await app.restoreTasks(before); });
  };

  const actions: { label: string; icon: ReactNode; run: () => void; off: boolean; red?: boolean }[] = [
    { label: 'Partager', icon: <Share2 size={20} />, run: () => askShare(), off: !n },
    { label: 'Catégorie', icon: <Tag size={20} />, run: () => setAsk('category'), off: !n },
    { label: 'Calendrier', icon: <CalendarDays size={20} />, run: () => setAsk('calendar'), off: !n },
    { label: 'Supprimer', icon: <Trash2 size={20} />, run: () => setAsk('delete'), off: !n, red: true },
  ];

  return createPortal(
    <>
      <AnimatePresence>
        {on && (
          <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ duration: 0.2 }}
            role="toolbar" aria-label="Actions sur la sélection"
            className="fixed bottom-0 left-0 right-0 z-40 flex justify-center px-3 pb-safe rail:left-[88px]">
            <div className="mb-3 w-full max-w-[28rem] rounded-3xl p-2 shadow-2xl" style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)' }}>
              <div className="flex items-center gap-1 pl-1">
                <button type="button" onClick={stop} aria-label="Terminer la sélection" className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full">
                  <X size={20} style={{ color: 'var(--text-primary)' }} />
                </button>
                <p className="min-w-0 flex-1 text-[15px] font-bold leading-tight" aria-live="polite" style={{ color: 'var(--text-primary)' }}>
                  {n ? `${n} sélectionnée${s(n)}` : 'Touche les tâches'}
                  {elsewhere > 0 && <span className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{elsewhere === n ? 'un autre jour' : `dont ${elsewhere} un autre jour`}</span>}
                </p>
                {dayKeys.length > 0 && (
                  <button type="button" onClick={() => { vibrateLight(); setMany(dayKeys, !allDay); }} className="min-h-[44px] flex-shrink-0 rounded-xl px-3 text-[14px] font-semibold" style={{ color: 'var(--accent-ink)' }}>
                    {allDay ? 'Rien ce jour' : 'Tout ce jour'}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 gap-1">
                {actions.map(a => (
                  <button key={a.label} type="button" disabled={a.off} onClick={a.run}
                    className="flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl text-xs font-semibold disabled:opacity-40"
                    style={{ color: a.red ? '#F27979' : 'var(--text-primary)' }}>
                    {a.icon}{a.label}
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AskNameSheet open={ask === 'name'} onClose={() => setAsk(null)} onDone={askShare} />

      <Question open={ask === 'share'} onClose={() => setAsk(null)} title={`Partager ${plural(n)}`}>
        <ItemList items={items} />
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Certaines tâches se répètent. Que veux-tu partager&nbsp;?</p>
        <button type="button" className={BTN} style={accent} onClick={() => void share('occurrence', settings.displayName ?? '')}>Seulement les jours choisis</button>
        <button type="button" className={BTN} style={soft} onClick={() => void share('series', settings.displayName ?? '')}>Toute la répétition</button>
      </Question>

      <Question open={ask === 'delete'} onClose={() => setAsk(null)} title={own.length ? `Supprimer ${plural(own.length)} ?` : 'Rien à supprimer'}>
        <ItemList items={own} />
        {inShared > 0 && <Note>{plural(inShared)} d'un calendrier partagé : supprimée{s(inShared)} pour tout le monde.</Note>}
        {imported > 0 && <Note>{imported} événement{s(imported)} Google ou iCloud ignoré{s(imported)} : à supprimer dans son calendrier d'origine.</Note>}
        {own.length > 0 && (own.some(i => i.task.recurrence !== 'none') ? (
          <>
            <button type="button" className={BTN} style={danger} onClick={() => void remove('occurrence')}>Seulement les jours choisis</button>
            <button type="button" className={BTN} style={{ ...soft, color: '#F27979' }} onClick={() => void remove('series')}>Aussi toute la répétition</button>
          </>
        ) : <button type="button" className={BTN} style={danger} onClick={() => void remove('series')}>Supprimer</button>)}
        <button type="button" className={BTN} style={soft} onClick={() => setAsk(null)}>Annuler</button>
      </Question>

      <Question open={ask === 'category'} onClose={() => setAsk(null)} title="Changer de catégorie" large>
        <Limits items={items} imported={imported} shared={inShared} what="n'ont pas de catégorie" />
        {mine.length > 0 && (
          <div className="space-y-1.5">
            {(settings.categories ?? []).map(c => (
              <button key={c.id} type="button" onClick={() => void setCategory(c)} className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[15px] font-semibold" style={soft}>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: `${c.color}2E` }}><DynamicIcon name={c.icon} size={16} color={c.color} /></span>
                {c.name}
              </button>
            ))}
            <button type="button" onClick={() => void setCategory(null)} className="min-h-[50px] w-full rounded-2xl px-3 text-left text-[15px] font-semibold" style={{ ...soft, color: 'var(--text-secondary)' }}>Sans catégorie</button>
          </div>
        )}
      </Question>

      <Question open={ask === 'calendar'} onClose={() => setAsk(null)} title="Mettre dans un calendrier partagé" large>
        <Limits items={items} imported={imported} shared={inShared} what="sont déjà dans un calendrier partagé" />
        {mine.length > 0 && <CalendarList count={uniq(mine).length} onPick={moveTo} onCreate={() => { setAsk(null); openSharedSheet({ mode: 'create' }); }} />}
      </Question>

      <AnimatePresence>
        {toast && (
          <motion.div key={toast.key} initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} role="status"
            className="fixed left-4 right-4 z-[45] mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl px-4 py-1.5 shadow-xl"
            style={{ bottom: `calc(env(safe-area-inset-bottom) + ${on ? 148 : 104}px)`, backgroundColor: '#2C2C2E' }}>
            <span className="py-2 text-sm text-white">{toast.text}</span>
            {toast.undo && <button type="button" onClick={() => { vibrateLight(); void toast.undo?.(); setToast(null); }} className="min-h-[44px] flex-shrink-0 px-2 text-sm font-bold" style={{ color: 'var(--accent-ink)' }}>Annuler</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </>,
    document.body,
  );
}

function Question({ open, onClose, title, large, children }: { open: boolean; onClose: () => void; title: string; large?: boolean; children: ReactNode }) {
  return (
    <BottomSheet open={open} onClose={onClose} size={large ? 'large' : 'compact'} z={60}>
      <div className="space-y-3 px-5 pb-8">
        <h2 className="text-[20px] font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>{title}</h2>
        {children}
      </div>
    </BottomSheet>
  );
}
const Note = ({ children }: { children: ReactNode }) => <p className="text-[13px] leading-snug" style={{ color: 'var(--text-secondary)' }}>{children}</p>;

/** Ce qui sera touché : utile quand la sélection vient de plusieurs jours */
function ItemList({ items }: { items: Item[] }) {
  if (!items.length) return null;
  return (
    <ul className="max-h-[22dvh] overflow-y-auto rounded-2xl px-3.5 py-2" style={{ backgroundColor: 'var(--bg-secondary)' }}>
      {items.map(i => (
        <li key={`${i.task.id}|${i.date}`} className="flex items-center gap-2.5 py-1.5 text-sm" style={{ color: 'var(--text-primary)' }}>
          <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ backgroundColor: i.task.color }} />
          <span className="min-w-0 flex-1 truncate font-medium">{i.task.title}</span>
          {i.task.recurrence !== 'none' && <Repeat size={12} aria-label="Se répète" style={{ color: 'var(--text-secondary)' }} />}
          <span className="flex-shrink-0 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{when(i)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Tâches que l'action laisse de côté, et rappel pour celles qui se répètent */
function Limits({ items, imported, shared, what }: { items: Item[]; imported: number; shared: number; what: string }) {
  const own = items.filter(i => i.task.source !== 'calendar_ics' && !i.task.sharedCal);
  return (
    <>
      {own.length > 0 && <Note>Pour {plural(uniq(own).length)}.{own.some(i => i.task.recurrence !== 'none') && ' Une tâche qui se répète change à toutes ses dates.'}</Note>}
      {shared > 0 && <Note>{plural(shared)} ignorée{s(shared)} : les tâches de calendriers partagés {what}.</Note>}
      {imported > 0 && <Note>{imported} événement{s(imported)} Google ou iCloud ignoré{s(imported)} : ils se modifient dans leur calendrier d'origine.</Note>}
    </>
  );
}

function CalendarList({ count, onPick, onCreate }: { count: number; onPick: (c: SharedCalendar, meta: { name: string; color: string }) => Promise<void>; onCreate: () => void }) {
  const cals = useAppStore(st => st.settings.sharedCalendars);
  const rows = useShared(st => st.rows);
  return (
    <div className="space-y-1.5">
      {cals.map(c => {
        const meta = metaOf(c, rows[c.id]);
        return (
          <button key={c.id} type="button" onClick={() => void onPick(c, meta)} className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[15px] font-semibold" style={soft}>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: `${meta.color}2E` }}><Users size={16} color={meta.color} /></span>
            {meta.name}
          </button>
        );
      })}
      <button type="button" onClick={onCreate} className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[15px] font-semibold" style={{ ...soft, color: 'var(--accent-ink)' }}>
        <span className="flex h-8 w-8 items-center justify-center"><Plus size={18} /></span> Nouveau calendrier partagé
      </button>
      {cals.length > 0 && <Note>Tous les membres verront {count > 1 ? 'ces tâches' : 'cette tâche'}, notes comprises.</Note>}
    </div>
  );
}
