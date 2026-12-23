// Filtre de l'agenda par catégorie : on coche les catégories à afficher (rien de coché = tout).
// Toutes les catégories (par défaut ou de projet) se renomment et se suppriment ici.
import { onColor } from '@/lib/contrast';
import { useEffect, useState } from 'react';
import type { TaskCategory } from '@/types';
import { IconPicker } from '@/components/task/IconPicker';
import { PALETTE } from '@/lib/palette';
import { Check, ChevronRight, ListChecks, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { useSelection } from '@/lib/selection';
import { calFilterId, NO_CATEGORY } from '@/lib/categories';
import { membersOf, metaOf, openSharedSheet, useShared } from '@/lib/shared';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { BottomSheet } from '@/components/sport/BottomSheet';

export function FilterSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings, updateSettings, tasks, updateTask } = useAppStore(useShallow(s => ({
    settings: s.settings, updateSettings: s.updateSettings, tasks: s.tasks, updateTask: s.updateTask,
  })));
  const [confirm, setConfirm] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  /** Mode « Modifier » : crayons et corbeilles visibles seulement dans ce mode */
  const [manage, setManage] = useState(false);
  /** Dernière suppression, annulable quelques secondes */
  const [undo, setUndo] = useState<{ cat: TaskCategory; index: number; taskIds: string[]; inFilter: boolean } | null>(null);
  // À la fermeture : on quitte le mode Modifier et on oublie une confirmation en cours
  useEffect(() => { if (!open) { setManage(false); setConfirm(null); setEditing(null); } }, [open]);
  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => setUndo(null), 8000);
    return () => window.clearTimeout(id);
  }, [undo]);
  const filter = settings.agendaFilter ?? [];
  const dotsRoutines = settings.dotsRoutines;
  const categories = settings.categories ?? [];
  const accent = settings.accentColor;

  const toggle = (id: string) => {
    const next = filter.includes(id) ? filter.filter(x => x !== id) : [...filter, id];
    void updateSettings({ agendaFilter: next });
  };
  const remove = async (id: string) => {
    setConfirm(null);
    const index = categories.findIndex(c => c.id === id);
    if (index < 0) return;
    // Les tâches de cette catégorie passent « Sans catégorie » (elles gardent couleur et icône)
    const taskIds = tasks.filter(x => x.categoryId === id).map(t => t.id);
    setUndo({ cat: categories[index], index, taskIds, inFilter: filter.includes(id) });
    for (const tid of taskIds) await updateTask(tid, { categoryId: undefined });
    await updateSettings({ categories: categories.filter(c => c.id !== id), agendaFilter: filter.filter(x => x !== id) });
  };
  const restore = async () => {
    if (!undo) return;
    const { cat, index, taskIds, inFilter } = undo;
    setUndo(null);
    const list = [...categories];
    list.splice(Math.min(index, list.length), 0, cat);
    await updateSettings({ categories: list, agendaFilter: inFilter ? [...filter, cat.id] : filter });
    for (const tid of taskIds) await updateTask(tid, { categoryId: cat.id });
  };
  const save = (id: string, patch: Partial<TaskCategory> | null) => {
    setEditing(null);
    if (!patch) return;
    void updateSettings({ categories: categories.map(c => (c.id === id ? { ...c, ...patch } : c)) });
  };
  const count = (id: string) => tasks.filter(t => !t.sharedCal && (t.categoryId ?? NO_CATEGORY) === id && t.date !== null).length;

  const rows = [...categories.map(c => ({ ...c, custom: true })), { id: NO_CATEGORY, name: 'Sans catégorie', color: '#8E8E93', icon: 'Circle', custom: false }];

  return (
    <BottomSheet open={open} onClose={onClose} header={
      <div className="flex items-end justify-between px-5 pb-2">
        <div className="min-w-0">
          <h2 className="whitespace-nowrap text-[22px] font-bold" style={{ color: 'var(--text-primary)' }}>Filtrer l'agenda</h2>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {filter.length ? `${filter.length} filtre${filter.length > 1 ? 's' : ''} actif${filter.length > 1 ? 's' : ''}` : 'Tout est affiché'}
          </p>
        </div>
        <div className="flex flex-shrink-0 gap-2">
          {filter.length > 0 && !manage && (
            <button type="button" onClick={() => void updateSettings({ agendaFilter: [] })}
              className="whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold" style={{ backgroundColor: `${accent}26`, color: 'var(--accent-ink)' }}>
              Tout voir
            </button>
          )}
          <button type="button" onClick={() => { setManage(m => !m); setConfirm(null); setEditing(null); }}
            className="rounded-xl px-3 py-2 text-sm font-semibold"
            style={manage ? { backgroundColor: accent, color: 'var(--on-accent)' } : { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
            {manage ? 'OK' : 'Modifier'}
          </button>
        </div>
      </div>
    }>
      <div className="space-y-1.5 px-5 pb-10 pt-1">
        {/* L'appui long ne se devine pas : la sélection s'ouvre aussi d'ici, une fois le filtre choisi */}
        {!manage && (
          <button type="button" onClick={() => { useSelection.getState().start(); onClose(); }}
            className="mb-2 flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3 text-left" style={{ backgroundColor: `${accent}26` }}>
            <span className="flex h-8 w-8 items-center justify-center"><ListChecks size={18} style={{ color: 'var(--accent-ink)' }} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold" style={{ color: 'var(--accent-ink)' }}>Sélectionner des tâches</span>
              <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>Ou appui long sur une tâche de l'agenda</span>
            </span>
          </button>
        )}
        <SharedList filter={filter} toggle={toggle} />
        <h3 className="px-1 pb-0.5 pt-3 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>Catégories</h3>
        {rows.map(c => {
          const on = filter.includes(c.id);
          return (
            <div key={c.id}>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => toggle(c.id)} aria-pressed={on}
                className="flex min-h-[50px] flex-1 items-center gap-3 rounded-2xl px-3 text-left"
                style={{ backgroundColor: on ? `${c.color}26` : 'var(--bg-secondary)', boxShadow: on ? `inset 0 0 0 1.5px ${c.color}` : 'none' }}>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: `${c.color}2E` }}>
                  <DynamicIcon name={c.icon} size={16} color={c.color} />
                </span>
                <span className="flex-1 text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{c.name}</span>
                <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{count(c.id) || ''}</span>
                <span className="flex h-6 w-6 items-center justify-center rounded-full"
                  style={{ backgroundColor: on ? c.color : 'transparent', boxShadow: on ? 'none' : 'inset 0 0 0 2px var(--border-subtle)' }}>
                  {on && <Check size={14} strokeWidth={3} color="#FFFFFF" />}
                </span>
              </button>
              {manage && c.custom && confirm !== c.id && (
                <button type="button" onClick={() => { setConfirm(null); setEditing(editing === c.id ? null : c.id); }} aria-label={`Modifier la catégorie ${c.name}`}
                  className="flex h-[50px] items-center justify-center rounded-2xl px-3"
                  style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}>
                  <Pencil size={16} />
                </button>
              )}
              {manage && c.custom && confirm !== c.id && (
                <button type="button" onClick={() => { setEditing(null); setConfirm(c.id); }} aria-label={`Supprimer la catégorie ${c.name}`}
                  className="flex h-[50px] items-center justify-center rounded-2xl px-3"
                  style={{ backgroundColor: 'var(--bg-secondary)', color: '#F27979' }}>
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            {/* Confirmation : Annuler ou Supprimer, sous la ligne */}
            {confirm === c.id && (
              <div className="mt-1.5 flex items-center gap-2 rounded-2xl p-2" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                <span className="flex-1 px-1 text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
                  Supprimer « {c.name} » ?{count(c.id) ? ` Ses tâches passent « Sans catégorie ».` : ''}
                </span>
                <button type="button" onClick={() => setConfirm(null)} className="rounded-xl px-3 py-2 text-sm font-semibold"
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Annuler</button>
                <button type="button" onClick={() => void remove(c.id)} aria-label={`Confirmer la suppression de ${c.name}`}
                  className="rounded-xl px-3 py-2 text-sm font-bold text-white" style={{ backgroundColor: 'var(--danger-bg)' }}>Supprimer</button>
              </div>
            )}
            {editing === c.id && manage && <CategoryEditor cat={c} onDone={patch => save(c.id, patch)} />}
            </div>
          );
        })}
        {undo && (
          <div className="flex items-center gap-2 rounded-2xl px-3 py-2" style={{ backgroundColor: 'var(--bg-secondary)', boxShadow: `inset 0 0 0 1.5px ${accent}` }}>
            <span className="flex-1 text-sm" style={{ color: 'var(--text-primary)' }}>« {undo.cat.name} » supprimée</span>
            <button type="button" onClick={() => void restore()} className="rounded-xl px-3 py-2 text-sm font-bold" style={{ backgroundColor: accent, color: 'var(--on-accent)' }}>
              Annuler
            </button>
          </div>
        )}
        {/* Points sous les jours (bandeau des semaines et vue calendrier) : la liste des tâches ne change pas */}
        <button type="button" role="switch" aria-checked={!!dotsRoutines} onClick={() => void updateSettings({ dotsRoutines: !dotsRoutines })}
          className="mt-3 flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3 py-3 text-left" style={{ backgroundColor: 'var(--bg-secondary)' }}>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Routines dans les points</span>
            <span className="block text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>Montrer aussi les tâches de tous les jours sous les dates (jamais le lever ni le coucher).</span>
          </span>
          <span className="relative h-[31px] w-[51px] flex-shrink-0 rounded-full transition-colors" style={{ backgroundColor: dotsRoutines ? '#34C759' : 'var(--border-subtle)' }}>
            <span className="absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow transition-[left]" style={{ left: dotsRoutines ? 22 : 2 }} />
          </span>
        </button>
        <p className="px-1 pt-2 text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
          Rien de coché : toutes les tâches s'affichent. Une catégorie se crée depuis une tâche (Catégorie › Nouvelle), « Modifier » permet de changer une catégorie (nom, couleur, icône) ou de la supprimer.
        </p>
      </div>
    </BottomSheet>
  );
}


