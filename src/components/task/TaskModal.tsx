// Modale de création/édition de tâches (bottom sheet 2 étapes, fidèle aux captures Structured)
import { isReservedColor } from '@/lib/anchors';
import { DetailsStep } from './DetailsStep';
import { onColor } from '@/lib/contrast';
import { motion, AnimatePresence, useDragControls } from 'framer-motion';
import { useState, useEffect, useRef } from 'react';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store/useAppStore';
import { useHaptics } from '@/hooks/useHaptics';
import { parseTaskTitle } from '@/lib/nlp';
import { getEstimationStats, isSignificant, formatRatio, suggestDuration } from '@/lib/estimation';
import { IconPicker } from './IconPicker';
import { CategoryPicker } from './CategoryPicker';
import { CalendarPicker } from './CalendarPicker';
import { SHEET_LARGE } from '@/components/sport/BottomSheet';
import { sportCategory } from '@/lib/categories';
import { draftFromTemplate } from '@/lib/templates';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import type { TaskItem } from '@/types';
import { generateId, toLocalDateStr, formatDuration, timeToMinutes, minutesToTime, getTasksForDate } from '@/lib/dateUtils';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { useSportStore } from '@/sport/useSportStore';
import { applyGroups } from '@/sport/groups';
import { mondayOf, weekDates, weekSessions, type Session } from '@/sport/plan';
import { sportMeta } from '@/sport/icons';
import { TASK_ICON } from '@/components/sport/sportActions';

const COLOR_PALETTE = [
  '#F27979', '#F59E0B', '#EAB308', '#65A30D',
  '#3B82F6', '#10B981', '#A78BFA', '#991B1B',
];


