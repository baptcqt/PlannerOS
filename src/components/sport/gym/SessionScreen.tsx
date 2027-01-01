// La séance, en plein écran : une carte par exercice, ses séries à cocher, le repos en bas.
// La même page sert à une séance passée et à une correction (sans chrono ni repos).
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, Check, ChevronDown, Ellipsis, Link2, Play, Plus, Repeat2, Square, Timer, Trash2, X } from 'lucide-react';
import { useHaptics } from '@/hooks/useHaptics';
import { useNow } from '@/hooks/useNow';
import { toLocalDateStr } from '@/lib/dateUtils';
import { notify } from '@/lib/notice';
import { SwipeToDeleteRow } from '@/components/inbox/SwipeToDeleteRow';
import { useSportStore } from '@/sport/useSportStore';
import { clock, num, previousSets, restText, shortText, suggestion } from '@/sport/gym/calc';
import { finishSession, giveUp, refOf } from '@/sport/gym/actions';
import {
  addExos, addSet, check, checkAll, doneSets, isForgotten, linkExos, liveStats, liveTitle, moveExo, nextInSuperset, removeExo, removeSet, replaceExo, setRest, setValues, shiftRest, startTimer, stopRest, stopTimer,
  uncheck, useLive, type Live, type LiveExo, type LiveSet, type Slot,
} from '@/sport/gym/live';
import { order, press, readField, shownText, valueText, writeField, type Field, type Key } from '@/sport/gym/pad';
import type { SetLog } from '@/sport/gym/types';
import { supersetPlaces, type SupersetPlace } from '@/sport/gym/superset';
import { ActionBar } from './ActionBar';
import { SupersetBar, SupersetSheet, SupersetTag } from './Superset';
import { ExoPicker } from './ExoPicker';
import { FinishSheet, QuitSheet, RestSheet, RpeSheet } from './SessionSheets';
import { Keypad } from './Keypad';
import { Big, ExoImage, Round, TextButton } from './ui';
import { CARD, durationText, isFuture, LIFT, P, S, SOFT, spanOf, useExoOf } from './kit';

const GREEN = '#30D158';
const DONE = { backgroundColor: `color-mix(in srgb, ${GREEN} 22%, var(--bg-card))` } as const;
/** Série | Avant | cases | RPE | coche */
const COLS = { two: '30px minmax(0,1fr) 62px 54px 46px 44px', one: '30px minmax(0,1fr) 122px 46px 44px' };

