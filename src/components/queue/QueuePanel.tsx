// Cockpit de la file (inspiré du Cockpit EDN de Baptiste) :
// - en haut : « Liste du moment » (filtre) et l'avancement ;
// - au centre : la piste (bulles qui avancent) ;
// - en bas, deux volets : à gauche la gestion (réordonner, déplacer, supprimer, ajouter), à droite le minuteur
//   (chrono ou pomodoro) avec Terminé. Sur iPhone, le minuteur passe au-dessus de la gestion.
// Sert en plein écran (iPhone, iPad en portrait) et en volet de droite dans la boîte (iPad en paysage).
import { onColor } from '@/lib/contrast';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'framer-motion';
import { Check, ChevronsUp, CornerDownRight, GripVertical, ListEnd, MoreHorizontal, Pause, Play, Plus, RotateCcw, SkipForward, Square, Trash2 } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { useQueueStore, type Pomodoro, type QueueRun } from '@/store/useQueueStore';
import { useHaptics } from '@/hooks/useHaptics';
import { playCompletionSound } from '@/lib/audio';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { generateId, isSubtaskDone, minutesToTime, timeToMinutes, toLocalDateStr } from '@/lib/dateUtils';
import { fmtMs, listsOf, progressOf, queueOf, rankFor, reorderUpdates, type QueueItem } from '@/lib/queue';
import type { SubTask, TaskItem } from '@/types';
import { QueueTrack, type TrackHandle, type TrackNode } from './QueueTrack';

type Where = 'now' | 'next' | 'end';
const WHERE: [Where, string][] = [['now', 'Maintenant'], ['next', 'Juste après'], ['end', 'À la fin']];
const POMOS: Pomodoro[] = [{ work: 25, rest: 5 }, { work: 50, rest: 10 }, { work: 90, rest: 15 }];
const nowMs = () => Date.now();