export function TaskModal() {
  const {
    taskModalOpen, taskDraft, taskModalStep,
    closeModal, setTaskDraft, setModalStep,
    saveTaskFromDraft, settings, tasks, openEditModal, updateSettings,
  } = useAppStore(
    useShallow(state => ({
      taskModalOpen: state.taskModalOpen,
      taskDraft: state.taskDraft,
      taskModalStep: state.taskModalStep,
      closeModal: state.closeModal,
      setTaskDraft: state.setTaskDraft,
      setModalStep: state.setModalStep,
      saveTaskFromDraft: state.saveTaskFromDraft,
      settings: state.settings,
      tasks: state.tasks,
      openEditModal: state.openEditModal,
      updateSettings: state.updateSettings,
    }))
  );
  const isAnchor = useAppStore(s => !!(s.taskDraft?.id && s.tasks.find(t => t.id === s.taskDraft!.id)?.anchor));

  const { vibrateMedium } = useHaptics();
  const dragControls = useDragControls();
  const titleRef = useRef<HTMLInputElement>(null);
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [estimationApplied, setEstimationApplied] = useState(false);
  // Mémorise si l'utilisateur a choisi lui-même la couleur / l'icône :
  // la détection automatique ne doit alors plus les écraser.
  const colorTouchedRef = useRef(false);
  const iconTouchedRef = useRef(false);

  useEffect(() => {
    if (taskModalOpen) {
      colorTouchedRef.current = false;
      iconTouchedRef.current = false;
      setEstimationApplied(false);
    }
  }, [taskModalOpen]);

  useEffect(() => {
    if (taskModalOpen && taskModalStep === 1) {
      setShowIconPicker(false);
      setTimeout(() => titleRef.current?.focus(), 250);
    }
  }, [taskModalOpen, taskModalStep]);

  const handleTitleChange = (title: string) => {
    setTaskDraft({ title });

    // Analyse automatique uniquement à la création : en modification, on ne
    // touche pas aux horaires, couleur ou icône déjà enregistrés.
    if (settings.nlpEnabled && title.length > 2 && !taskDraft?.id) {
      const parsed = parseTaskTitle(title);
      const updates: Parameters<typeof setTaskDraft>[0] = {};

      if (parsed.startTime) updates.startTime = parsed.startTime;
      if (parsed.durationMinutes) updates.durationMinutes = parsed.durationMinutes;
      if (parsed.date) updates.date = parsed.date;
      if (parsed.recurrence && parsed.recurrence !== 'none') updates.recurrence = parsed.recurrence;
      if (
        parsed.icon && parsed.icon !== 'CheckCircle2' &&
        settings.smartIconsEnabled && !iconTouchedRef.current
      ) {
        updates.icon = parsed.icon;
      }
      if (
        parsed.color && parsed.color !== '#3B82F6' &&
        settings.smartColorEnabled && !colorTouchedRef.current
      ) {
        updates.color = parsed.color;
      }

      if (Object.keys(updates).length > 0) setTaskDraft(updates);
    }
  };

  const handleContinue = () => {
    if (!taskDraft?.title.trim()) return;
    vibrateMedium();
    setModalStep(2);
  };

  const handleSave = async () => {
    vibrateMedium();
    await saveTaskFromDraft();
  };

  // Séances de sport à proposer : à rattraper, ou prévues ce jour-là sans être dans l'agenda
  const sportPlan = useSportStore(st => st.plan);
  const sportWorkouts = useSportStore(st => st.workouts);
  if (!taskDraft) return null;

  // Suggestions = tâches de la Boîte de réception, celles qui tiennent dans le
  // temps libre à partir de l'heure choisie en premier (puis les plus anciennes)
  const inboxTasks = tasks.filter(t => t.date === null && !t.completed);
  // Heure de référence : celle choisie, sinon maintenant (arrondi au quart d'heure) si c'est aujourd'hui
  const nowRounded = minutesToTime(Math.min(23 * 60 + 45, Math.ceil((new Date().getHours() * 60 + new Date().getMinutes()) / 15) * 15));
  const refStart = taskDraft.startTime ?? (taskDraft.date === toLocalDateStr() ? nowRounded : null);
  let freeMinutes: number | null = null;
  if (taskDraft.date && refStart) {
    const start = timeToMinutes(refStart);
    const timed = getTasksForDate(tasks, taskDraft.date)
      .filter(t => t.startTime && !t.isAllDay && !t.completed)
      .map(t => ({ start: timeToMinutes(t.startTime!), end: timeToMinutes(t.startTime!) + t.durationMinutes }));
    const busyNow = timed.some(t => t.start <= start && t.end > start);
    const nextStart = Math.min(24 * 60, ...timed.filter(t => t.start > start).map(t => t.start));
    freeMinutes = busyNow ? 0 : nextStart - start;
  }
  // Chevauchement (avertissement discret, rien n'est interdit) : « Placer après » décale jusqu'au premier créneau libre
  let clash: TaskItem | null = null;
  let placeAfter: string | null = null;
  if (taskDraft.date && taskDraft.startTime && !taskDraft.isAllDay) {
    const others = getTasksForDate(tasks, taskDraft.date)
      .filter(t => t.id !== taskDraft.id && t.startTime && !t.isAllDay)
      .map(t => ({ t, s: timeToMinutes(t.startTime!), e: timeToMinutes(t.startTime!) + t.durationMinutes }));
    const s0 = timeToMinutes(taskDraft.startTime), d = taskDraft.durationMinutes;
    clash = others.filter(o => o.s < s0 + d && o.e > s0).sort((a, b) => a.s - b.s)[0]?.t ?? null;
    if (clash) {
      let s = s0;
      for (let k = 0; k < 20; k++) {
        const hit = others.filter(o => o.s < s + d && o.e > s);
        if (!hit.length) break;
        s = Math.max(...hit.map(o => o.e));
      }
      placeAfter = s + d <= 24 * 60 ? minutesToTime(s) : null;
    }
  }
  const fits = (t: TaskItem) => freeMinutes === null || t.durationMinutes <= freeMinutes;
  const inboxSuggestions = [...inboxTasks].sort((a, b) =>
    Number(fits(b)) - Number(fits(a)) || a.createdAt - b.createdAt
  );

  // Séances : celle prévue le jour choisi (pas encore dans l'agenda), puis celles à rattraper
  // (manquées cette semaine et pas encore replanifiées), si le jour choisi n'est pas passé
  const sportSuggestions: { s: Session; missed: boolean }[] = [];
  const sportToday = toLocalDateStr();
  if (taskDraft.date && Object.keys(sportPlan.days).length) {
    const units = applyGroups(sportWorkouts, sportPlan.groups);
    const draftWeek = weekSessions(sportPlan, units, tasks, weekDates(mondayOf(parseISO(taskDraft.date))), sportToday);
    for (const s of draftWeek) {
      if (s.kind === 'planned' && s.state === 'todo' && s.plannedDate === taskDraft.date && !s.task) sportSuggestions.push({ s, missed: false });
    }
    if (taskDraft.date >= sportToday) {
      const thisWeek = weekSessions(sportPlan, units, tasks, weekDates(mondayOf(new Date())), sportToday);
      for (const s of [...thisWeek].reverse()) {
        const replanned = !!s.task && s.task.sportFor === s.plannedDate && !!s.task.date && s.task.date !== s.plannedDate;
        if (s.kind === 'planned' && s.state === 'missed' && !replanned) sportSuggestions.push({ s, missed: true });
      }
    }
  }
  // Les séances proposées prennent la couleur de la catégorie Sport
  const sportCat = sportCategory(settings.categories);
  const planSport = ({ s }: { s: Session }) => {
    const meta = sportMeta(s.type);
    // La séance avait déjà sa tâche ce jour-là : on la déplace (comme « Replanifier »), pas de doublon
    const own = s.task;
    if (own && own.recurrence === 'none' && own.date === s.plannedDate && !own.completed) {
      openEditModal(own, { date: taskDraft.date, startTime: refStart, isAllDay: false, sportFor: s.plannedDate ?? undefined });
      return;
    }
    iconTouchedRef.current = true;
    if (sportCat) colorTouchedRef.current = true;
    setTaskDraft({
      ...(sportCat ? { color: sportCat.color, categoryId: sportCat.id } : {}),
      title: s.task?.title ?? meta.title, icon: TASK_ICON[s.type], durationMinutes: s.task?.durationMinutes ?? 60,
      sportFor: s.plannedDate ?? undefined, startTime: refStart, isAllDay: false,
    });
    setModalStep(2);
  };

  // Conseil de durée basé sur le temps réellement passé en mode Focus
  const estimation = getEstimationStats(tasks);
  // Fonctionnalité 2.0 : masquée tant qu'elle n'est pas activée dans les Réglages
  const suggestedDuration = settings.labsEnabled && isSignificant(estimation)
    ? suggestDuration(taskDraft.durationMinutes, estimation.ratio)
    : null;

  const endTimeValue = taskDraft.startTime
    ? minutesToTime(timeToMinutes(taskDraft.startTime) + taskDraft.durationMinutes)
    : '';

  return (
    <AnimatePresence>
      {taskModalOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/75"
            onClick={closeModal}
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            // Glisser l'en-tête vers le bas pour fermer (comme les autres feuilles)
            drag="y"
            dragListener={false}
            dragControls={dragControls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.7 }}
            onDragEnd={(_, info) => { if (info.offset.y > 110 || info.velocity.y > 600) closeModal(); }}
            className="fixed bottom-0 left-0 right-0 z-50 overflow-hidden rounded-t-3xl mx-auto max-w-[var(--sheet-w)] flex flex-col"
            style={{ backgroundColor: 'var(--bg-card)', height: SHEET_LARGE, paddingBottom: 'max(12px, env(safe-area-inset-bottom), var(--kb, 0px))' }}
          >
            {/* En-tête plein couleur : on le tire vers le bas pour fermer (sauf l'icône et le titre) */}
            <div
              className="px-5 pt-1.5 pb-4 transition-colors duration-200"
              style={{ backgroundColor: taskDraft.color, touchAction: 'none', color: onColor(taskDraft.color) }}
              onPointerDown={e => dragControls.start(e)}
            >
              <div className="mx-auto mb-1.5 h-1 w-10 rounded-full bg-white/50" aria-hidden />
              <div className="flex items-center justify-between mb-2.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  onClick={closeModal}
                  onPointerDown={e => e.stopPropagation()}
                  className="flex h-11 w-11 items-center justify-center rounded-full"
                  style={{ backgroundColor: 'rgba(0,0,0,0.28)' }}
                  aria-label="Fermer"
                >
                  <X size={18} color="#FFFFFF" />
                </motion.button>

                <span className="text-xs font-semibold uppercase tracking-wider opacity-85">
                  {taskDraft.id ? 'Modifier' : 'Nouvelle tâche'} · {taskModalStep}/2
                </span>
                {/* Enregistrer toujours sous la main à l'étape 2 (comme dans Calendrier) */}
                {taskModalStep === 2 ? (
                  <motion.button type="button" whileTap={{ scale: 0.88 }} onClick={() => void handleSave()} onPointerDown={e => e.stopPropagation()}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-white" aria-label="Valider">
                    <Check size={20} color="#1C1C1E" strokeWidth={3} />
                  </motion.button>
                ) : <span className="w-11" aria-hidden />}
              </div>

              {/* Squircle icône + champ titre souligné */}
              <div className="flex items-center gap-3.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => setShowIconPicker(v => !v)}
                  onPointerDown={e => e.stopPropagation()}
                  className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl border-2 border-white shadow-md"
                  style={{ backgroundColor: '#3A3A3C' }}
                  aria-label="Choisir une icône"
                >
                  <DynamicIcon name={taskDraft.icon} size={26} color={taskDraft.color} />
                </motion.button>

                <div className="flex-1 min-w-0" onPointerDown={e => e.stopPropagation()}>
                  <input
                    ref={titleRef}
                    type="text"
                    value={taskDraft.title}
                    onChange={e => handleTitleChange(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && taskModalStep === 1 && taskDraft.title.trim()) {
                        handleContinue();
                      }
                    }}
                    placeholder="Que veux-tu faire ?"
                    className="w-full bg-transparent text-lg font-semibold text-current outline-none placeholder:text-current placeholder:opacity-60 border-b border-current/50 pb-1"
                  />
                  {taskDraft.startTime && (
                    <p className="text-xs opacity-85 mt-1 font-medium">
                      {taskDraft.startTime} – {endTimeValue} · {formatDuration(taskDraft.durationMinutes)}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Corps scrollable */}
            <div className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden scroll-touch pb-8 ${taskModalStep === 2 ? 'px-4' : 'px-5'}`}>
              <AnimatePresence mode="wait">
                {taskModalStep === 1 && (
                  <motion.div
                    key="step1"
                    initial={{ opacity: 0, x: -16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    className="flex flex-col gap-4 pt-3"
                  >
                    {/* Sélecteur d'icônes */}
                    <AnimatePresence>
                      {showIconPicker && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <IconPicker
                            selectedIcon={taskDraft.icon}
                            accentColor={taskDraft.color}
                            onSelect={(icon) => {
                              iconTouchedRef.current = true;
                              setTaskDraft({ icon });
                              setShowIconPicker(false);
                            }}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Modèles : une tâche qui revient, prête en un toucher (on passe direct au créneau) */}
                    {!taskDraft.id && !taskDraft.title && (settings.templates ?? []).length > 0 && (
                      <div>
                        <h4 className="mb-2.5 text-xs font-semibold uppercase" style={{ color: 'var(--text-secondary)' }}>Modèles</h4>
                        <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 scroll-touch" style={{ scrollbarWidth: 'none' }}>
                          {(settings.templates ?? []).map(tpl => (
                            <motion.button key={tpl.id} type="button" whileTap={{ scale: 0.92 }}
                              onClick={() => {
                                iconTouchedRef.current = true;
                                colorTouchedRef.current = true;
                                setTaskDraft(draftFromTemplate(tpl));
                                setModalStep(2);
                              }}
                              className="flex flex-shrink-0 items-center gap-2 rounded-2xl py-2 pl-2.5 pr-3.5 text-left"
                              style={{ backgroundColor: 'var(--bg-secondary)' }}>
                              <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: `${tpl.color}2E` }}>
                                <DynamicIcon name={tpl.icon} size={16} color={tpl.color} />
                              </span>
                              <span>
                                <span className="block text-sm font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>{tpl.title}</span>
                                <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{formatDuration(tpl.durationMinutes)}</span>
                              </span>
                            </motion.button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Calendrier : le mien, ou un calendrier partagé (prend sa couleur) */}
                    {!isAnchor && <CalendarPicker
                      selected={taskDraft.sharedCal}
                      locked={!!taskDraft.id && !!tasks.find(t => t.id === taskDraft.id)?.sharedCal}
                      onSelect={(cal, color) => {
                        if (color) colorTouchedRef.current = true;
                        setTaskDraft({ sharedCal: cal, ...(color ? { color } : {}), ...(cal && !taskDraft.date ? { date: toLocalDateStr() } : {}) });
                      }}
                    />}

                    {/* Catégorie : donne la couleur et l'icône (modifiables ensuite) */}
                    <CategoryPicker
                      categories={settings.categories ?? []}
                      selected={taskDraft.categoryId}
                      accent={taskDraft.color}
                      onSelect={cat => {
                        if (!cat) { setTaskDraft({ categoryId: undefined }); return; }
                        colorTouchedRef.current = true;
                        iconTouchedRef.current = true;
                        setTaskDraft({ categoryId: cat.id, color: cat.color, icon: cat.icon });
                      }}
                      onCreate={(name, color) => {
                        const cat = { id: `c-${generateId()}`, name, color, icon: taskDraft.icon === 'CheckCircle2' ? 'Folder' : taskDraft.icon };
                        void updateSettings({ categories: [...(settings.categories ?? []), cat] });
                        colorTouchedRef.current = true;
                        iconTouchedRef.current = true;
                        setTaskDraft({ categoryId: cat.id, icon: cat.icon, color });
                      }}
                    />

                    {/* Couleurs rapides (le lever et le coucher gardent leur couleur réservée) */}
                    {!isAnchor && <div>
                      <h4 className="text-xs font-semibold uppercase mb-2.5" style={{ color: 'var(--text-secondary)' }}>
                        Couleur
                      </h4>
                      <div className="flex gap-2.5 flex-wrap">
                        {[...new Set([...COLOR_PALETTE, ...(settings.customPalette ?? [])])].filter(c => !isReservedColor(c)).map(color => (
                          <motion.button
                            key={color}
                            type="button"
                            whileTap={{ scale: 0.85 }}
                            onClick={() => {
                              colorTouchedRef.current = true;
                              setTaskDraft({ color });
                            }}
                            className="tap44 h-9 w-9 rounded-full border-2 transition-transform"
                            style={{
                              backgroundColor: color,
                              borderColor: taskDraft.color === color ? '#FFFFFF' : 'transparent',
                              transform: taskDraft.color === color ? 'scale(1.15)' : 'scale(1)',
                            }}
                            aria-label={`Couleur ${color}`}
                          />
                        ))}
                      </div>
                    </div>}

                    {/* Suggestions : tâches en attente dans la Boîte de réception */}
                    {settings.smartSuggestionsEnabled && !taskDraft.title && !taskDraft.id && taskDraft.date && (
                      <div>
                        <h4 className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                          Depuis ta boîte de réception
                        </h4>
                        {freeMinutes !== null && refStart && (
                          <p className="text-xs mt-0.5 mb-2.5" style={{ color: 'var(--text-secondary)' }}>
                            {freeMinutes > 0
                              ? `${formatDuration(freeMinutes)} de libre à partir de ${refStart}`
                              : `Une autre tâche est déjà prévue à ${refStart}`}
                          </p>
                        )}
                        {inboxSuggestions.length === 0 && sportSuggestions.length === 0 ? (
                          <p className="rounded-2xl px-4 py-3 text-xs leading-relaxed" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}>
                            Ta boîte de réception est vide. Les idées que tu y notes apparaîtront ici,
                            celles qui tiennent dans ton temps libre en premier.
                          </p>
                        ) : (
                          <div className="rounded-2xl overflow-hidden" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                            {sportSuggestions.map(({ s, missed }, idx) => {
                              const meta = sportMeta(s.type);
                              const dur = s.task?.durationMinutes ?? 60;
                              const ok = freeMinutes === null || dur <= freeMinutes;
                              return (
                                <motion.button
                                  key={s.key}
                                  type="button"
                                  whileTap={{ scale: 0.98 }}
                                  onClick={() => planSport({ s })}
                                  className="flex w-full items-center gap-3.5 px-4 py-3 text-left"
                                  style={{ borderTop: idx > 0 ? '1px solid var(--border-subtle)' : 'none', opacity: ok ? 1 : 0.55 }}
                                >
                                  <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center">
                                    <DynamicIcon name={TASK_ICON[s.type]} size={22} color={missed ? '#F27979' : sportCat?.color ?? taskDraft.color} />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-xs first-letter:uppercase" style={{ color: ok ? '#10B981' : 'var(--text-secondary)' }}>
                                      {formatDuration(dur)} · {missed
                                        ? `à rattraper (${format(parseISO(s.plannedDate!), 'EEE d MMM', { locale: fr }).replace(/\./g, '')})`
                                        : 'séance prévue ce jour'}
                                    </div>
                                    <div className="text-[15px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                      {s.task?.title ?? meta.title}
                                    </div>
                                  </div>
                                </motion.button>
                              );
                            })}
                            {inboxSuggestions.slice(0, 5).map((t, idx) => {
                              const ok = fits(t);
                              return (
                                <motion.button
                                  key={t.id}
                                  type="button"
                                  whileTap={{ scale: 0.98 }}
                                  // Planifie la tâche existante (pas de doublon) : étape date/heure
                                  onClick={() => openEditModal(t, {
                                    date: taskDraft.date,
                                    startTime: refStart,
                                    isAllDay: false,
                                  })}
                                  className="flex w-full items-center gap-3.5 px-4 py-3 text-left"
                                  style={{ borderTop: idx > 0 || sportSuggestions.length ? '1px solid var(--border-subtle)' : 'none', opacity: ok ? 1 : 0.55 }}
                                >
                                  <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center">
                                    <DynamicIcon name={t.icon} size={22} color={t.color} />
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <div className="text-xs" style={{ color: ok ? '#10B981' : 'var(--text-secondary)' }}>
                                      {formatDuration(t.durationMinutes)}
                                      {freeMinutes !== null && (ok ? ' · tient dans ton créneau' : ' · plus long que ton créneau')}
                                    </div>
                                    <div className="text-[15px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                      {t.title}
                                    </div>
                                  </div>
                                </motion.button>
                              );
                            })}
                            {inboxSuggestions.length > 5 && (
                              <p className="px-4 py-2 text-xs" style={{ color: 'var(--text-secondary)', borderTop: '1px solid var(--border-subtle)' }}>
                                + {inboxSuggestions.length - 5} autre{inboxSuggestions.length - 5 > 1 ? 's' : ''} dans la Boîte
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Bouton Continuer */}
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      onClick={handleContinue}
                      disabled={!taskDraft.title.trim()}
                      className="mt-1 flex w-full items-center justify-center gap-2 rounded-full py-4 min-h-[52px]"
                      style={{
                        backgroundColor: taskDraft.title.trim() ? taskDraft.color : 'var(--bg-secondary)',
                        color: taskDraft.title.trim() ? onColor(taskDraft.color) : 'var(--text-secondary)',
                      }}
                    >
                      <span className="font-bold text-base">Continuer</span>
                      <ChevronRight size={18} />
                    </motion.button>
                  </motion.div>
                )}

                {taskModalStep === 2 && (
                  <motion.div
                    key="step2"
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 16 }}
                    className="flex flex-col gap-2 pt-2"
                  >
                    <button
                      type="button"
                      onClick={() => setModalStep(1)}
                      className="flex min-h-11 items-center gap-1.5 self-start py-1"
                    >
                      <ChevronLeft size={16} style={{ color: 'var(--text-secondary)' }} />
                      <span className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Retour
                      </span>
                    </button>

                    <DetailsStep
                      draft={taskDraft} set={setTaskDraft} settings={settings} clash={clash} placeAfter={placeAfter}
                      suggestion={suggestedDuration !== null && estimation && !estimationApplied && suggestedDuration !== taskDraft.durationMinutes ? { minutes: suggestedDuration, ratio: formatRatio(estimation.ratio) } : null}
                      onSuggestion={() => setEstimationApplied(true)} onSave={() => void handleSave()}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
