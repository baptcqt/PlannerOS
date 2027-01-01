// Ma routine : nom, exercices dans l'ordre, séries et récup. Rien n'est gardé avant « Enregistrer ».
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Equal, Ellipsis, Link2, Plus, Trash2 } from 'lucide-react';
import { Reorder, useDragControls } from 'framer-motion';
import { notify } from '@/lib/notice';
import { BottomSheet } from '../BottomSheet';
import { SwipeToDeleteRow } from '@/components/inbox/SwipeToDeleteRow';
import { useHaptics } from '@/hooks/useHaptics';
import { saveRoutine } from '@/sport/gym/store';
import { DEFAULT_REST, DEFAULT_SETS, type Routine, type RoutineItem } from '@/sport/gym/types';
import { setSuperset, supersetPlaces, tidy, type SupersetPlace } from '@/sport/gym/superset';
import { generateId } from '@/lib/dateUtils';
import { ActionBar } from './ActionBar';
import { SupersetBar, SupersetSheet, SupersetTag } from './Superset';
import { ExoPicker } from './ExoPicker';
import { itemLine, routineTotal } from './routineText';
import { SetsSheet } from './SetsSheet';
import { routineActions } from './routineActions';
import { Big, ExoImage, Round, TextButton } from './ui';
import { P, S, SOFT, useExoOf } from './kit';

export const MAX_ITEMS = 60;
/** Routine ouverte ; sans id : nouvelle (avec, au besoin, ses exercices déjà remplis) */
export type RoutineDraft = Partial<Routine>;
/** Une ligne de l'éditeur : son repère `k` ne sort pas d'ici (le même exercice peut revenir plusieurs fois) */
type Row = RoutineItem & { k: string };
const rowsOf = (items: RoutineItem[]): Row[] => items.map(x => ({ ...x, k: generateId() }));
const plain = (rows: Row[]): RoutineItem[] => tidy(rows).map(({ k: _k, ...x }) => x);