function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function QueuePanel({ onlyTaskId }: { onlyTaskId?: string | null }) {
  const { tasks, settings, updateTask, toggleTaskComplete, openCreateModal } = useAppStore(useShallow(s => ({
    tasks: s.tasks, settings: s.settings, updateTask: s.updateTask, toggleTaskComplete: s.toggleTaskComplete, openCreateModal: s.openCreateModal,
  })));
  const q = useQueueStore(useShallow(s => ({
    filter: s.filter, setFilter: s.setFilter, run: s.run, setRun: s.setRun, mode: s.mode, setMode: s.setMode,
    pomo: s.pomo, setPomo: s.setPomo, pomoState: s.pomoState, setPomoState: s.setPomoState,
    onlyDate: s.onlyDate, bloc: s.bloc, setBloc: s.setBloc,
  })));
  const { run, setRun, pomo, pomoState, setPomoState, bloc, setBloc } = q;
  const { vibrateLight, vibrateMedium, vibrateSuccess } = useHaptics();
  const accent = settings.accentColor;
  const today = toLocalDateStr();

  // Lancée depuis l'agenda : la date de l'occurrence (tâche récurrente : coches propres à ce jour)
  const occ = q.onlyDate ?? today;
  const baseOnly = onlyTaskId ? tasks.find(x => x.id === onlyTaskId) ?? null : null;
  const dateOf = (t: TaskItem) => (t.recurrence !== 'none' ? occ : t.date ?? today);
  // Listes de la file (ou la seule tâche lancée depuis l'agenda)
  const lists = useMemo(() => {
    if (baseOnly) {
      if (baseOnly.recurrence === 'none') return [baseOnly];
      return [{ ...baseOnly, completed: (baseOnly.completedDates ?? []).includes(occ),
        subtasks: baseOnly.subtasks.map(x => ({ ...x, completed: isSubtaskDone(baseOnly, x.id, occ) })) }];
    }
    return listsOf(tasks, today);
  }, [tasks, today, baseOnly, occ]);
  // Minuteur du créneau (temps restant / durée complète) : seulement pour une tâche de l'agenda avec une heure
  const blocTask = baseOnly && baseOnly.startTime && !baseOnly.isAllDay && baseOnly.durationMinutes > 0 ? baseOnly : null;
  const mode = q.mode === 'bloc' && !blocTask ? 'chrono' : q.mode;
  const full = useMemo(() => queueOf(lists), [lists]);
  const active = q.filter && lists.some(l => l.id === q.filter) ? q.filter : null;
  const shown = useMemo(() => (active ? lists.filter(l => l.id === active) : lists), [lists, active]);
  const items = useMemo(() => (active ? full.filter(x => x.task.id === active) : full), [full, active]);
  const current = items[0] ?? null;
  // Une forme par liste (comme une forme par type dans le Cockpit)
  const shapeOf = (id: string) => Math.max(0, lists.findIndex(l => l.id === id));

  // Piste : les faites (dans l'ordre où elles ont été faites), puis la file
  const nodes: TrackNode[] = useMemo(() => {
    const done = shown.flatMap(t => t.subtasks.filter(s => s.completed).map(sub => ({ task: t, sub, done: true })))
      .sort((a, b) => (a.sub.doneAt ?? 0) - (b.sub.doneAt ?? 0)).slice(-10);
    return [...done, ...items.map(x => ({ task: x.task, sub: x.sub, done: false }))];
  }, [shown, items]);
  const doneCount = nodes.filter(n => n.done).length;
  const trackRef = useRef<TrackHandle>(null);

  // Suivantes : ordre local pendant le glisser, enregistré au lâcher
  const itemsKey = items.map(x => x.sub.id).join();
  const [restState, setRestState] = useState({ key: itemsKey, list: items.slice(1) });
  if (restState.key !== itemsKey) setRestState({ key: itemsKey, list: items.slice(1) });
  const rest = restState.list;
  const setRest = (list: QueueItem[]) => setRestState({ key: itemsKey, list });

  // Horloge (heure réelle)
  const ticking = !!run || !!pomoState?.endsAt;
  const [now, setNow] = useState(nowMs);
  useEffect(() => { if (!ticking) return; const id = window.setInterval(() => setNow(Date.now()), 500); return () => window.clearInterval(id); }, [ticking]);

  const writeSubs = (taskId: string, subs: SubTask[]) => {
    const base = useAppStore.getState().tasks.find(x => x.id === taskId);
    // Récurrente : les coches vont dans l'occurrence, le reste (titres, temps, ordre) dans la tâche
    if (base && base.recurrence !== 'none') {
      const was = new Map(base.subtasks.map(x => [x.id, x.completed]));
      return updateTask(taskId, {
        subtasks: subs.map(x => ({ ...x, completed: was.get(x.id) ?? false })),
        subtaskDates: { ...(base.subtaskDates ?? {}), [occ]: subs.filter(x => x.completed).map(x => x.id) },
      });
    }
    return updateTask(taskId, { subtasks: subs });
  };
  const addTime = async (r: QueueRun) => {
    const t = useAppStore.getState().tasks.find(x => x.id === r.taskId);
    if (!t) return;
    const ms = Math.max(0, Date.now() - r.startedAt);
    // Directement sur la tâche : seules les durées changent (récurrente : les coches du jour restent intactes)
    await updateTask(t.id, { subtasks: t.subtasks.map(s => (s.id === r.subId ? { ...s, timeMs: (s.timeMs ?? 0) + ms } : s)) });
  };
  // La tâche en cours a changé (réordonnée, filtre) : le temps passé reste à l'ancienne, le chrono suit la nouvelle
  useEffect(() => {
    if (!run || !current || run.subId === current.sub.id) return;
    void addTime(run);
    setRun({ subId: current.sub.id, taskId: current.task.id, startedAt: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.sub.id]);

  // Pomodoro : fin d'une phase → son, vibration, et on passe à l'autre (le repos ne compte pas)
  useEffect(() => {
    if (mode !== 'pomodoro' || !pomoState?.endsAt || now < pomoState.endsAt) return;
    vibrateMedium();
    if (settings.soundEnabled) playCompletionSound(settings.soundPreset);
    if (pomoState.phase === 'work') {
      if (run) void addTime(run);
      setRun(null);
      setPomoState({ phase: 'rest', endsAt: Date.now() + pomo.rest * 60000, leftMs: pomo.rest * 60000 });
    } else {
      if (current) setRun({ subId: current.sub.id, taskId: current.task.id, startedAt: Date.now() });
      setPomoState({ phase: 'work', endsAt: Date.now() + pomo.work * 60000, leftMs: pomo.work * 60000 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  const stepRunning = !!run && run.subId === current?.sub.id;
  const running = mode === 'pomodoro' ? !!pomoState?.endsAt : stepRunning;
  // Bloc : début / fin du créneau ce jour-là
  const blocStart = blocTask ? (() => { const [y, m, d] = occ.split('-').map(Number); return new Date(y, m - 1, d).getTime() + timeToMinutes(blocTask.startTime!) * 60000; })() : 0;
  const blocEnd = blocTask ? blocStart + blocTask.durationMinutes * 60000 : 0;
  const remainingOk = !!blocTask && occ === today && now >= blocStart && now < blocEnd - 60000;
  const blocOn = !!blocTask && !!bloc && bloc.taskId === blocTask.id;
  const blocLeft = blocOn ? bloc!.endsAt - now : 0;
  const chooseBloc = (kind: 'remaining' | 'full') => {
    if (!blocTask || !current) return;
    vibrateMedium();
    const t = Date.now();
    setBloc({ kind, taskId: blocTask.id, endsAt: kind === 'remaining' ? blocEnd : t + blocTask.durationMinutes * 60000 });
    if (blocTask.focusMode !== kind) void updateTask(blocTask.id, { focusMode: kind });
    if (!stepRunning) setRun({ subId: current.sub.id, taskId: current.task.id, startedAt: t });
    setNow(t);
  };
  // Fin du créneau : une alerte, puis le temps passe en « + »
  const blocAlerted = useRef(false);
  useEffect(() => {
    if (!blocOn) { blocAlerted.current = false; return; }
    if (blocLeft <= 0 && !blocAlerted.current) {
      blocAlerted.current = true;
      vibrateSuccess();
      if (settings.soundEnabled) playCompletionSound(settings.soundPreset);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocOn, blocLeft <= 0]);
  // Relancer : le temps de l'étape repart de zéro (et le minuteur / la phase pomodoro aussi), le chrono tourne
  const restart = async () => {
    if (!current) return;
    vibrateMedium();
    const t = Date.now();
    const base = useAppStore.getState().tasks.find(x => x.id === current.task.id);
    if (base) await updateTask(base.id, { subtasks: base.subtasks.map(x => (x.id === current.sub.id ? { ...x, timeMs: 0 } : x)) });
    if (mode === 'pomodoro') setPomoState({ phase: 'work', endsAt: t + pomo.work * 60000, leftMs: pomo.work * 60000 });
    if (mode === 'bloc' && blocTask && blocOn) setBloc({ ...bloc!, endsAt: bloc!.kind === 'remaining' ? blocEnd : t + blocTask.durationMinutes * 60000 });
    setRun({ subId: current.sub.id, taskId: current.task.id, startedAt: t });
    setNow(t);
  };
  const resetBloc = async () => { vibrateLight(); if (run) { await addTime(run); setRun(null); } setBloc(null); };
  const stepMs = (current?.sub.timeMs ?? 0) + (run && run.subId === current?.sub.id ? Math.max(0, now - run.startedAt) : 0);
  const phaseLeft = pomoState ? (pomoState.endsAt ? Math.max(0, pomoState.endsAt - now) : pomoState.leftMs) : pomo.work * 60000;
  const phaseTotal = (pomoState?.phase === 'rest' ? pomo.rest : pomo.work) * 60000;

  const startStop = async () => {
    if (!current) return;
    vibrateLight();
    setNow(Date.now());
    if (mode === 'bloc' && !blocOn) { chooseBloc(blocTask?.focusMode === 'full' || !remainingOk ? 'full' : 'remaining'); return; }
    if (mode !== 'pomodoro') {
      if (running && run) { await addTime(run); setRun(null); }
      else setRun({ subId: current.sub.id, taskId: current.task.id, startedAt: Date.now() });
      return;
    }
    // Pomodoro : pause / reprise de la phase en cours
    if (running && pomoState) {
      if (run) { await addTime(run); setRun(null); }
      setPomoState({ ...pomoState, endsAt: null, leftMs: Math.max(0, (pomoState.endsAt ?? 0) - Date.now()) });
    } else {
      const st = pomoState ?? { phase: 'work' as const, endsAt: null, leftMs: pomo.work * 60000 };
      setPomoState({ ...st, endsAt: Date.now() + st.leftMs });
      if (st.phase === 'work') setRun({ subId: current.sub.id, taskId: current.task.id, startedAt: Date.now() });
    }
  };
  const resetPomo = async () => { vibrateLight(); if (run) { await addTime(run); setRun(null); } setPomoState(null); };
  const switchMode = async (m: typeof mode) => {
    if (m === mode) return;
    vibrateLight();
    if (run) { await addTime(run); setRun(null); }
    q.setMode(m);
  };
  const modes = (blocTask ? ['bloc', 'chrono', 'pomodoro'] : ['chrono', 'pomodoro']) as typeof mode[];
  const MODE_LABEL = { bloc: 'Minuteur', chrono: 'Chrono', pomodoro: 'Pomodoro' } as const;

  // Annuler le dernier « Terminé » ou la dernière suppression
  const [undo, setUndo] = useState<{ task: TaskItem; label: string } | null>(null);
  useEffect(() => { if (!undo) return; const id = window.setTimeout(() => setUndo(null), 6000); return () => window.clearTimeout(id); }, [undo]);

  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const done = async () => {
    // Garde immédiate (deux appuis rapides ne valident qu'une étape)
    if (!current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
    const { task, sub } = current;
    const before = task;
    vibrateSuccess();
    if (settings.soundEnabled) playCompletionSound(settings.soundPreset);
    // L'animation ne bloque jamais la validation (au plus 0,6 s d'attente)
    await Promise.race([trackRef.current?.celebrate() ?? Promise.resolve(), new Promise(r => window.setTimeout(r, 600))]).catch(() => {});
    const extra = run && run.subId === sub.id ? Math.max(0, Date.now() - run.startedAt) : 0;
    const subs = task.subtasks.map(s => (s.id === sub.id ? { ...s, completed: true, doneAt: Date.now(), timeMs: (s.timeMs ?? 0) + extra } : s));
    await writeSubs(task.id, subs);
    const next = items[1];
    setRun(run && next ? { subId: next.sub.id, taskId: next.task.id, startedAt: Date.now() } : null);
    // Liste bouclée : la tâche est faite
    const allDone = subs.every(s => s.completed);
    if (allDone) await toggleTaskComplete(task.id, dateOf(task));
    setUndo({ task: before, label: allDone ? `« ${task.title} » terminée 🎉` : `${sub.title} : faite` });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const undoLast = async () => {
    if (!undo) return;
    const t = undo.task;
    const cur = lists.find(x => x.id === t.id) ?? tasks.find(x => x.id === t.id);
    const curDone = cur ? (cur.recurrence !== 'none' ? (cur.completedDates ?? []).includes(occ) : cur.completed) : false;
    if (curDone && !t.completed) await toggleTaskComplete(t.id, dateOf(t));
    await writeSubs(t.id, t.subtasks);
    setUndo(null);
  };

  const save = async (updates: Map<string, SubTask[]>) => { for (const [id, subs] of updates) await writeSubs(id, subs); };
  const [menu, setMenu] = useState<string | null>(null);
  const move = (subId: string, where: Where) => {
    vibrateMedium(); setMenu(null);
    // Nouvel ordre de la vue affichée, puis rangs redistribués sans bousculer les autres listes
    const order = items.filter(x => x.sub.id !== subId);
    const me = items.find(x => x.sub.id === subId);
    if (!me) return;
    order.splice(where === 'now' ? 0 : where === 'next' ? Math.min(1, order.length) : order.length, 0, me);
    void save(reorderUpdates(full, order));
  };
  const remove = (x: QueueItem) => {
    vibrateMedium(); setMenu(null);
    void writeSubs(x.task.id, x.task.subtasks.filter(s => s.id !== x.sub.id));
    setUndo({ task: x.task, label: `« ${x.sub.title} » supprimée` });
  };
  // Étapes faites : barrées sous la file ; on peut les décocher
  const doneSteps = useMemo(() => shown.flatMap(t => t.subtasks.filter(x => x.completed).map(sub => ({ task: t, sub })))
    .sort((a, b) => (b.sub.doneAt ?? 0) - (a.sub.doneAt ?? 0)), [shown]);
  const [showDone, setShowDone] = useState(false);
  const uncheck = (task: TaskItem, subId: string) => {
    vibrateLight();
    void writeSubs(task.id, task.subtasks.map(x => (x.id === subId ? { ...x, completed: false, doneAt: undefined } : x)));
  };
  const commitOrder = () => {
    if (!current) return;
    const subset = [current, ...rest];
    if (subset.map(x => x.sub.id).join() === items.map(x => x.sub.id).join()) return;
    void save(reorderUpdates(full, subset));
  };

  // Ajouter une micro-tâche
  const [draft, setDraft] = useState('');
  const [where, setWhere] = useState<Where>('end');
  const target = lists.find(l => l.id === (active ?? current?.task.id)) ?? lists[0];
  const add = async () => {
    const title = draft.trim();
    if (!title || !target) return;
    vibrateLight();
    const base = active ? full.filter(x => x.task.id === active) : full;
    const sub: SubTask = { id: generateId(), title, completed: false, rank: rankFor(base.length ? base : full, where) };
    await writeSubs(target.id, [...target.subtasks, sub]);
    setDraft('');
  };

  const listDone = shown.reduce((a, l) => a + progressOf(l).done, 0);
  const listTotal = shown.reduce((a, l) => a + progressOf(l).total, 0);

  if (!lists.length) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
        <ListEnd size={44} style={{ color: 'var(--accent-ink)' }} />
        <p className="text-[18px] font-bold" style={{ color: 'var(--text-primary)' }}>La file est vide</p>
        <p className="text-[14px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Crée une tâche avec des étapes, sans date : chaque étape rejoint la file. Tu n'as plus qu'à les enchaîner, une à la fois.
        </p>
        <button type="button" onClick={() => openCreateModal({ date: null, startTime: null })} className="mt-1 rounded-full px-4 py-2 text-[15px] font-semibold text-[color:var(--on-accent)]" style={{ backgroundColor: accent }}>
          Nouvelle liste
        </button>
      </div>
    );
  }

  const card = 'rounded-3xl p-4';
  const doneList = doneSteps.length > 0 && (
              <div className="mt-3">
                <button type="button" onClick={() => setShowDone(v => !v)} className="-my-2 flex min-h-11 items-center px-1 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>
                  {showDone ? '▾' : '▸'} Faites · {doneSteps.length}
                </button>
                {showDone && (
                  <div className="mt-1.5 space-y-1">
                    {doneSteps.map(({ task, sub }) => (
                      <button key={sub.id} type="button" onClick={() => uncheck(task, sub.id)} aria-label={`Décocher ${sub.title}`}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: task.color }}>
                          <Check size={12} color={onColor(task.color)} strokeWidth={3} />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[14px] line-through" style={{ color: 'var(--text-secondary)' }}>{sub.title}</span>
                        {(sub.timeMs ?? 0) > 0 && <span className="flex-shrink-0 text-[12px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>{fmtMs(sub.timeMs ?? 0)}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
  const round = 'flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-full';
  const pill = (on: boolean, c = accent) => ({ backgroundColor: on ? c : 'var(--bg-secondary)', color: on ? onColor(c) : 'var(--text-primary)' });
  const prog = current ? progressOf(current.task) : null;

  return (
    <div className="@container space-y-3">
      {/* Liste du moment : seules ses étapes défilent ; les autres attendent à leur place */}
      {!onlyTaskId && lists.length > 1 ? (
        // Le compteur flotte en fondu au bout de la rangée : on voit les listes défiler dessous
        <div className="relative">
          <div className="no-scrollbar flex gap-2 overflow-x-auto pr-28" data-own-swipe>
            {[null, ...lists.map(l => l.id)].map(id => {
              const l = lists.find(x => x.id === id);
              const on = active === id;
              return (
                <button key={id ?? 'all'} type="button" onClick={() => { vibrateLight(); q.setFilter(id); }}
                  className="flex flex-shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[14px] font-semibold" style={pill(on, l?.color ?? accent)}>
                  {l && <DynamicIcon name={l.icon} size={14} color={on ? onColor(l.color) : l.color} />}
                  <span className="max-w-[160px] truncate">{l ? l.title : 'Toute la file'}</span>
                </button>
              );
            })}
          </div>
          <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pl-10 text-[13px] tabular-nums"
            style={{ color: 'var(--text-secondary)', background: 'linear-gradient(to right, transparent, var(--bg-app) 40%)' }}>{listDone}/{listTotal} faites</span>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{lists[0]?.title}</span>
          <span className="flex-shrink-0 text-[13px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>{listDone}/{listTotal} faites</span>
        </div>
      )}

      {/* Piste */}
      {current ? <QueueTrack ref={trackRef} nodes={nodes} current={doneCount} shapeOf={shapeOf} /> : (
        <div className={`${card} py-10 text-center`} style={{ backgroundColor: 'var(--bg-card)' }}>
          <p className="text-[18px] font-bold" style={{ color: 'var(--text-primary)' }}>Tout est fait ici 🎉</p>
          <div className="mx-auto max-w-sm text-left">{doneList}</div>
        </div>
      )}

      {/* Deux volets : gestion à gauche, minuteur à droite (iPhone : minuteur d'abord) */}
      {current && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 @[40rem]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @[40rem]:items-start">
          {/* Minuteur */}
          <div className={`${card} @[40rem]:order-2`} style={{ backgroundColor: 'var(--bg-card)' }} aria-label="Minuteur">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-[13px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                {prog ? `Étape ${prog.done + 1}/${prog.total}` : ''}
              </span>
              <div className="flex flex-shrink-0 rounded-full p-0.5" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                {modes.map(m => (
                  <button key={m} type="button" onClick={() => void switchMode(m)}
                    className="rounded-full px-3 py-1 text-[13px] font-semibold" style={{ backgroundColor: mode === m ? 'var(--bg-card)' : 'transparent', color: mode === m ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                    {MODE_LABEL[m]}
                  </button>
                ))}
              </div>
            </div>
            {mode === 'bloc' && blocTask && !blocOn ? (
              /* Choix du compte à rebours, comme l'ancien Focus */
              <div className="mt-3 space-y-2">
                {remainingOk && (
                  <button type="button" onClick={() => chooseBloc('remaining')} className="w-full rounded-2xl px-3.5 py-3 text-left"
                    style={{ backgroundColor: 'var(--bg-secondary)', border: `2px solid ${blocTask.focusMode !== 'full' ? blocTask.color : 'transparent'}` }}>
                    <span className="block text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>Temps restant · {Math.floor((blocEnd - now) / 60000)} min</span>
                    <span className="block text-[13px]" style={{ color: 'var(--text-secondary)' }}>Fini à {minutesToTime(timeToMinutes(blocTask.startTime!) + blocTask.durationMinutes)}, comme prévu</span>
                  </button>
                )}
                <button type="button" onClick={() => chooseBloc('full')} className="w-full rounded-2xl px-3.5 py-3 text-left"
                  style={{ backgroundColor: 'var(--bg-secondary)', border: `2px solid ${remainingOk && blocTask.focusMode === 'full' ? blocTask.color : 'transparent'}` }}>
                  <span className="block text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>Durée complète · {blocTask.durationMinutes} min</span>
                  <span className="block text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                    Fini vers {minutesToTime(Math.round((new Date(now).getHours() * 60 + new Date(now).getMinutes() + blocTask.durationMinutes) % 1440))}{remainingOk ? ', quitte à déborder' : ''}
                  </span>
                </button>
              </div>
            ) : (
              <>
                <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-[44px] font-bold leading-none tabular-nums" style={{ color: mode === 'bloc' && blocLeft < 0 ? 'var(--warning-ink)' : running ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                  {mode === 'bloc' ? `${blocLeft < 0 ? '+' : ''}${clock(Math.abs(blocLeft))}` : clock(mode === 'chrono' ? stepMs : phaseLeft)}
                </p>
                <button type="button" onClick={() => void restart()} aria-label="Relancer le chrono" title="Relancer le chrono"
                  className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}>
                  <RotateCcw size={18} />
                </button>
                </div>
                <p className="mt-1.5 text-[13px]" style={{ color: pomoState?.phase === 'rest' && mode === 'pomodoro' ? '#30D158' : 'var(--text-secondary)' }}>
                  {mode === 'bloc' ? `${bloc?.kind === 'remaining' ? 'Temps restant' : 'Durée complète'} · fin ${new Date(bloc!.endsAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · ${fmtMs(stepMs)} sur cette étape`
                    : mode === 'chrono' ? 'Temps passé sur cette étape'
                    : pomoState?.phase === 'rest' ? `Pause · ${pomo.rest} min, non comptée` : `Travail · ${pomo.work} min · ${fmtMs(stepMs) || '0 min'} sur cette étape`}
                </p>
                {mode === 'bloc' && blocTask && (
                  <span className="mt-2.5 block h-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                    <span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, (1 - blocLeft / (blocTask.durationMinutes * 60000)) * 100))}%`, backgroundColor: blocLeft < 0 ? '#FF9F0A' : blocTask.color, transition: 'width .5s linear' }} />
                  </span>
                )}
              </>
            )}
            {mode === 'pomodoro' && (
              <>
                <span className="mt-2.5 block h-1 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                  <span className="block h-full rounded-full" style={{ width: `${(1 - phaseLeft / phaseTotal) * 100}%`, backgroundColor: pomoState?.phase === 'rest' ? '#30D158' : accent, transition: 'width .5s linear' }} />
                </span>
                {!pomoState && (
                  <div className="mt-2.5 flex gap-1.5">
                    {POMOS.map(p => (
                      <button key={p.work} type="button" onClick={() => q.setPomo(p)} className="rounded-full px-2.5 py-1 text-[13px] font-semibold tabular-nums" style={pill(pomo.work === p.work)}>
                        {p.work}/{p.rest}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            <div className="mt-4 flex items-center gap-2.5">
              <button type="button" onClick={() => void startStop()} aria-label={running ? 'Pause' : 'Lancer le chrono'} className={round}
                style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
                {running ? <Pause size={24} /> : <Play size={24} />}
              </button>
              <button type="button" onClick={() => void done()} disabled={busy} className="flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-full text-[18px] font-bold text-[color:var(--on-accent)]" style={{ backgroundColor: accent }}>
                <Check size={22} strokeWidth={3} /> Terminé
              </button>
              {mode === 'bloc' && blocOn ? (
                <button type="button" onClick={() => void resetBloc()} aria-label="Arrêter le minuteur" className={round} style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
                  <Square size={20} />
                </button>
              ) : mode === 'pomodoro' && pomoState ? (
                <button type="button" onClick={() => void resetPomo()} aria-label="Arrêter le pomodoro" className={round} style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
                  <Square size={20} />
                </button>
              ) : (
                <button type="button" onClick={() => move(current.sub.id, 'end')} aria-label="Plus tard (à la fin de la file)" className={round}
                  style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}>
                  <SkipForward size={22} />
                </button>
              )}
            </div>
          </div>

          {/* Gestion : ensuite, réordonner, déplacer, supprimer, ajouter */}
          <div className={`${card} @[40rem]:order-1`} style={{ backgroundColor: 'var(--bg-card)' }}>
            <p className="mb-2 px-1 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>Ensuite · {rest.length}</p>
            {rest.length === 0 && <p className="px-1 pb-2 text-[14px]" style={{ color: 'var(--text-secondary)' }}>C'est la dernière étape.</p>}
            <Reorder.Group axis="y" values={rest} onReorder={setRest} className="space-y-1.5">
              {rest.map(x => (
                <Row key={x.sub.id} x={x} onDrop={commitOrder} showList={!active && lists.length > 1}
                  menuOpen={menu === x.sub.id} onMenu={() => setMenu(m => (m === x.sub.id ? null : x.sub.id))} onMove={w => move(x.sub.id, w)} onRemove={() => remove(x)} />
              ))}
            </Reorder.Group>
            {doneList}
            {target && (
              <div className="mt-2 rounded-2xl px-3 py-2.5" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                <div className="flex items-center gap-2">
                  <Plus size={18} style={{ color: 'var(--text-secondary)' }} />
                  <input value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void add(); }}
                    placeholder={`Ajouter à « ${target.title} »`} aria-label="Nouvelle micro-tâche"
                    className="min-w-0 flex-1 bg-transparent text-[16px] outline-none" style={{ color: 'var(--text-primary)' }} />
                  {draft.trim() && <button type="button" onClick={() => void add()} className="rounded-full px-3 py-1 text-[14px] font-bold text-[color:var(--on-accent)]" style={{ backgroundColor: accent }}>Ajouter</button>}
                </div>
                {draft.trim() && (
                  <div className="mt-2 flex flex-wrap gap-1.5 pl-7">
                    {WHERE.map(([w, label]) => (
                      <button key={w} type="button" onClick={() => setWhere(w)} className="rounded-full px-2.5 py-1 text-[13px] font-semibold"
                        style={{ backgroundColor: where === w ? `${accent}26` : 'var(--bg-card)', color: where === w ? 'var(--accent-ink)' : 'var(--text-secondary)' }}>{label}</button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <AnimatePresence>
        {undo && (
          <motion.div key={undo.label} initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} role="status"
            className="fixed inset-x-4 z-[70] mx-auto flex max-w-md items-center gap-3 rounded-2xl px-4 py-3 shadow-xl"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 12px)', backgroundColor: '#2C2C2E' }}>
            <span className="min-w-0 flex-1 truncate text-sm text-white">{undo.label}</span>
            <button type="button" onClick={() => void undoLast()} className="text-sm font-bold" style={{ color: 'var(--accent-ink)' }}>Annuler</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Row({ x, onDrop, showList, menuOpen, onMenu, onMove, onRemove }: {
  x: QueueItem; onDrop: () => void; showList: boolean; menuOpen: boolean; onMenu: () => void; onMove: (w: Where) => void; onRemove: () => void;
}) {
  const controls = useDragControls();
  return (
    <Reorder.Item value={x} dragListener={false} dragControls={controls} onDragEnd={onDrop} className="list-none"
      style={{ position: 'relative' }} whileDrag={{ scale: 1.02, boxShadow: '0 8px 24px rgba(0,0,0,.35)' }}>
      <div className="rounded-2xl" style={{ backgroundColor: 'var(--bg-secondary)' }}>
        <div className="flex items-center gap-2 py-2 pl-1 pr-1.5">
          {/* Poignée : on appuie et on glisse (le reste de la ligne laisse défiler la page) */}
          <span onPointerDown={e => { e.preventDefault(); controls.start(e); }} className="flex h-10 w-9 flex-shrink-0 cursor-grab items-center justify-center"
            style={{ touchAction: 'none', color: 'var(--text-secondary)' }} aria-label="Déplacer" role="button">
            <GripVertical size={18} />
          </span>
          <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: x.task.color }} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium" style={{ color: 'var(--text-primary)' }}>{x.sub.title}</span>
            {showList && !x.sub.solo && <span className="block truncate text-[12px]" style={{ color: 'var(--text-secondary)' }}>{x.task.title}</span>}
          </span>
          {(x.sub.timeMs ?? 0) > 0 && <span className="flex-shrink-0 text-[12px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>{fmtMs(x.sub.timeMs ?? 0)}</span>}
          <button type="button" onClick={onMenu} aria-label="Options de l'étape" className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full"
            style={{ backgroundColor: menuOpen ? 'var(--bg-card)' : 'transparent', color: 'var(--text-secondary)' }}>
            <MoreHorizontal size={18} />
          </button>
        </div>
        {menuOpen && (
          <div className="grid grid-cols-4 gap-1.5 px-2.5 pb-2.5">
            {([['now', 'Maintenant', ChevronsUp], ['next', 'Juste après', CornerDownRight], ['end', 'À la fin', ListEnd]] as const).map(([w, label, Icon]) => (
              <button key={w} type="button" onClick={() => onMove(w)} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-2 text-[12px] font-semibold"
                style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>
                <Icon size={15} /> {label}
              </button>
            ))}
            <button type="button" onClick={onRemove} className="flex flex-col items-center justify-center gap-0.5 rounded-xl py-2 text-[12px] font-semibold"
              style={{ backgroundColor: 'rgba(255,69,58,.15)', color: 'var(--danger-ink)' }}>
              <Trash2 size={15} /> Supprimer
            </button>
          </div>
        )}
      </div>
    </Reorder.Item>
  );
}
