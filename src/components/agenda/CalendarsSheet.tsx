// « Calendriers », comme dans l'app d'Apple : coché = affiché. Mes calendriers (les catégories des tâches),
// ceux partagés avec des amis, et les abonnements (Google, iCloud). Créer : bouton du bas.
import { onColor } from '@/lib/contrast';
import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { TaskCategory } from '@/types';
import { IconPicker } from '@/components/task/IconPicker';
import { PALETTE } from '@/lib/palette';
import { CalendarPlus, Check, Info, Pencil, Rss, Trash2, Users } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { calFilterId, feedFilterId, NO_CATEGORY } from '@/lib/categories';
import { generateId } from '@/lib/dateUtils';
import { providerOf } from '@/lib/icsParser';
import { metaOf, openSharedSheet, useShared } from '@/lib/shared';
import { BottomSheet } from '@/components/sport/BottomSheet';

const SEEN_KEY = 'planneros:calendars-seen';
const PROVIDER = { google: 'Google', icloud: 'iCloud', other: 'Abonnement' } as const;
const muted = { color: 'var(--text-secondary)' };

export function CalendarsSheet({ open, onClose, onSubscribe }: { open: boolean; onClose: () => void; onSubscribe: () => void }) {
  const { settings, updateSettings, tasks, updateTask } = useAppStore(useShallow(s => ({
    settings: s.settings, updateSettings: s.updateSettings, tasks: s.tasks, updateTask: s.updateTask,
  })));
  const rows = useShared(s => s.rows);
  const [confirm, setConfirm] = useState<string | null>(null);
  /** Calendrier en cours de modification, ou 'new' */
  const [editing, setEditing] = useState<string | null>(null);
  /** Mode « Modifier » : crayons et corbeilles visibles seulement dans ce mode */
  const [manage, setManage] = useState(false);
  const [menu, setMenu] = useState(false);
  /** Dernière suppression, annulable quelques secondes */
  const [undo, setUndo] = useState<{ cat: TaskCategory; index: number; taskIds: string[]; wasHidden: boolean } | null>(null);
  // L'astuce de la sélection : montrée à la première ouverture, puis plus jamais
  const [tip, setTip] = useState(false);
  useEffect(() => {
    if (open) { try { if (localStorage.getItem(SEEN_KEY) !== '1') { setTip(true); localStorage.setItem(SEEN_KEY, '1'); } } catch { /* privé */ } return; }
    setManage(false); setConfirm(null); setEditing(null); setMenu(false); setTip(false);
  }, [open]);
  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => setUndo(null), 8000);
    return () => window.clearTimeout(id);
  }, [undo]);
  const hidden = settings.agendaHidden ?? [];
  const dotsRoutines = settings.dotsRoutines;
  const categories = settings.categories ?? [];
  const accent = settings.accentColor;
  const feeds = settings.calendarFeeds ?? [];

  const toggle = (id: string) => void updateSettings({ agendaHidden: hidden.includes(id) ? hidden.filter(x => x !== id) : [...hidden, id] });
  const remove = async (id: string) => {
    setConfirm(null);
    const index = categories.findIndex(c => c.id === id);
    if (index < 0) return;
    // Ses tâches passent « Sans calendrier » (elles gardent couleur et icône)
    const taskIds = tasks.filter(x => x.categoryId === id).map(t => t.id);
    setUndo({ cat: categories[index], index, taskIds, wasHidden: hidden.includes(id) });
    for (const tid of taskIds) await updateTask(tid, { categoryId: undefined });
    await updateSettings({ categories: categories.filter(c => c.id !== id), agendaHidden: hidden.filter(x => x !== id) });
  };
  const restore = async () => {
    if (!undo) return;
    const { cat, index, taskIds, wasHidden } = undo;
    setUndo(null);
    const list = [...categories];
    list.splice(Math.min(index, list.length), 0, cat);
    await updateSettings({ categories: list, agendaHidden: wasHidden ? [...hidden, cat.id] : hidden });
    for (const tid of taskIds) await updateTask(tid, { categoryId: cat.id });
  };
  const save = (id: string, patch: Partial<TaskCategory> | null) => {
    setEditing(null);
    if (!patch) return;
    if (id === 'new') void updateSettings({ categories: [...categories, { id: generateId(), name: patch.name!, color: patch.color!, icon: patch.icon! }] });
    else void updateSettings({ categories: categories.map(c => (c.id === id ? { ...c, ...patch } : c)) });
  };
  const used = (id: string) => tasks.some(t => !t.sharedCal && t.source !== 'calendar_ics' && (t.categoryId ?? NO_CATEGORY) === id);
  const line = (id: string, name: string, color: string, extra?: ReactNode, sub?: string) => (
    <Line key={id} name={name} sub={sub} color={color} on={!hidden.includes(id)} onToggle={() => toggle(id)}>{extra}</Line>
  );

  return (
    <BottomSheet open={open} onClose={onClose} header={
      <div className="flex min-h-[44px] items-center justify-between px-5 pb-2">
        <h2 className="text-[22px] font-bold" style={{ color: 'var(--text-primary)' }}>Calendriers</h2>
        <div className="flex gap-2">
          {hidden.length > 0 && !manage && (
            <button type="button" onClick={() => void updateSettings({ agendaHidden: [] })} className="min-h-[40px] whitespace-nowrap rounded-full px-3.5 text-sm font-semibold"
              style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>Tout afficher</button>
          )}
          <button type="button" onClick={() => { setManage(m => !m); setConfirm(null); setEditing(null); }} className="min-h-[40px] rounded-full px-3.5 text-sm font-semibold"
            style={manage ? { backgroundColor: 'var(--text-primary)', color: 'var(--bg-card)' } : { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
            {manage ? 'OK' : 'Modifier'}
          </button>
        </div>
      </div>
    }>
      <div className="px-5 pb-10">
        {tip && <p className="pb-3 text-[13px]" style={muted}>Astuce : appui long sur une tâche pour en sélectionner plusieurs.</p>}

        <Group title="Mes calendriers">
          {categories.map(c => (
            <div key={c.id}>
              {line(c.id, c.name, c.color, manage && confirm !== c.id && (
                <>
                  <Act label={`Modifier ${c.name}`} onClick={() => { setConfirm(null); setEditing(editing === c.id ? null : c.id); }}><Pencil size={18} /></Act>
                  <Act label={`Supprimer ${c.name}`} danger onClick={() => { setEditing(null); setConfirm(c.id); }}><Trash2 size={18} /></Act>
                </>
              ))}
              {confirm === c.id && (
                <div className="flex items-center gap-2 px-3 pb-3">
                  <span className="flex-1 text-xs leading-snug" style={muted}>{used(c.id) ? 'Ses tâches sont gardées, sans calendrier.' : 'Aucune tâche dedans.'}</span>
                  <button type="button" onClick={() => setConfirm(null)} className="min-h-[40px] rounded-xl px-3 text-sm font-semibold" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Annuler</button>
                  <button type="button" onClick={() => void remove(c.id)} aria-label={`Confirmer la suppression de ${c.name}`} className="min-h-[40px] rounded-xl px-3 text-sm font-bold text-white" style={{ backgroundColor: 'var(--danger-bg)' }}>Supprimer</button>
                </div>
              )}
              {editing === c.id && manage && <CalendarEditor cat={c} onDone={patch => save(c.id, patch)} />}
            </div>
          ))}
          {line(NO_CATEGORY, 'Sans calendrier', '#8E8E93')}
        </Group>

        {settings.sharedCalendars.length > 0 && (
          <Group title="Partagés">
            {settings.sharedCalendars.map(c => {
              const { name, color } = metaOf(c, rows[c.id]);
              return line(calFilterId(c.id), name, color, <Act label={`Membres et invitation de ${name}`} onClick={() => openSharedSheet({ mode: 'manage', cal: c.id })}><Info size={21} /></Act>);
            })}
          </Group>
        )}

        {feeds.length > 0 && (
          <Group title="Abonnements">
            {feeds.map(f => {
              const kind = PROVIDER[providerOf(f.url)];
              return line(feedFilterId(f.id), f.name, f.color, null, f.name.toLowerCase().includes(kind.toLowerCase()) ? undefined : kind);
            })}
          </Group>
        )}

        {/* Points sous les jours (semaine et mois) : la liste des tâches ne change pas */}
        <div className="mt-6 overflow-hidden rounded-[22px]" style={{ backgroundColor: 'var(--bg-secondary)' }}>
          <button type="button" role="switch" aria-checked={!!dotsRoutines} onClick={() => void updateSettings({ dotsRoutines: !dotsRoutines })} className="flex min-h-[54px] w-full items-center gap-3 px-4 text-left">
            <span className="min-w-0 flex-1 text-[16px]" style={{ color: 'var(--text-primary)' }}>Points des routines</span>
            <span className="relative h-[31px] w-[51px] flex-shrink-0 rounded-full transition-colors" style={{ backgroundColor: dotsRoutines ? '#34C759' : 'var(--border-subtle)' }}>
              <span className="absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow transition-[left]" style={{ left: dotsRoutines ? 22 : 2 }} />
            </span>
          </button>
        </div>

        <div className="mt-6 overflow-hidden rounded-[22px]" style={{ backgroundColor: 'var(--bg-secondary)' }}>
          {editing === 'new' ? <div className="pt-2"><CalendarEditor cat={{ name: '', color: accent, icon: 'Star' }} onDone={patch => save('new', patch)} /></div> : (
            <>
              <button type="button" aria-expanded={menu} onClick={() => setMenu(m => !m)} className="flex min-h-[54px] w-full items-center gap-3 px-4 text-left text-[16px] font-medium" style={{ color: 'var(--text-primary)' }}>
                <CalendarPlus size={21} /> Nouveau calendrier
              </button>
              <AnimatePresence initial={false}>
                {menu && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden"
                    onAnimationComplete={() => document.getElementById('cal-menu-end')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}>
                    <New icon={<Pencil size={18} />} label="Pour moi" onClick={() => { setMenu(false); setEditing('new'); }} />
                    <New icon={<Users size={18} />} label="Partagé avec des amis" onClick={() => { setMenu(false); openSharedSheet({ mode: 'create' }); }} />
                    <New icon={<Rss size={18} />} label="Abonnement Google ou iCloud" onClick={onSubscribe} />
                    <span id="cal-menu-end" />
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}
        </div>
      </div>
      <AnimatePresence>
        {undo && (
          <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} role="status" className="sticky bottom-3 mx-5 flex items-center gap-3 rounded-2xl px-4 py-1 shadow-xl" style={{ backgroundColor: '#3A3A3C' }}>
            <span className="flex-1 truncate text-sm text-white">« {undo.cat.name} » supprimé</span>
            <button type="button" onClick={() => void restore()} className="min-h-[44px] px-2 text-sm font-bold" style={{ color: 'var(--accent-ink)' }}>Annuler</button>
          </motion.div>
        )}
      </AnimatePresence>
    </BottomSheet>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-6">
      <h3 className="px-4 pb-1.5 text-[15px] font-semibold" style={muted}>{title}</h3>
      <div className="divide-y divide-[color:var(--glass-line)] overflow-hidden rounded-[22px]" style={{ backgroundColor: 'var(--bg-secondary)' }}>{children}</div>
    </section>
  );
}

/** Une ligne : rond coloré coché = affiché */
function Line({ name, sub, color, on, onToggle, children }: { name: string; sub?: string; color: string; on: boolean; onToggle: () => void; children?: ReactNode }) {
  return (
    <div className="flex items-center pr-1.5">
      <button type="button" role="checkbox" aria-checked={on} aria-label={name} onClick={onToggle} className="flex min-h-[54px] min-w-0 flex-1 items-center gap-4 pl-4 text-left">
        <span className="flex h-[24px] w-[24px] flex-shrink-0 items-center justify-center rounded-full transition-colors" style={{ backgroundColor: on ? color : 'transparent', boxShadow: `inset 0 0 0 1.8px ${color}` }}>
          {on && <Check size={14} strokeWidth={3} color={onColor(color)} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px]" style={{ color: 'var(--text-primary)' }}>{name}</span>
          {sub && <span className="block text-xs" style={muted}>{sub}</span>}
        </span>
      </button>
      {children}
    </div>
  );
}

function Act({ label, danger, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-label={label} onClick={onClick} className="flex h-11 w-11 flex-shrink-0 items-center justify-center" style={danger ? { color: 'var(--danger-ink)' } : muted}>{children}</button>;
}

function New({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[50px] w-full items-center gap-3 px-4 text-left text-[15px]" style={{ color: 'var(--text-primary)', borderTop: '1px solid var(--glass-line)' }}>
      <span className="flex w-[21px] justify-center" style={muted}>{icon}</span>{label}
    </button>
  );
}

/** Créer ou modifier un calendrier : nom, couleur et icône. Les tâches existantes gardent leur couleur. */
function CalendarEditor({ cat, onDone }: { cat: Omit<TaskCategory, 'id'>; onDone: (patch: Partial<TaskCategory> | null) => void }) {
  const [name, setName] = useState(cat.name);
  const [color, setColor] = useState(cat.color);
  const [icon, setIcon] = useState(cat.icon);
  return (
    <div className="space-y-3 px-3 pb-3 pt-1">
      <input autoFocus placeholder="Nom du calendrier" value={name} onChange={e => setName(e.target.value)} aria-label="Nom du calendrier"
        className="w-full rounded-xl px-3 py-2.5 text-[15px] font-semibold outline-none"
        style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', boxShadow: `inset 0 0 0 1.5px ${color}` }} />
      <div className="flex flex-wrap gap-2">
        {PALETTE.map(col => (
          <button key={col} type="button" onClick={() => setColor(col)} aria-label={`Couleur ${col}`}
            className="h-8 w-8 rounded-full border-2" style={{ backgroundColor: col, borderColor: col === color ? '#FFFFFF' : 'transparent' }} />
        ))}
      </div>
      <IconPicker selectedIcon={icon} accentColor={color} onSelect={setIcon} />
      <div className="flex gap-2">
        <button type="button" onClick={() => onDone(null)} className="flex-1 rounded-xl py-2.5 text-sm font-semibold"
          style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Annuler</button>
        <button type="button" onClick={() => onDone(name.trim() ? { name: name.trim(), color, icon } : null)}
          className="flex-1 rounded-xl py-2.5 text-sm font-bold" style={{ backgroundColor: color, color: onColor(color) }}>Enregistrer</button>
      </div>
    </div>
  );
}