export function RoutineSheet({ draft, onClose, onSaved, z = 50 }: { draft: RoutineDraft | null; onClose: () => void; onSaved?: (r: Routine) => void; z?: number }) {
  // Fermer avec des changements : la question s'affiche, la feuille reste
  const [leaving, setLeaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const end = () => { setDirty(false); setLeaving(false); onClose(); };
  const close = () => { if (dirty) setLeaving(true); else end(); };
  return (
    <BottomSheet open={!!draft} onClose={close} z={z}>
      {draft && <Editor key={draft.id ?? 'new'} draft={draft} z={z} leaving={leaving} setLeaving={setLeaving} setDirty={setDirty} onClose={end} onSaved={onSaved} />}
    </BottomSheet>
  );
}

function Editor({ draft, z, leaving, setLeaving, setDirty, onClose, onSaved }: {
  draft: RoutineDraft; z: number; leaving: boolean; setLeaving: (v: boolean) => void; setDirty: (v: boolean) => void;
  onClose: () => void; onSaved?: (r: Routine) => void;
}) {
  const { vibrateLight, vibrateSuccess } = useHaptics();
  const [start] = useState(() => ({ name: draft.name ?? '', items: draft.items ?? [] }));
  const [name, setName] = useState(start.name);
  const [items, setItems] = useState<Row[]>(() => rowsOf(start.items));
  const [linking, setLinking] = useState<number | null>(null);
  const places = supersetPlaces(items);
  const [picking, setPicking] = useState(false);
  const [index, setIndex] = useState<number | null>(null);
  const [swiped, setSwiped] = useState<string | null>(null);
  const [moving, setMoving] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  // Exercices proposés d'avance (séance libre) : il y a déjà quelque chose à garder
  const dirty = useMemo(() => name.trim() !== start.name.trim() || JSON.stringify(plain(items)) !== JSON.stringify(start.items) || (!draft.id && start.items.length > 0), [name, items, start, draft.id]);
  useEffect(() => { setDirty(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (): Routine => {
    const r = saveRoutine({ id: draft.id, order: draft.order, name: name.trim() || 'Ma routine', items: plain(items) });
    vibrateSuccess();
    return r;
  };
  const finish = () => { if (!items.length) return; const r = save(); onClose(); onSaved?.(r); };
  const remove = (i: number) => {
    const before = items;
    setItems(tidy(items.filter((_, k) => k !== i)));
    setIndex(null);
    notify('Exercice retiré', { Icon: Trash2, undo: () => setItems(before) });
  };
  const move = (i: number, d: number) => setItems(l => { const n = [...l], [x] = n.splice(i, 1); n.splice(i + d, 0, x); return n; });
  const actions = routineActions(() => ({ id: draft.id ?? '', order: draft.order ?? 0, name: name.trim() || 'Ma routine', items: plain(items) }), onClose);

  return (
    <div className="px-4 pb-10">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate px-1 text-[22px] font-bold" style={P}>{draft.id ? 'Routine' : 'Nouvelle routine'}</span>
        {draft.id && <Round label="Plus d’actions" Icon={Ellipsis} onClick={() => setMenu(true)} />}
        <button type="button" disabled={!items.length} onClick={finish} className="min-h-[44px] rounded-full px-5 text-[16px] font-bold disabled:opacity-40"
          style={{ backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' }}>Enregistrer</button>
      </div>
      <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="Nom de la routine" aria-label="Nom de la routine" enterKeyHint="done"
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} className="mt-4 w-full bg-transparent px-1 font-bold outline-none" style={{ ...P, fontSize: 28 }} />
      <p className="px-1 pb-2 text-[14px]" style={S}>{items.length ? routineTotal(items) : 'Aucun exercice'}</p>

      <Reorder.Group axis="y" values={items} onReorder={setItems}>
        {items.map((x, i) => (
          <Line key={x.k} item={x} place={places[i]} swiped={swiped} setSwiped={setSwiped} onTap={() => { vibrateLight(); setIndex(i); }} onDelete={() => remove(i)} onGrip={() => setMoving(i)} />
        ))}
      </Reorder.Group>
      <button type="button" disabled={items.length >= MAX_ITEMS} onClick={() => { vibrateLight(); setPicking(true); }}
        className="mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-semibold disabled:opacity-40" style={{ ...SOFT, color: 'var(--accent-ink)' }}>
        <Plus size={19} /> Ajouter des exercices
      </button>

      <ExoPicker open={picking} z={z + 5} already={items.map(x => x.ex)} onClose={() => setPicking(false)}
        onPick={ids => setItems(l => [...l, ...rowsOf(ids.map(ex => ({ ex, sets: DEFAULT_SETS, rest: DEFAULT_REST })))].slice(0, MAX_ITEMS))} />
      <SetsSheet items={items} index={index} z={z + 5} onChange={setItems} onIndex={setIndex} onRemove={remove} onLink={setLinking} onClose={() => setIndex(null)} />
      <MoveBar index={moving} count={items.length} onMove={move} onRemove={remove} onLink={setLinking} onClose={() => setMoving(null)} names={items.map(x => x.ex)} />
      <SupersetSheet list={items.map(x => ({ id: x.k, ex: x.ex, ss: x.ss }))} at={linking ?? -1} z={z + 10} onClose={() => setLinking(null)} onSave={others => { setIndex(null); setItems(l => setSuperset(l, linking!, others)); }} />
      <ActionBar title={menu ? name.trim() || 'Ma routine' : null} actions={actions} onClose={() => setMenu(false)} z={z + 15} />
      <BottomSheet open={leaving} onClose={() => setLeaving(false)} size="compact" z={z + 10}>
        <div className="space-y-2 px-5 pb-6">
          <h2 className="pb-3 text-[22px] font-bold" style={P}>Garder tes changements ?</h2>
          {items.length ? <Big onClick={finish}>Garder</Big> : <Big onClick={() => setLeaving(false)}>Continuer</Big>}
          <TextButton danger onClick={() => { setLeaving(false); onClose(); }}>Abandonner</TextButton>
        </div>
      </BottomSheet>
    </div>
  );
}

/** Toucher la poignée : monter, descendre ou retirer sans glisser */
function MoveBar({ index, count, names, onMove, onRemove, onLink, onClose }: { index: number | null; count: number; names: string[]; onMove: (i: number, d: number) => void; onRemove: (i: number) => void; onLink: (i: number) => void; onClose: () => void }) {
  const exoOf = useExoOf();
  const i = index ?? 0;
  return (
    <ActionBar title={index === null ? null : exoOf(names[i] ?? '', '').name} onClose={onClose} z={80} actions={[
      { label: 'Monter', Icon: ArrowUp, run: () => onMove(i, -1), off: i === 0 },
      { label: 'Descendre', Icon: ArrowDown, run: () => onMove(i, 1), off: i >= count - 1 },
      { label: 'Superset', Icon: Link2, run: () => onLink(i), off: count < 2 },
      { label: 'Retirer', Icon: Trash2, run: () => onRemove(i), red: true },
    ]} />
  );
}

function Line({ item, place, swiped, setSwiped, onTap, onDelete, onGrip }: { item: Row; place: SupersetPlace | null; swiped: string | null; setSwiped: (id: string | null) => void; onTap: () => void; onDelete: () => void; onGrip: () => void }) {
  const controls = useDragControls();
  const exo = useExoOf()(item.ex, 'Exercice inconnu');
  const { vibrateMedium } = useHaptics();
  return (
    <Reorder.Item value={item} dragListener={false} dragControls={controls} onDragStart={vibrateMedium} className="relative list-none" whileDrag={{ scale: 1.02, zIndex: 5 }}>
      <SwipeToDeleteRow id={item.k} openId={swiped} setOpenId={setSwiped} onDelete={onDelete} onTap={onTap}>
        <div className="relative flex min-h-[64px] items-center gap-3 pl-3" style={{ backgroundColor: 'var(--bg-card)' }}>
          {place && <SupersetBar n={place.n} />}
          <button type="button" className="flex min-h-[64px] min-w-0 flex-1 items-center gap-3 text-left">
            <ExoImage exo={exo} />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 text-[15px] font-semibold leading-tight" style={P}>{exo.name}</span>
              <span className="mt-0.5 block text-[13px]" style={S}>{itemLine(item, place)}</span>
            </span>
            {place?.first && <SupersetTag n={place.n} />}
          </button>
          <button type="button" aria-label={`Déplacer ${exo.name}`} onClick={e => { e.stopPropagation(); onGrip(); }}
            onPointerDown={e => { e.stopPropagation(); controls.start(e); }} style={{ ...S, touchAction: 'none' }} className="flex h-[64px] w-12 flex-shrink-0 items-center justify-center">
            <Equal size={20} />
          </button>
        </div>
      </SwipeToDeleteRow>
    </Reorder.Item>
  );
}