export function SessionScreen() {
  const open = useLive(s => s.open);
  // À la sortie, l'animation garde la dernière séance affichée
  const l = useLive(s => (s.open ? s[s.open] : null));
  return createPortal(
    <AnimatePresence>
      {open && l && (
        <motion.div key={open} role="dialog" aria-label="Séance" className="fixed inset-0 rail:left-[88px]" style={{ zIndex: 45, backgroundColor: 'var(--bg-app)' }}
          initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 400, damping: 40 }}>
          <Page slot={open} l={l} />
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

interface Cell { ex: string; set: string; field: Field; text: string | null }

function Page({ slot, l }: { slot: Slot; l: Live }) {
  const patch = (f: (l: Live) => Live) => useLive.getState().patch(slot, f);
  const { vibrateLight, vibrateMedium } = useHaptics();
  const workouts = useSportStore(s => s.workouts);
  const direct = l.kind === 'live';
  const [cell, setCell] = useState<Cell | null>(null);
  const [rpe, setRpe] = useState<{ ex: string; set: string } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [restOf, setRestOf] = useState<string | null>(null);
  const [picking, setPicking] = useState<'add' | { replace: string } | null>(null);
  const [ask, setAsk] = useState<'finish' | 'quit' | null>(null);
  const [swiped, setSwiped] = useState<string | null>(null);
  const [start] = useState(l);
  const scroller = useRef<HTMLDivElement>(null);
  /** Superset : série à faire maintenant, et feuille pour choisir avec quoi enchaîner */
  const [upNext, setUpNext] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const places = supersetPlaces(l.exos);
  /** Série cochée dans un superset : la page va toute seule à l'exercice suivant du tour */
  const follow = (k: string) => {
    const to = direct ? nextInSuperset(useLive.getState()[slot]!, k) : null;
    setUpNext(to?.set ?? null);
    if (to) window.setTimeout(() => scroller.current?.querySelector(`[data-set="${to.set}"]`)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 180);
  };

  // Valeurs de la dernière séance de chaque exercice, avant celle-ci
  const exKey = l.exos.map(e => e.ex).join();
  const known = useMemo(() => new Map(exKey.split(',').map(ex => [ex, previousSets(workouts, ex, l.start, `pos-${l.id}`)])), [workouts, exKey, l.start, l.id]);
  // Exercice présent deux fois : la seconde reprend les séries de la fois d'avant là où la première s'arrête
  const prevOf = (e: LiveExo) => {
    const all = known.get(e.ex) ?? [], from = l.exos.slice(0, l.exos.indexOf(e)).reduce((n, x) => n + (x.ex === e.ex ? x.sets.length : 0), 0);
    return from < all.length ? all.slice(from) : all;
  };
  const shownOf = (e: LiveExo, i: number): SetLog => suggestion(e.sets, i, prevOf(l.exos.find(x => x.k === e.k) ?? e), e.mode);
  const stats = liveStats(l);

  const openCell = (ex: string, set: string, field: Field) => { vibrateLight(); setRpe(null); setCell({ ex, set, field, text: null }); };
  const current = cell && l.exos.find(e => e.k === cell.ex)?.sets.find(s => s.id === cell.set);
  const exoOfCell = cell && l.exos.find(e => e.k === cell.ex);
  const shownValue = cell && exoOfCell && current ? current[cell.field] ?? shownOf(exoOfCell, exoOfCell.sets.indexOf(current))[cell.field] : undefined;
  const key = (k: Key) => {
    if (!cell) return;
    const text = press(cell.field, cell.text, shownValue, k);
    setCell({ ...cell, text });
    const v = readField(cell.field, text);
    // Une série déjà cochée garde ses répétitions (ou son temps) : vider la case ne la casse pas
    if (v === undefined && current?.done && cell.field !== 'kg') return;
    if (!v && current?.done && cell.field !== 'kg') return;
    patch(setValues(cell.ex, cell.set, { [cell.field]: v }));
  };
  const next = () => {
    if (!cell) return;
    const flat = l.exos.flatMap(e => e.sets.flatMap(s => order(e.mode).map(field => ({ ex: e.k, set: s.id, field }))));
    const i = flat.findIndex(c => c.ex === cell.ex && c.set === cell.set && c.field === cell.field);
    setCell(flat[i + 1] && flat[i + 1].ex === cell.ex ? { ...flat[i + 1], text: null } : null);
  };
  // La case touchée reste visible au-dessus du clavier
  useEffect(() => {
    if (!cell) return;
    const t = window.setTimeout(() => scroller.current?.querySelector(`[data-set="${cell.set}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
    return () => window.clearTimeout(t);
  }, [cell?.set]); // eslint-disable-line react-hooks/exhaustive-deps

  const tick = (e: LiveExo, s: LiveSet, i: number) => {
    setSwiped(null);
    if (direct && e.mode !== 'reps' && !s.done) {
      vibrateMedium();
      if (l.timer?.set === s.id) { patch(stopTimer(shownOf(e, i))); follow(e.k); } else { setCell(null); patch(startTimer(e.k, s.id)); }
      return;
    }
    if (s.done) { vibrateLight(); patch(uncheck(e.k, s.id)); return; }
    const before = doneSets(l).length;
    patch(check(e.k, s.id, shownOf(e, i)));
    // Rien à cocher : on ouvre la case qui manque
    if (doneSets(useLive.getState()[slot]!).length === before) openCell(e.k, s.id, e.mode === 'reps' ? 'reps' : 's');
    else { vibrateMedium(); if (cell?.set === s.id) setCell(null); follow(e.k); }
  };
  const dropSet = (e: LiveExo, s: LiveSet) => {
    const i = e.sets.indexOf(s);
    patch(removeSet(e.k, s.id));
    notify('Série supprimée', { Icon: Trash2, undo: () => patch(x => ({ ...x, exos: x.exos.map(y => (y.k === e.k ? { ...y, sets: [...y.sets.slice(0, i), s, ...y.sets.slice(i)] } : y)) })) });
  };
  const dropExo = (ex: string) => {
    const i = l.exos.findIndex(e => e.k === ex), gone = l.exos[i];
    patch(removeExo(ex));
    notify('Exercice retiré', { Icon: Trash2, undo: () => patch(x => (x.exos.some(e => e.k === ex) ? x : { ...x, exos: [...x.exos.slice(0, i), gone, ...x.exos.slice(i)] })) });
  };
  const at = menu ? l.exos.findIndex(e => e.k === menu) : -1;
  const changed = JSON.stringify(l) !== JSON.stringify(start);
  // « Tout cocher » n'a de sens que s'il y a des valeurs à reprendre
  const fillable = !direct && l.exos.some(e => e.sets.some((s, i) => { const v = shownOf(e, i); return !s.done && !!(e.mode === 'reps' ? v.reps : v.s); }));
  const future = !direct && isFuture(l.start);
  const close = () => {
    if (direct) { useLive.getState().show(null); return; }
    if (changed && stats.all) setAsk('quit'); else useLive.getState().drop('draft');
  };
  const setPhotos = (f: (refs: string[]) => string[]) => patch(x => ({ ...x, media: f((x.media ?? []).map(m => m.url)).map(url => ({ type: 'image', url })) }));
  const save = () => { if (direct || !stats.done) setAsk('finish'); else finishSession(l); };

  return (
    <div className="mx-auto flex h-full w-full max-w-[44rem] flex-col">
      <div className="flex-shrink-0 px-4 pt-safe">
        <div className="flex items-center gap-3">
          <Round label={direct ? 'Réduire' : 'Fermer'} Icon={direct ? ChevronDown : X} onClick={close} />
          <h1 className="min-w-0 flex-1 truncate text-[20px] font-bold" style={P}>{liveTitle(l)}</h1>
          <button type="button" disabled={future} onClick={save} className="min-h-[44px] flex-shrink-0 rounded-full px-5 text-[16px] font-bold disabled:opacity-40" style={{ backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' }}>{direct ? 'Terminer' : 'Enregistrer'}</button>
        </div>
        {direct ? <Totals l={l} /> : <When l={l} patch={patch} future={future} />}
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto scroll-touch px-3 pb-10 pt-3" onPointerDown={e => { if (cell && e.target === e.currentTarget) setCell(null); }}>
        {fillable && (
          <button type="button" onClick={() => { vibrateMedium(); patch(checkAll(shownOf)); }} className="mb-2.5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold" style={{ ...SOFT, ...P }}>
            <Check size={17} /> Tout cocher
          </button>
        )}
        <div className="space-y-2.5">
          {l.exos.map((e, i) => (
            <Card place={places[i]} upNext={upNext} key={e.k} e={e} direct={direct} prev={prevOf(e)} timer={l.timer ?? null} cell={cell?.ex === e.k ? cell : null} rpeSet={rpe?.set ?? null} swiped={swiped} setSwiped={setSwiped}
              onCell={(s, f) => openCell(e.k, s, f)} onRpe={s => { vibrateLight(); setCell(null); setRpe({ ex: e.k, set: s }); }} onTick={(s, i) => tick(e, s, i)} onDrop={s => dropSet(e, s)}
              onAdd={() => { vibrateLight(); patch(addSet(e.k)); }} onRest={() => setRestOf(e.k)} onMenu={() => { setCell(null); setMenu(e.k); }} />
          ))}
        </div>
        <div className={l.exos.length ? 'mt-3' : 'mt-6'}>
          {l.exos.length
            ? <button type="button" onClick={() => setPicking('add')} className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-semibold" style={{ ...CARD, color: 'var(--accent-ink)' }}><Plus size={19} /> Ajouter un exercice</button>
            : <Big onClick={() => setPicking('add')}><Plus size={20} /> Ajouter un exercice</Big>}
          {direct && <div className="mt-2"><TextButton danger onClick={() => { if (stats.done) setAsk('quit'); else giveUp(l); }}>Abandonner</TextButton></div>}
        </div>
      </div>

      {cell && exoOfCell ? <Keypad field={cell.field} negative={(cell.text ?? writeField(cell.field, shownValue)).startsWith('-')} hint={dumbbellHint(exoOfCell.name)} onKey={key} onNext={next} onClose={() => { seenHint(exoOfCell.name); setCell(null); }} />
        : l.rest && <RestBar rest={l.rest} onShift={d => { vibrateLight(); patch(shiftRest(d)); }} onSkip={() => { vibrateLight(); patch(stopRest); }} />}

      <RpeSheet open={!!rpe} value={l.exos.find(e => e.k === rpe?.ex)?.sets.find(s => s.id === rpe?.set)?.rpe} onClose={() => setRpe(null)}
        onChange={v => { patch(setValues(rpe!.ex, rpe!.set, { rpe: v })); setRpe(null); }} />
      <RestSheet exo={l.exos.find(e => e.k === restOf) ?? null} onClose={() => setRestOf(null)} onChange={v => patch(setRest(restOf!, v))} />
      <ExoPicker open={!!picking} single={typeof picking === 'object'} already={l.exos.map(e => e.ex)} onClose={() => setPicking(null)}
        onPick={ids => patch(typeof picking === 'object' && picking ? replaceExo(picking.replace, refOf(ids[0])) : addExos(ids.map(refOf)))} />
      <ActionBar title={at < 0 ? null : l.exos[at].name} onClose={() => setMenu(null)} actions={[
        { label: 'Monter', Icon: ArrowUp, run: () => patch(moveExo(menu!, -1)), off: at <= 0 },
        { label: 'Descendre', Icon: ArrowDown, run: () => patch(moveExo(menu!, 1)), off: at >= l.exos.length - 1 },
        ...(l.exos.length > 1 ? [{ label: 'Superset', Icon: Link2, run: () => setLinking(menu) }] : []),
        { label: 'Remplacer', Icon: Repeat2, run: () => setPicking({ replace: menu! }) },
        { label: 'Retirer', Icon: Trash2, run: () => dropExo(menu!), red: true },
      ]} />
      <SupersetSheet list={l.exos.map(e => ({ id: e.k, ex: e.ex, name: e.name, ss: e.ss }))} at={linking ? l.exos.findIndex(e => e.k === linking) : -1} z={55} onClose={() => setLinking(null)}
        onSave={others => { const k = linking!; patch(linkExos(k, others.map(o => l.exos[o].k))); setUpNext(null); }} />
      <FinishSheet onPhotos={setPhotos} l={l} open={ask === 'finish'} onClose={() => setAsk(null)} onSave={() => { if (finishSession(l)) setAsk(null); }} onQuit={() => { setAsk(null); giveUp(l); }} />
      <QuitSheet l={l} open={ask === 'quit'} onClose={() => setAsk(null)} onQuit={() => { setAsk(null); if (direct) giveUp(l); else useLive.getState().drop('draft'); }} />
    </div>
  );
}

const HINT_KEY = 'planneros:gym-hint';
const ONE_SIDE = /halt[eè]re|unilat|un bras|une jambe|une main/i;
/** Dit une fois : on note le poids d'un seul haltère, les répétitions d'un seul côté */
const dumbbellHint = (name: string) => (ONE_SIDE.test(name) && !localStorage.getItem(HINT_KEY) ? 'Le poids d’un seul haltère, d’un seul côté' : null);
const seenHint = (name: string) => { if (ONE_SIDE.test(name)) localStorage.setItem(HINT_KEY, '1'); };

function Totals({ l }: { l: Live }) {
  const now = useNow(true), st = liveStats(l);
  const cells = [['Durée', durationText((now - Date.parse(l.start)) / 1000), true], ['Volume', st.volume, false], ['Séries', st.all ? `${st.done} / ${st.all}` : '0', false]] as const;
  return (
    <>
      <div className="mt-2.5 grid grid-cols-[repeat(3,minmax(0,1fr))] px-1">
        {cells.map(([label, value, on]) => <div key={label}><p className="text-[12px]" style={S}>{label}</p><p className="truncate text-[17px] font-bold tabular-nums" style={{ color: on ? 'var(--accent-ink)' : 'var(--text-primary)' }}>{value}</p></div>)}
      </div>
      <div className="mt-2.5 h-1 overflow-hidden rounded-full" style={SOFT} role="progressbar" aria-label="Séries faites" aria-valuemin={0} aria-valuemax={st.all} aria-valuenow={st.done}>
        <div className="h-full rounded-full transition-[width]" style={{ width: `${st.all ? (st.done / st.all) * 100 : 0}%`, backgroundColor: 'var(--accent-color)' }} />
      </div>
    </>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function When({ l, patch, future }: { l: Live; patch: (f: (l: Live) => Live) => void; future: boolean }) {
  const a = new Date(l.start), b = new Date(l.end ?? l.start), day = toLocalDateStr(a);
  const set = (d: string, from: string, to: string) => { if (d && from && to) patch(x => ({ ...x, ...spanOf(d, from, to) })); };
  const input = 'h-11 w-full min-w-0 rounded-xl px-2.5 text-[16px] font-semibold outline-none appearance-none';
  return (
    <>
      <div className="mt-3 grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2">
        {([['Jour', 'date', day, v => set(v, hm(a), hm(b))], ['Début', 'time', hm(a), v => set(day, v, hm(b))], ['Fin', 'time', hm(b), v => set(day, hm(a), v)]] as [string, string, string, (v: string) => void][]).map(([label, type, value, on]) => (
          <label key={label} className="block min-w-0"><span className="mb-1 block px-1 text-[13px]" style={S}>{label}</span>
            <input type={type} value={value} max={type === 'date' ? toLocalDateStr() : undefined} onChange={e => on(e.target.value)} className={input} style={{ ...SOFT, ...P }} /></label>
        ))}
      </div>
      {future && <p className="mt-2 px-1 text-[13px]" role="status" style={{ color: 'var(--danger-ink)' }}>Cette heure est dans le futur.</p>}
    </>
  );
}

function Card({ e, place, upNext, direct, prev, timer, cell, rpeSet, swiped, setSwiped, onCell, onRpe, onTick, onDrop, onAdd, onRest, onMenu }: {
  e: LiveExo; /** Place dans son superset */ place: SupersetPlace | null; /** Série à faire maintenant (superset) */ upNext: string | null; direct: boolean; prev: SetLog[]; timer: Live['timer'] | null; cell: Cell | null; rpeSet: string | null; swiped: string | null; setSwiped: (id: string | null) => void;
  onCell: (set: string, f: Field) => void; onRpe: (set: string) => void; onTick: (s: LiveSet, i: number) => void; onDrop: (s: LiveSet) => void; onAdd: () => void; onRest: () => void; onMenu: () => void;
}) {
  const exo = useExoOf()(e.ex, e.name);
  const fields = order(e.mode);
  const grid = { display: 'grid', gridTemplateColumns: fields.length > 1 ? COLS.two : COLS.one, columnGap: 6, alignItems: 'center' } as const;
  const names: Record<Field, string> = { kg: 'kg', reps: 'Réps', s: 'Temps' };
  return (
    <section className="relative overflow-hidden rounded-3xl pb-3" style={CARD} aria-label={e.name}>
      {place && <SupersetBar n={place.n} />}
      <div className="flex items-center gap-3 px-3 pt-3.5">
        <ExoImage exo={exo} name={e.name} />
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-[16px] font-bold leading-tight" style={P}>{e.name}</h2>
          {place && <SupersetTag n={place.n} />}
          {/* Dans un superset, on ne se repose qu'à la fin du tour : le repos est écrit sous le dernier exercice */}
          {direct && place && !place.last ? null : direct && <button type="button" onClick={onRest} className="tap44 flex items-center gap-1.5 text-[15px] font-semibold" style={{ color: 'var(--accent-ink)' }} aria-label={`Repos : ${e.rest ? restText(e.rest) : 'aucun'}`}><Timer size={14} /> {e.rest ? restText(e.rest) : 'Sans repos'}</button>}
        </div>
        <button type="button" aria-label={`Actions : ${e.name}`} onClick={onMenu} className="flex h-11 w-11 items-center justify-center"><Ellipsis size={20} style={S} /></button>
      </div>
      {e.sets.length > 0 && <div className="mt-2 px-3 pb-1 text-[12px] font-semibold" style={{ ...grid, ...S }} aria-hidden>
        <span>Série</span><span>Avant</span>{fields.map(f => <span key={f} className="text-center">{names[f]}</span>)}<span className="text-center">RPE</span><span />
      </div>}
      {e.sets.map((s, i) => {
        const shown = suggestion(e.sets, i, prev, e.mode), running = timer?.set === s.id;
        return (
          <div key={s.id} data-set={s.id} className="scroll-my-6">
            <SwipeToDeleteRow square id={s.id} openId={swiped} setOpenId={setSwiped} onDelete={() => onDrop(s)} onTap={() => undefined}>
              <div className="px-3 py-1" style={{ ...grid, ...(s.done ? DONE : CARD) }}>
                <span className="text-center text-[16px] font-bold tabular-nums" style={P}>{i + 1}</span>
                <span className="truncate text-[14px] tabular-nums" style={S}>{prev[i] ? shortText(prev[i]) : '–'}</span>
                {fields.map(f => {
                  const active = cell?.set === s.id && cell.field === f, own = s[f];
                  const text = running && f === 's' ? null : active && cell.text !== null ? shownText(f, cell.text) : valueText(f, own ?? shown[f], clock);
                  return (
                    <button key={f} type="button" disabled={running && f === 's'} onClick={() => onCell(s.id, f)} aria-label={`Série ${i + 1}, ${names[f]} : ${text || 'vide'}`}
                      className="tap44 h-[38px] min-w-0 truncate rounded-xl px-1 text-center text-[16px] font-bold tabular-nums"
                      style={{ ...(s.done && !active ? { backgroundColor: 'transparent' } : SOFT), color: own !== undefined || active || running ? 'var(--text-primary)' : 'var(--text-secondary)', boxShadow: active || (running && f === 's') ? 'inset 0 0 0 2px var(--accent-color)' : undefined }}>
                      {running && f === 's' ? <Running from={timer!.at} /> : text || (active ? '' : '–')}
                    </button>
                  );
                })}
                <button type="button" onClick={() => onRpe(s.id)} aria-label={`Série ${i + 1}, effort ressenti : ${s.rpe ?? 'non noté'}`} className="tap44 h-[38px] rounded-xl text-[15px] font-bold tabular-nums"
                  style={{ ...(s.done && s.rpe ? { backgroundColor: 'transparent' } : SOFT), color: s.rpe ? 'var(--text-primary)' : 'var(--text-secondary)', boxShadow: rpeSet === s.id ? 'inset 0 0 0 2px var(--accent-color)' : undefined }}>{s.rpe ? num(s.rpe) : '–'}</button>
                <button type="button" onClick={() => onTick(s, i)} aria-pressed={!!s.done} aria-label={running ? `Arrêter le chrono, série ${i + 1}` : direct && e.mode !== 'reps' && !s.done ? `Lancer le chrono, série ${i + 1}` : `Série ${i + 1} faite`}
                  className="tap44 flex h-[38px] items-center justify-center rounded-xl" style={running ? { backgroundColor: 'var(--danger-bg)', color: '#FFFFFF' } : upNext === s.id && !s.done ? { ...SOFT, ...P, boxShadow: 'inset 0 0 0 2px var(--accent-color)' } : s.done ? { backgroundColor: GREEN, color: '#111111' } : { ...SOFT, ...S }}>
                  {running ? <Square size={15} fill="currentColor" /> : direct && e.mode !== 'reps' && !s.done ? <Play size={17} style={P} /> : <Check size={20} strokeWidth={s.done ? 2.8 : 2.2} />}
                </button>
              </div>
            </SwipeToDeleteRow>
          </div>
        );
      })}
      <div className="px-3 pt-2"><button type="button" onClick={onAdd} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold" style={{ ...SOFT, ...P }}><Plus size={17} /> Ajouter une série</button></div>
    </section>
  );
}
function Running({ from }: { from: number }) { return <>{clock((useNow(true, 250) - from) / 1000)}</>; }

function RestBar({ rest, onShift, onSkip }: { rest: NonNullable<Live['rest']>; onShift: (sec: number) => void; onSkip: () => void }) {
  const left = Math.max(0, rest.until - useNow(true, 250)) / 1000;
  const btn = 'min-h-[48px] rounded-full px-4 text-[16px] font-bold';
  return (
    <div className="flex-shrink-0 overflow-hidden rounded-t-3xl pb-safe" style={{ ...CARD, boxShadow: '0 -8px 24px rgba(0,0,0,.22)' }} role="timer" aria-label="Repos">
      <div className="h-1"><div className="h-full" style={{ width: `${Math.min(100, (left / rest.total) * 100)}%`, backgroundColor: 'var(--accent-color)' }} /></div>
      <div className="flex items-center gap-2 px-4 py-3">
        <span className="flex-1 text-[38px] font-bold leading-none tabular-nums" style={P}>{clock(Math.ceil(left))}</span>
        <button type="button" aria-label="Moins 15 secondes" onClick={() => onShift(-15)} className={btn} style={{ ...LIFT, ...P }}>− 15</button>
        <button type="button" aria-label="Plus 15 secondes" onClick={() => onShift(15)} className={btn} style={{ ...LIFT, ...P }}>+ 15</button>
        <button type="button" onClick={onSkip} className={btn} style={{ backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' }}>Passer</button>
      </div>
    </div>
  );
}

/** Séance réduite : au-dessus de la bulle, dans tout l'onglet Sport */
export function LiveBar({ raised }: { raised: boolean }) {
  const l = useLive(s => s.live), open = useLive(s => s.open);
  const now = useNow(!!l && !open);
  if (!l || open) return null;
  const left = l.rest ? Math.ceil((l.rest.until - now) / 1000) : 0;
  return (
    <div data-live-bar className={`pointer-events-none fixed inset-x-0 z-40 flex justify-center px-3 rail:left-[88px] ${raised ? 'mb-[64px] rail:mb-0' : ''}`} style={{ bottom: 'calc(var(--bar-bottom) + 64px)' }}>
      <div className="glass glass-solid pointer-events-auto flex min-h-[60px] w-full max-w-[28rem] items-center gap-3 rounded-3xl py-2 pl-4 pr-2">
        <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: GREEN }} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold" style={P}>{liveTitle(l)}</p>
          <p className="truncate text-[13px] tabular-nums" style={S}>{isForgotten(l, now) ? 'Encore ouverte' : durationText((now - Date.parse(l.start)) / 1000)}{left > 0 ? ` · repos ${clock(left)}` : ''}</p>
        </div>
        <button type="button" onClick={() => useLive.getState().show('live')} className="min-h-[44px] flex-shrink-0 rounded-full px-4 text-[15px] font-bold" style={{ backgroundColor: 'var(--accent-color)', color: 'var(--on-accent)' }}>Reprendre</button>
      </div>
    </div>
  );
}
