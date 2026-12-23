// Boîte de réception : on y note ce qui n'a pas encore d'heure.
// - « En cours » : les listes (tâches à étapes) mises dans la file, avec leur avancement ; ▶ lance la file sur elle.
// - « À trier » : tout le reste, à cocher ou à planifier. Une tâche à étapes y arrive d'abord ;
//   glisser vers la droite la met dans la file, et à nouveau l'en retire. Vers la gauche : supprimer.
// - Pastilles de catégorie pour filtrer ; « Faites cette semaine » replié en bas.
// iPad en paysage : la file est toujours visible dans le volet de droite.
// Les modèles sont dans le bouton + (rangée « Modèles ») et se gèrent dans Paramètres › Modèles de tâches.
import { DUR } from '@/lib/motion';
import { onColor } from '@/lib/contrast';
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Inbox, Plus, Calendar, Check, Trash2, Play, ListOrdered, ListPlus, ListMinus } from 'lucide-react';
import type { TaskItem } from '@/types';
import { SwipeToDeleteRow } from './SwipeToDeleteRow';
import { playCompletionSound } from '@/lib/audio';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { useQueueStore } from '@/store/useQueueStore';
import { useHaptics } from '@/hooks/useHaptics';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { formatDuration, generateId, minutesToTime, toLocalDateStr } from '@/lib/dateUtils';
import { fmtMs, isList, isSolo, listsOf, progressOf, queueOf, soloStep } from '@/lib/queue';
import { hasShareLink, useShare } from '@/lib/share';
import { hasInvite, openInvite } from '@/lib/shared';
import { QueuePanel } from '@/components/queue/QueuePanel';

const nowMs = () => Date.now();