/** Calendriers partagés : afficher / masquer, ouvrir (membres, invitation), créer */
function SharedList({ filter, toggle }: { filter: string[]; toggle: (id: string) => void }) {
  const cals = useAppStore(s => s.settings.sharedCalendars);
  const rows = useShared(s => s.rows);
  const me = useShared(s => s.me);
  return (
    <>
      <h3 className="px-1 pb-0.5 text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>Calendriers partagés</h3>
      {cals.map(c => {
        const { name, color } = metaOf(c, rows[c.id]);
        const on = filter.includes(calFilterId(c.id));
        const n = membersOf(rows[c.id], me[c.id]).length;
        return (
          <div key={c.id} className="flex items-center gap-2">
            <button type="button" onClick={() => toggle(calFilterId(c.id))} aria-pressed={on}
              className="flex min-h-[50px] min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 text-left"
              style={{ backgroundColor: on ? `${color}26` : 'var(--bg-secondary)', boxShadow: on ? `inset 0 0 0 1.5px ${color}` : 'none' }}>
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${color}2E` }}><Users size={16} color={color} /></span>
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{name}</span>
              <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: on ? color : 'transparent', boxShadow: on ? 'none' : 'inset 0 0 0 2px var(--border-subtle)' }}>
                {on && <Check size={14} strokeWidth={3} color={onColor(color)} />}
              </span>
            </button>
            <button type="button" onClick={() => openSharedSheet({ mode: 'manage', cal: c.id })} aria-label={`Membres et invitation de ${name}`}
              className="flex h-[50px] items-center gap-1 rounded-2xl px-3 text-sm font-semibold" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}>
              {n || ''} <ChevronRight size={16} />
            </button>
          </div>
        );
      })}
      <button type="button" onClick={() => openSharedSheet({ mode: 'create' })}
        className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3 text-left text-[15px] font-semibold" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--accent-ink)' }}>
        <span className="flex h-8 w-8 items-center justify-center"><Plus size={18} /></span> Nouveau calendrier partagé
      </button>
    </>
  );
}

/** Modifier une catégorie : nom, couleur et icône. Les tâches existantes gardent leur couleur. */
function CategoryEditor({ cat, onDone }: { cat: TaskCategory; onDone: (patch: Partial<TaskCategory> | null) => void }) {
  const [name, setName] = useState(cat.name);
  const [color, setColor] = useState(cat.color);
  const [icon, setIcon] = useState(cat.icon);
  return (
    <div className="mt-1.5 space-y-3 rounded-2xl p-3" style={{ backgroundColor: 'var(--bg-secondary)' }}>
      <input autoFocus value={name} onChange={e => setName(e.target.value)} aria-label="Nom de la catégorie"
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