/** iPad en paysage (même seuil que la variante CSS « wide ») */
function useWide() {
  const q = '(min-width: 1100px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

export function InboxScreen() {
  const { tasks, settings, openCreateModal, openEditModal, selectedDate, deleteTasks, restoreTasks, toggleTaskComplete, updateTask } = useAppStore(
    useShallow(state => ({
      updateTask: state.updateTask,
      toggleTaskComplete: state.toggleTaskComplete,
      tasks: state.tasks,
      settings: state.settings,
      openCreateModal: state.openCreateModal,
      openEditModal: state.openEditModal,
      selectedDate: state.selectedDate,
      deleteTasks: state.deleteTasks,
      restoreTasks: state.restoreTasks,
    }))
  );
  const { openQueue, setFilter: setQueueFilter } = useQueueStore(useShallow(s => ({ openQueue: s.openQueue, setFilter: s.setFilter })));
  const { vibrateMedium, vibrateLight, vibrateSuccess } = useHaptics();
  const wide = useWide();
  const today = toLocalDateStr();
  const accent = settings.accentColor;

  // Filtre par catégorie (pastilles)
  const [cat, setCat] = useState<string | null>(null);
  const inCat = (t: TaskItem) => !cat || (cat === 'none' ? !t.categoryId : t.categoryId === cat);

  const lists = useMemo(() => listsOf(tasks, today), [tasks, today]);
  const queue = useMemo(() => queueOf(lists), [lists]);
  const queueCount = queue.length;
  const nextUp = queue[0]?.sub.title ?? '';
  // Tâches simples sans date (ordre stable : une tâche restaurée reprend sa place)
  const inboxTasks = tasks.filter(t => t.date === null && !isList(t, today)).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
  const freeTasks = inboxTasks.filter(t => !t.completed && inCat(t));
  const shownLists = lists.filter(inCat);
  // Faites cette semaine (boîte uniquement), repliées
  const weekAgo = nowMs() - 7 * 86400000;
  const doneInbox = inboxTasks.filter(t => t.completed && (t.updatedAt ?? 0) >= weekAgo).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  const [showDone, setShowDone] = useState(false);

  const categories = settings.categories ?? [];
  const usedCats = categories.filter(c => [...lists, ...inboxTasks.filter(t => !t.completed)].some(t => t.categoryId === c.id));
  const hasNoCat = [...lists, ...inboxTasks.filter(t => !t.completed)].some(t => !t.categoryId);

  const completeInbox = async (t: TaskItem) => {
    if (!t.completed) {
      vibrateSuccess();
      if (settings.soundEnabled) playCompletionSound(settings.soundPreset);
    } else vibrateLight();
    await toggleTaskComplete(t.id, toLocalDateStr());
  };

  // Glisser pour supprimer : une seule ligne ouverte à la fois
  const [openId, setOpenId] = useState<string | null>(null);
  // Sélection : appui long sur une tâche
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ tasks: TaskItem[]; key: number } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => setUndo(null), 5000);
    return () => window.clearTimeout(id);
  }, [undo]);
  useEffect(() => {
    if (selecting && freeTasks.length === 0) setSelecting(false);
  }, [selecting, freeTasks.length]);

  const removeTasks = async (ids: string[]) => {
    const removed = tasks.filter(t => ids.includes(t.id));
    if (!removed.length) return;
    vibrateMedium();
    setOpenId(null);
    await deleteTasks(ids);
    setUndo({ tasks: removed, key: Date.now() });
  };
  const toggleSelect = (id: string) => {
    vibrateLight();
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const allSelected = freeTasks.length > 0 && freeTasks.every(t => selected.has(t.id));

  // Appui long (0,5 s, sans bouger) : passe en sélection avec cette tâche
  const press = useRef<{ t: number; x: number; y: number } | null>(null);
  const pressFired = useRef(false);
  const longPress = (id: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (selecting) return;
      pressFired.current = false;
      press.current = { x: e.clientX, y: e.clientY, t: window.setTimeout(() => {
        pressFired.current = true;
        vibrateMedium();
        setOpenId(null);
        setSelecting(true);
        setSelected(new Set([id]));
      }, 500) };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const p = press.current;
      if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) { window.clearTimeout(p.t); press.current = null; }
    },
    onPointerUp: () => { if (press.current) window.clearTimeout(press.current.t); press.current = null; },
    onPointerCancel: () => { if (press.current) window.clearTimeout(press.current.t); press.current = null; },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const handleScheduleTask = (taskId: string) => {
    vibrateMedium();
    const task = tasks.find(t => t.id === taskId);
    if (task) {
      // Aujourd'hui : prochain quart d'heure ; autre jour : 9h
      let startTime = '09:00';
      if (selectedDate === toLocalDateStr()) {
        const now = new Date();
        const next = Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 15) * 15;
        startTime = minutesToTime(Math.min(next, 23 * 60 + 45));
      }
      openEditModal(task, { date: selectedDate, startTime });
    }
  };

  // Champ du haut : on tape, Entrée ouvre le formulaire habituel (même menu que dans l'Agenda)
  const [draft, setDraft] = useState('');
  const handleAddTask = () => {
    vibrateMedium();
    const title = draft.trim();
    openCreateModal({ date: null, startTime: null, ...(title ? { title } : {}), ...(cat && cat !== 'none' ? { categoryId: cat } : {}) });
    setDraft('');
  };
  // ▶ sur une liste : la file sur cette liste (volet de droite sur iPad en paysage)
  const launch = (id: string | null) => { vibrateMedium(); if (wide) setQueueFilter(id); else openQueue(id); };
  // Mettre dans la file / l'en retirer (glisser vers la droite)
  const setQueued = (t: TaskItem, queued: boolean) => {
    vibrateSuccess(); setOpenId(null);
    // Sans étapes : la tâche entre dans la file comme une seule étape, à son nom (et en ressort sans)
    if (queued && t.subtasks.length === 0) void updateTask(t.id, { queued, subtasks: [soloStep(t, generateId())] });
    else if (!queued && isSolo(t)) void updateTask(t.id, { queued: undefined, subtasks: [] });
    else void updateTask(t.id, { queued });
  };
  const queueSwipe = (t: TaskItem, queued: boolean) => queued
    ? { label: 'Retirer', color: '#8E8E93', icon: <ListMinus size={20} />, onAction: () => setQueued(t, false) }
    : { label: 'Dans la file', color: accent, icon: <ListPlus size={20} />, onAction: () => setQueued(t, true) };

  // Une tâche à planifier (ligne qu'on glisse pour supprimer, bouton Planifier)
  const row = (task: TaskItem, compact = false) => {
                const isSelected = selected.has(task.id);
                return (
                  <motion.div
                    key={task.id}
                    layout
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    transition={{ duration: DUR.fast }}
                  >
                    <SwipeToDeleteRow
                      id={task.id}
                      openId={openId}
                      setOpenId={setOpenId}
                      disabled={selecting}
                      onDelete={() => void removeTasks([task.id])}
                      onTap={() => { if (pressFired.current) { pressFired.current = false; return; } if (selecting) toggleSelect(task.id); else openEditModal(task); }}
                      right={!task.completed ? queueSwipe(task, false) : undefined}
                    >
                      <div {...longPress(task.id)}
                        className={`flex items-center gap-3 rounded-2xl cursor-pointer ${compact ? 'p-2.5' : 'p-3.5'}`}
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          border: `1px solid ${isSelected ? settings.accentColor : 'var(--border-subtle)'}`,
                        }}
                      >
                        <AnimatePresence initial={false}>
                          {selecting && (
                            <motion.div
                              initial={{ width: 0, opacity: 0 }}
                              animate={{ width: 26, opacity: 1 }}
                              exit={{ width: 0, opacity: 0 }}
                              className="flex flex-shrink-0 items-center"
                            >
                              <span
                                className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-2"
                                style={{
                                  borderColor: isSelected ? settings.accentColor : 'var(--text-secondary)',
                                  backgroundColor: isSelected ? settings.accentColor : 'transparent',
                                }}
                              >
                                {isSelected && <Check size={13} color="var(--on-accent)" strokeWidth={3} />}
                              </span>
                            </motion.div>
                          )}
                        </AnimatePresence>

                        {/* Cocher directement : la boîte sert aussi de liste de tâches sans agenda */}
                        {!selecting && (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.85 }}
                            onClick={e => { e.stopPropagation(); if (openId) { setOpenId(null); return; } void completeInbox(task); }}
                            className="tap44 -ml-1 flex h-10 w-10 flex-shrink-0 items-center justify-center"
                            aria-label={task.completed ? 'Marquer comme non faite' : 'Marquer comme faite'}
                          >
                            <span className="flex h-6 w-6 items-center justify-center rounded-full border-2"
                              style={{ borderColor: task.color, backgroundColor: task.completed ? task.color : 'transparent' }}>
                              {task.completed && <Check size={13} color={onColor(task.color)} strokeWidth={3} />}
                            </span>
                          </motion.button>
                        )}
                        <div
                          className={`flex flex-shrink-0 items-center justify-center rounded-full ${compact ? 'h-8 w-8' : 'h-10 w-10'}`}
                          style={{ backgroundColor: `${task.color}25`, opacity: task.completed ? 0.5 : 1 }}
                        >
                          <DynamicIcon name={task.icon} size={compact ? 16 : 19} color={task.color} />
                        </div>

                        <div className="flex-1 overflow-hidden" style={{ opacity: task.completed ? 0.55 : 1 }}>
                          <span className="block text-[15px] font-semibold truncate" style={{ color: 'var(--text-primary)', textDecoration: task.completed ? 'line-through' : 'none' }}>
                            {task.title}
                          </span>
                          <span className="block text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                            {task.subtasks.length > 0 && `${progressOf(task).done}/${task.subtasks.length} étapes · `}
                            {formatDuration(task.durationMinutes)}
                            {task.notes ? ` · ${task.notes}` : ''}
                          </span>
                        </div>

                        {!selecting && !task.completed && (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.9 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (openId) { setOpenId(null); return; }
                              handleScheduleTask(task.id);
                            }}
                            className="tap44 flex w-10 flex-shrink-0 items-center justify-center rounded-full min-h-[40px]"
                            style={{ backgroundColor: `${settings.accentColor}22` }}
                            aria-label="Planifier"
                          >
                            {/* Icône seule : plus de place pour le nom de la tâche */}
                            <Calendar size={16} style={{ color: 'var(--accent-ink)' }} />
                          </motion.button>
                        )}
                      </div>
                    </SwipeToDeleteRow>
                  </motion.div>
                );
  };

  const empty = !lists.length && !inboxTasks.length;

  return (
    <div className="flex h-full flex-col" style={{ backgroundColor: 'var(--bg-app)' }}>
      {/* En-tête */}
      <div className="flex-shrink-0 px-4 pt-safe pt-4 pb-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[30px] font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>Boîte de réception</h1>
          {selecting && (
            <button type="button" onClick={() => { vibrateLight(); setSelecting(false); setSelected(new Set()); }}
              className="flex-shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold text-[color:var(--on-accent)]" style={{ backgroundColor: accent }}>OK</button>
          )}
        </div>
        {selecting && <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>{selected.size} sélectionnée{selected.size > 1 ? 's' : ''}</p>}
      </div>

      <div className="min-h-0 flex-1 wide:grid wide:grid-cols-2 wide:gap-2 wide:px-2">
        {/* Chaque colonne défile seule, jamais sur le côté (les pastilles débordent exprès jusqu'au bord) */}
        <div className="h-full overflow-y-auto overflow-x-hidden overscroll-x-none scroll-touch px-4 pb-32 rail:pb-10">
          {/* Champ de saisie : Entrée ouvre le formulaire, comme dans l'Agenda */}
          {!selecting && (
            <form onSubmit={e => { e.preventDefault(); handleAddTask(); }} className="mt-1 flex items-center gap-3 rounded-2xl px-3.5 py-2.5"
              style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
              <Plus size={20} style={{ color: 'var(--text-secondary)' }} />
              <input value={draft} onChange={e => {
                // Lien de partage collé ici : on ouvre l'aperçu de la tâche reçue
                const v = e.target.value;
                if (hasShareLink(v)) { setDraft(''); e.target.blur(); void useShare.getState().open(v, true); }
                else if (hasInvite(v)) { setDraft(''); e.target.blur(); openInvite(v, true); }
                else setDraft(v);
              }} enterKeyHint="next" placeholder="Ajouter une tâche…" aria-label="Ajouter une tâche"
                className="min-w-0 flex-1 bg-transparent py-1 text-[16px] outline-none" style={{ color: 'var(--text-primary)' }} />
              {draft.trim() && <button type="submit" className="rounded-full px-3 py-1 text-[14px] font-bold text-[color:var(--on-accent)]" style={{ backgroundColor: accent }}>Suite</button>}
            </form>
          )}

          {/* Pastilles de catégorie */}
          {!selecting && usedCats.length + (hasNoCat ? 1 : 0) > 1 && (
            <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
              {[{ id: null as string | null, name: 'Tout', color: accent, icon: '' }, ...usedCats, ...(hasNoCat ? [{ id: 'none', name: 'Sans catégorie', color: '#8E8E93', icon: '' }] : [])].map(c => {
                const on = cat === c.id;
                return (
                  <button key={c.id ?? 'all'} type="button" onClick={() => { vibrateLight(); setCat(c.id); }}
                    className="flex flex-shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[14px] font-semibold"
                    style={{ backgroundColor: on ? c.color : 'var(--bg-secondary)', color: on ? onColor(c.color) : 'var(--text-primary)' }}>
                    {c.icon && <DynamicIcon name={c.icon} size={14} color={on ? onColor(c.color) : c.color} />}{c.name}
                  </button>
                );
              })}
            </div>
          )}

          {empty ? (
            <div className="flex flex-col items-center justify-center px-6 pt-16 text-center">
              <Inbox size={72} strokeWidth={1.8} style={{ color: 'var(--accent-ink)' }} />
              <h2 className="mb-2 mt-4 text-lg font-bold" style={{ color: 'var(--text-primary)' }}>Vos pensées déstructurées</h2>
              <p className="max-w-xs text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Notez ici ce qui n'a pas encore d'heure. Une tâche avec des étapes devient une liste : ses étapes rejoignent la file, à enchaîner une par une.
              </p>
            </div>
          ) : (
            <div className="space-y-5 pt-4">
              {/* En cours : les listes et leur avancement */}
              {shownLists.length > 0 && !selecting && (
                <section>
                  <div className="mb-2 flex items-center justify-between px-1">
                    <p className="text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>En cours · {shownLists.length}</p>
                  </div>
                  {/* Lancer la file entière (sur iPad en paysage, elle est déjà à droite) */}
                  {!wide && queueCount > 0 && (
                    <button type="button" onClick={() => launch(cat ? shownLists[0]?.id ?? null : null)} className="mb-2 flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-[color:var(--on-accent)]" style={{ backgroundColor: accent }}>
                      <ListOrdered size={22} className="flex-shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[16px] font-bold">Lancer la file · {queueCount}</span>
                        <span className="block truncate text-[13px] opacity-85">Ensuite : {nextUp}</span>
                      </span>
                      <Play size={20} fill="currentColor" className="flex-shrink-0" />
                    </button>
                  )}
                  <div className="space-y-2">
                    {shownLists.map(l => (
                      <SwipeToDeleteRow key={l.id} id={l.id} openId={openId} setOpenId={setOpenId} onDelete={() => void removeTasks([l.id])}
                        onTap={() => {}} right={l.date === null ? queueSwipe(l, true) : undefined}>
                        <ListCard task={l} today={today} onOpen={() => openEditModal(l)} onPlay={() => launch(l.id)}
                          accent={accent} onSchedule={() => handleScheduleTask(l.id)} onComplete={() => void completeInbox(l)} />
                      </SwipeToDeleteRow>
                    ))}
                  </div>
                </section>
              )}

              {/* À trier : tâches simples */}
              <section>
                {(freeTasks.length > 0 || shownLists.length > 0) && (
                  <p className="mb-2 px-1 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>À trier · {freeTasks.length}</p>
                )}
                <AnimatePresence mode="popLayout">
                  <div className="space-y-3">{freeTasks.map(t => row(t))}</div>
                </AnimatePresence>
                {freeTasks.length === 0 && shownLists.length > 0 && <p className="px-1 text-[14px]" style={{ color: 'var(--text-secondary)' }}>Rien à trier.</p>}
                {freeTasks.length > 0 && !selecting && (
                  <p className="mt-2 px-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                    {freeTasks.some(t => t.subtasks.length > 0) ? 'Glisse une tâche à étapes vers la droite pour la mettre dans la file. ' : ''}
                    {freeTasks.length > 1 ? 'Appui long pour en sélectionner plusieurs.' : ''}
                  </p>
                )}
              </section>

              {/* Faites cette semaine (repliées) */}
              {!selecting && doneInbox.length > 0 && (
                <div>
                  <button type="button" onClick={() => setShowDone(v => !v)} className="-my-3 flex min-h-11 items-center px-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    {showDone ? '▾' : '▸'} Faites cette semaine · {doneInbox.length}
                  </button>
                  {showDone && <div className="mt-2 space-y-2">{doneInbox.slice(0, 30).map(t => row(t, true))}</div>}
                </div>
              )}
            </div>
          )}
        </div>

        {/* iPad en paysage : la file toujours visible à droite */}
        {wide && (
          <div className="h-full overflow-y-auto overflow-x-hidden scroll-touch px-4 pb-10">
            <p className="mb-2 mt-1 px-1 text-[20px] font-bold" style={{ color: 'var(--text-primary)' }}>File</p>
            <QueuePanel />
          </div>
        )}
      </div>

      {/* Barre d'actions du mode sélection */}
      <AnimatePresence>
        {selecting && (
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            className="fixed left-4 right-4 z-[45] mx-auto flex max-w-md items-center gap-2 rounded-2xl p-2 shadow-xl"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 104px)', backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => {
                vibrateLight();
                setSelected(allSelected ? new Set() : new Set(freeTasks.map(t => t.id)));
              }}
              className="flex-1 rounded-xl py-3 text-sm font-semibold"
              style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' }}
            >
              {allSelected ? 'Tout désélectionner' : 'Tout sélectionner'}
            </button>
            <button
              type="button"
              disabled={selected.size === 0}
              onClick={() => {
                const ids = [...selected];
                setSelected(new Set());
                setSelecting(false);
                void removeTasks(ids);
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl py-3 text-sm font-semibold text-white disabled:opacity-40"
              style={{ backgroundColor: 'var(--danger-bg)' }}
            >
              <Trash2 size={15} />
              Supprimer{selected.size > 0 ? ` (${selected.size})` : ''}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Annuler la suppression */}
      <AnimatePresence>
        {undo && (
          <motion.div
            key={undo.key}
            initial={{ y: 30, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 30, opacity: 0 }}
            className="fixed left-4 right-4 z-[45] mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl px-4 py-3 shadow-xl"
            style={{ bottom: 'calc(env(safe-area-inset-bottom) + 104px)', backgroundColor: '#2C2C2E' }}
            role="status"
          >
            <span className="text-sm text-white">
              {undo.tasks.length > 1 ? `${undo.tasks.length} tâches supprimées` : 'Tâche supprimée'}
            </span>
            <button
              type="button"
              onClick={() => {
                vibrateLight();
                void restoreTasks(undo.tasks);
                setUndo(null);
              }}
              className="text-sm font-bold"
              style={{ color: 'var(--accent-ink)' }}
            >
              Annuler
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Une liste (tâche à étapes) : anneau d'avancement, étapes faites, temps passé ; ▶ lance la file sur elle */
function ListCard({ task, today, accent, onOpen, onPlay, onSchedule, onComplete }: {
  task: TaskItem; today: string; accent: string; onOpen: () => void; onPlay: () => void; onSchedule: () => void; onComplete: () => void;
}) {
  const p = progressOf(task);
  const r = 17, c = 2 * Math.PI * r;
  const late = task.date !== null && task.date < today;
  const full = p.total > 0 && p.done === p.total;
  return (
    <div className="flex items-center gap-2 rounded-2xl p-3" style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}>
      {/* Toutes les étapes faites : l'anneau devient une coche pour la ranger dans « Faites » */}
      {full && (
        <button type="button" onClick={e => { e.stopPropagation(); onComplete(); }} aria-label={`Marquer ${task.title} comme faite`}
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: task.color }}>
          <Check size={20} color={onColor(task.color)} strokeWidth={3} />
        </button>
      )}
      <button type="button" onClick={e => { e.stopPropagation(); onOpen(); }} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Ouvrir ${task.title}`}>
        {!full && <span className="relative flex h-11 w-11 flex-shrink-0 items-center justify-center">
          <svg viewBox="0 0 44 44" className="absolute inset-0 h-11 w-11 -rotate-90" aria-hidden>
            <circle cx="22" cy="22" r={r} fill="none" stroke="var(--bg-secondary)" strokeWidth="4" />
            <circle cx="22" cy="22" r={r} fill="none" stroke={task.color} strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - p.pct / 100)} />
          </svg>
          <span className="text-xs font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>{p.pct}%</span>
        </span>}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <DynamicIcon name={task.icon} size={15} color={task.color} />
            <span className="truncate text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{task.title}</span>
          </span>
          <span className="block truncate text-xs" style={{ color: late ? 'var(--warning-ink)' : 'var(--text-secondary)' }}>
            {isSolo(task) ? 'Tâche sans étapes' : `${p.done}/${p.total} étapes`}{p.timeMs > 0 ? ` · ${fmtMs(p.timeMs)} passées` : ''}{late ? ' · reprise d\'un jour passé' : ''}
          </span>
        </span>
      </button>
      <button type="button" onClick={e => { e.stopPropagation(); onSchedule(); }} aria-label={`Planifier ${task.title}`}
        className="tap44 flex h-11 w-10 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: `${accent}22`, color: 'var(--accent-ink)' }}>
        <Calendar size={16} />
      </button>
      {!full && <button type="button" onClick={e => { e.stopPropagation(); onPlay(); }} aria-label={`Lancer la file sur ${task.title}`}
        className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full" style={{ backgroundColor: `${task.color}26`, color: task.color }}>
        <Play size={20} fill="currentColor" />
      </button>}
    </div>
  );
}
