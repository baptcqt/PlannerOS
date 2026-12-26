// Étape 2 du formulaire : quand, options, étapes, lieu, notes. Cartes groupées façon Calendrier d'Apple :
// une ligne par réglage, sa valeur à droite ; les choix longs se déplient sous leur ligne.
import { useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Bell, Check, ChevronsUpDown, Clock, FileText, Hourglass, Layers, Link2, ListPlus, Lock, MapPin, Plus, Repeat, Sun, Trash2, X, Zap, Calendar } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import type { AppSettings, EnergyLevel, TaskDraft, TaskItem, TaskRecurrence } from '@/types';
import { EnergyIcon } from '@/components/common/EnergyIcon';
import { ExactDuration } from '@/components/common/ExactDuration';
import { onColor, ink } from '@/lib/contrast';
import { formatDuration, generateId, minutesToTime, recurrenceLabel, recurrenceWeekdays, timeToMinutes, toLocalDateStr } from '@/lib/dateUtils';
import { MAX_LOCATION, MAX_LINK } from '@/lib/places';

const DURATION_PRESETS: [string, number][] = [['15m', 15], ['30m', 30], ['45m', 45], ['1h', 60], ['2h', 120], ['3h', 180]];
const RECURRENCE_OPTIONS: { label: string; value: TaskRecurrence }[] = [
  { label: 'Aucune', value: 'none' }, { label: 'Tous les jours', value: 'daily' }, { label: 'Jours précis', value: 'custom' }, { label: 'Chaque mois', value: 'monthly' },
];
/** Boutons des jours, lundi → dimanche (valeur = getDay()) */
const WEEK_DAYS = [
  { label: 'L', value: 1 }, { label: 'M', value: 2 }, { label: 'M', value: 3 }, { label: 'J', value: 4 }, { label: 'V', value: 5 }, { label: 'S', value: 6 }, { label: 'D', value: 0 },
];
const DAY_NAMES = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const ALERT_PRESETS = [{ label: 'Au début', value: 0 }, { label: '5 min', value: 5 }, { label: '15 min', value: 15 }, { label: '1h', value: 60 }];
const ENERGY_OPTIONS: { label: string; value: EnergyLevel }[] = [
  { label: 'Recharge', value: -1 }, { label: 'Neutre', value: 0 }, { label: 'Faible', value: 1 }, { label: 'Modéré', value: 2 }, { label: 'Élevé', value: 3 },
];

const primary = { color: 'var(--text-primary)' }, muted = { color: 'var(--text-secondary)' };
const line = '1px solid var(--border-subtle)';
type Icon = typeof Clock;

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title && <h4 className="mb-2 px-4 text-[13px] font-semibold" style={muted}>{title}</h4>}
      <div className="overflow-hidden rounded-[24px]" style={{ backgroundColor: 'var(--bg-secondary)' }}>{children}</div>
    </section>
  );
}
function Row({ icon: I, label, hint, children, first }: { icon: Icon; label: string; hint?: string; children?: ReactNode; first?: boolean }) {
  return (
    <div className="flex min-h-[52px] items-center gap-3 py-1.5 pl-4 pr-3" style={{ borderTop: first ? undefined : line }}>
      <I size={18} className="flex-shrink-0" style={muted} />
      <span className="min-w-0 flex-1">
        <span className="block text-[16px]" style={primary}>{label}</span>
        {hint && <span className="block text-xs leading-snug" style={muted}>{hint}</span>}
      </span>
      {children}
    </div>
  );
}
/** Ligne dont les choix se déplient dessous */
function Fold({ icon: I, label, value, first, children }: { icon: Icon; label: string; value: string; first?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderTop: first ? undefined : line }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex min-h-[52px] w-full items-center gap-3 py-1.5 pl-4 pr-3 text-left">
        <I size={18} className="flex-shrink-0" style={muted} />
        <span className="flex-shrink-0 text-[16px]" style={primary}>{label}</span>
        <span className="min-w-0 flex-1 truncate text-right text-[15px]" style={open ? primary : muted}>{value}</span>
        <ChevronsUpDown size={16} className="flex-shrink-0" style={muted} />
      </button>
      {open && <div className="px-4 pb-4 pt-1">{children}</div>}
    </div>
  );
}
function Switch({ on, label, color, onChange }: { on: boolean; label: string; color: string; onChange: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onChange} className="tap44 h-7 w-12 flex-shrink-0 rounded-full p-1 transition-colors" style={{ backgroundColor: on ? color : 'var(--border-subtle)' }}>
      <span className="block h-5 w-5 rounded-full bg-white shadow transition-transform" style={{ transform: on ? 'translateX(20px)' : undefined }} />
    </button>
  );
}
function Chip({ on, color, onClick, children, className = '' }: { on: boolean; color: string; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.94 }} aria-pressed={on} onClick={onClick}
      className={`flex min-h-10 items-center justify-center gap-1.5 rounded-full px-3.5 text-sm font-medium ${className}`}
      style={{ backgroundColor: on ? color : 'var(--bg-card)', color: on ? onColor(color) : 'var(--text-primary)' }}>
      {children}
    </motion.button>
  );
}
/** Valeur dans une pastille ; le champ natif est posé dessus, invisible. (Affiché, Safari lui donne sa propre largeur
 *  et il débordait de l'écran.) */
function Pill({ type, value, text, label, min, onChange }: { type: 'date' | 'time'; value: string; text: string; label: string; min?: string; onChange: (v: string) => void }) {
  return (
    <span className="relative flex h-10 flex-shrink-0 items-center overflow-hidden rounded-full px-3.5 text-[16px] tabular-nums" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>
      {text}
      <input type={type} aria-label={label} value={value} min={min} onChange={e => onChange(e.target.value)}
        onClick={e => { try { e.currentTarget.showPicker?.(); } catch { /* déjà ouvert */ } }}
        className="absolute inset-0 h-full w-full min-w-0 cursor-pointer appearance-none opacity-0" />
    </span>
  );
}

interface Props {
  draft: TaskDraft;
  set: (u: Partial<TaskDraft>) => void;
  settings: AppSettings;
  clash: TaskItem | null;
  placeAfter: string | null;
  suggestion: { minutes: number; ratio: string } | null;
  onSuggestion: () => void;
  onSave: () => void;
}

export function DetailsStep({ draft, set, settings, clash, placeAfter, suggestion, onSuggestion, onSave }: Props) {
  const [newStep, setNewStep] = useState('');
  // Horaire retiré à la main : choisir une durée ne le remet plus
  const timeless = useRef(false);
  const today = toLocalDateStr();
  const next = new Date();
  next.setDate(next.getDate() + 1);
  const tomorrow = toLocalDateStr(next);
  const color = draft.color;

  const nowStart = () => { const n = new Date(); return minutesToTime(Math.min(23 * 60 + 45, Math.ceil((n.getHours() * 60 + n.getMinutes()) / 15) * 15)); };
  const end = draft.startTime ? minutesToTime(timeToMinutes(draft.startTime) + draft.durationMinutes) : '';
  const setEnd = (v: string) => {
    if (!v || !draft.startTime) return;
    let d = timeToMinutes(v) - timeToMinutes(draft.startTime);
    if (d <= 0) d += 24 * 60;
    set({ durationMinutes: Math.max(5, d) });
  };
  const setDuration = (minutes: number) => set({
    durationMinutes: minutes,
    // Raccourci « j'ajoute une tâche pour maintenant » : seulement à la création, et si l'horaire n'a pas été retiré
    ...(!draft.id && !draft.startTime && draft.date !== null && !timeless.current ? { startTime: nowStart() } : {}),
  });

  // Jours couverts actuellement (les anciennes « Lun-Ven » et « Chaque semaine » s'affichent comme jours précis)
  const days = recurrenceWeekdays(draft.recurrence, draft.recurrenceDays, draft.date);
  const rec: TaskRecurrence = draft.recurrence === 'weekdays' || draft.recurrence === 'weekly' ? 'custom' : draft.recurrence;
  const chooseRec = (value: TaskRecurrence) => (value === 'custom'
    ? set({ recurrence: 'custom', recurrenceDays: days && days.length < 7 ? days : [(draft.date ? parseISO(draft.date) : new Date()).getDay()] })
    : set({ recurrence: value, recurrenceDays: undefined }));
  const toggleDay = (day: number) => {
    const cur = days ?? [];
    const list = cur.includes(day) ? cur.filter(d => d !== day) : [...cur, day];
    set(list.length === 7 ? { recurrence: 'daily', recurrenceDays: undefined } : { recurrence: 'custom', recurrenceDays: list });
  };

  const short = (d: string) => format(parseISO(d), d.slice(0, 4) === today.slice(0, 4) ? 'EEE d MMM' : 'd MMM yyyy', { locale: fr });
  // Premier jour de la répétition = date de la tâche. Une fin d'avant le début n'aurait aucun jour : on l'enlève
  const setStart = (v: string) => set({ date: v || (draft.sharedCal || draft.recurrence !== 'none' ? draft.date : null), ...(v && draft.recurrenceEnd && draft.recurrenceEnd < v ? { recurrenceEnd: undefined } : {}) });

  const addStep = () => {
    if (!newStep.trim()) return;
    set({ subtasks: [...draft.subtasks, { id: generateId(), title: newStep.trim(), completed: false }] });
    setNewStep('');
  };
  const removeStep = (id: string) => set({ subtasks: draft.subtasks.filter(s => s.id !== id) });
  const alerts = [...draft.alerts].sort((a, b) => a - b).map(a => ALERT_PRESETS.find(p => p.value === a)?.label ?? `${a} min`);
  const field = 'min-w-0 flex-1 bg-transparent py-3 text-[16px] outline-none';

  return (
    <div className="flex flex-col gap-5">
      {/* Quand */}
      <Card>
        <Row first icon={Calendar} label="Date">
          <Pill type="date" label="Date" value={draft.date ?? ''} onChange={setStart} text={draft.date ? short(draft.date) : 'Choisir'} />
        </Row>
        <div className="flex flex-wrap gap-2 px-4 pb-3">
          <Chip on={draft.date === today} color={color} onClick={() => setStart(today)}>Aujourd'hui</Chip>
          <Chip on={draft.date === tomorrow} color={color} onClick={() => setStart(tomorrow)}>Demain</Chip>
          {/* La boîte est personnelle : pas pour une tâche partagée */}
          {!draft.sharedCal && <Chip on={draft.date === null} color={color} onClick={() => set({ date: null })}>Boîte</Chip>}
        </div>
        <Row icon={Sun} label="Toute la journée">
          <Switch label="Toute la journée" color={color} on={draft.isAllDay} onChange={() => set({ isAllDay: !draft.isAllDay })} />
        </Row>
        {!draft.isAllDay && (
          <>
            {draft.startTime ? (
              <Row icon={Clock} label="Horaire">
                <span className="flex items-center gap-1.5">
                  <Pill type="time" label="Heure de début" value={draft.startTime} text={draft.startTime} onChange={v => { timeless.current = !v; set({ startTime: v || null }); }} />
                  <span aria-hidden style={muted}>–</span>
                  <Pill type="time" label="Heure de fin" value={end} text={end} onChange={setEnd} />
                  <button type="button" aria-label="Retirer l'horaire" onClick={() => { timeless.current = true; set({ startTime: null, fixedTime: undefined }); }}
                    className="tap44 ml-0.5 flex h-7 w-7 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-card)' }}>
                    <X size={14} style={muted} />
                  </button>
                </span>
              </Row>
            ) : (
              <Row icon={Clock} label="Horaire" hint={draft.date ? 'Dans la journée, sans heure' : undefined}>
                <Chip on={false} color={color} onClick={() => { timeless.current = false; set({ startTime: nowStart() }); }}><Plus size={15} /> Ajouter</Chip>
              </Row>
            )}
            {clash && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-4 pb-3 text-xs" style={muted}>
                <Layers size={13} className="flex-shrink-0" />
                <span className="min-w-0 flex-1 leading-snug">
                  Chevauche <strong style={primary}>{clash.title}</strong> ({clash.startTime}–{minutesToTime(timeToMinutes(clash.startTime!) + clash.durationMinutes)})
                </span>
                {placeAfter && (
                  <button type="button" onClick={() => set({ startTime: placeAfter })} className="ml-auto min-h-9 flex-shrink-0 rounded-full px-3 font-semibold" style={{ backgroundColor: `${color}40`, color: 'var(--text-primary)' }}>
                    Placer après ({placeAfter})
                  </button>
                )}
              </div>
            )}
            <Row icon={Hourglass} label="Durée"><span className="pr-1 text-[16px] font-semibold" style={{ color: ink(color) }}>{formatDuration(draft.durationMinutes)}</span></Row>
            <div className="px-4 pb-4">
              <div className="grid grid-cols-6 gap-1.5">
                {DURATION_PRESETS.map(([label, value]) => <Chip key={value} on={draft.durationMinutes === value} color={color} onClick={() => setDuration(value)} className="!px-0">{label}</Chip>)}
              </div>
              <ExactDuration minutes={draft.durationMinutes} accent={color} onChange={setDuration} />
              {suggestion && (
                <button type="button" onClick={() => { setDuration(suggestion.minutes); onSuggestion(); }} className="mt-2 w-full rounded-2xl px-3 py-2.5 text-left text-xs leading-snug" style={{ backgroundColor: `${color}18`, color: 'var(--text-primary)' }}>
                  En mode Focus, tes tâches prennent en moyenne <strong>{suggestion.ratio}</strong> du temps prévu. Prévoir plutôt <strong style={{ color: ink(color) }}>{formatDuration(suggestion.minutes)}</strong> ?
                </button>
              )}
            </div>
            {draft.startTime && (
              <Row icon={Lock} label="Horaire fixe" hint="Ne se décale pas si une tâche d'avant déborde">
                <Switch label="Horaire fixe" color={color} on={!!draft.fixedTime} onChange={() => set({ fixedTime: !draft.fixedTime })} />
              </Row>
            )}
          </>
        )}
      </Card>

      {/* Options : repliées, leur valeur se lit à droite */}
      <Card title="Options">
        <Fold first icon={Repeat} label="Récurrence" value={draft.recurrence === 'none' ? 'Aucune' : recurrenceLabel(draft)}>
          <div className="flex flex-wrap gap-2">
            {RECURRENCE_OPTIONS.map(o => <Chip key={o.value} on={rec === o.value} color={color} onClick={() => chooseRec(o.value)}>{o.label}</Chip>)}
          </div>
          {(rec === 'custom' || rec === 'daily') && (
            <>
              <div className="mt-3 flex justify-between gap-1.5">
                {WEEK_DAYS.map(d => {
                  const on = days?.includes(d.value) ?? false;
                  return (
                    <button key={d.value} type="button" onClick={() => toggleDay(d.value)} aria-pressed={on} aria-label={DAY_NAMES[d.value]} className="tap44 flex h-10 flex-1 items-center justify-center rounded-full text-sm font-bold"
                      style={{ backgroundColor: on ? color : 'var(--bg-card)', color: on ? onColor(color) : 'var(--text-secondary)' }}>{d.label}</button>
                  );
                })}
              </div>
              {!days?.length && <p className="mt-2 text-xs" style={muted}>Touche au moins un jour</p>}
            </>
          )}
          {rec !== 'none' && (
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between text-[16px]" style={primary}>Début
                <Pill type="date" label="Début de la récurrence" value={draft.date ?? ''} onChange={setStart} text={draft.date ? short(draft.date) : 'Choisir'} />
              </div>
              <div className="flex items-center gap-1.5 text-[16px]" style={primary}><span className="flex-1">Fin</span>
                <Pill type="date" label="Fin de la récurrence" value={draft.recurrenceEnd ?? ''} min={draft.date ?? undefined} text={draft.recurrenceEnd ? short(draft.recurrenceEnd) : 'Jamais'}
                  onChange={v => set({ recurrenceEnd: v ? (draft.date && v < draft.date ? draft.date : v) : undefined })} />
                {draft.recurrenceEnd && (
                  <button type="button" aria-label="Retirer la fin" onClick={() => set({ recurrenceEnd: undefined })} className="tap44 flex h-7 w-7 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-card)' }}><X size={14} style={muted} /></button>
                )}
              </div>
            </div>
          )}
        </Fold>
        <Fold icon={Bell} label="Rappels" value={alerts.length ? alerts.join(', ') : 'Aucun'}>
          <div className="flex flex-wrap gap-2">
            {ALERT_PRESETS.map(a => {
              const on = draft.alerts.includes(a.value);
              return <Chip key={a.value} on={on} color={color} onClick={() => set({ alerts: on ? draft.alerts.filter(x => x !== a.value) : [...draft.alerts, a.value] })}>{a.label}</Chip>;
            })}
          </div>
        </Fold>
        {settings.energyMonitorEnabled && (
          <Fold icon={Zap} label="Énergie" value={ENERGY_OPTIONS.find(o => o.value === draft.energyLevel)?.label ?? ''}>
            <div className="flex flex-wrap gap-2">
              {ENERGY_OPTIONS.map(o => (
                <Chip key={o.value} on={draft.energyLevel === o.value} color={color} onClick={() => set({ energyLevel: o.value })}>
                  <EnergyIcon level={o.value} size={13} mono={draft.energyLevel === o.value} /> {o.label}
                </Chip>
              ))}
            </div>
          </Fold>
        )}
        {/* Boîte : mettre la liste dans la file (même chose que glisser vers la droite) */}
        {draft.date === null && draft.recurrence === 'none' && draft.subtasks.length > 0 && (
          <Row icon={ListPlus} label="Dans la file" hint="Ses étapes passent dans le cockpit, une à la fois">
            <Switch label="Dans la file" color={color} on={!!draft.queued} onChange={() => set({ queued: !draft.queued })} />
          </Row>
        )}
      </Card>

      <Card title="Sous-tâches">
        {draft.subtasks.map((s, i) => (
          <div key={s.id} className="flex min-h-[52px] items-center gap-2 pl-3 pr-2" style={{ borderTop: i ? line : undefined }}>
            {/* Cocher / décocher une étape (faite = barrée) ; récurrentes : par occurrence, depuis l'agenda */}
            {draft.recurrence === 'none' && (
              <button type="button" aria-label={s.completed ? `Décocher ${s.title}` : `Cocher ${s.title}`} className="flex h-11 w-9 flex-shrink-0 items-center justify-center"
                onClick={() => set({ subtasks: draft.subtasks.map(x => (x.id === s.id ? { ...x, completed: !x.completed, doneAt: !x.completed ? Date.now() : undefined } : x)) })}>
                <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-2" style={{ borderColor: color, backgroundColor: s.completed ? color : 'transparent' }}>
                  {s.completed && <Check size={12} color={onColor(color)} strokeWidth={3} />}
                </span>
              </button>
            )}
            <input value={s.title} aria-label="Modifier la sous-tâche" className={field} style={{ color: s.completed ? 'var(--text-secondary)' : 'var(--text-primary)', textDecoration: s.completed ? 'line-through' : 'none' }}
              onChange={e => set({ subtasks: draft.subtasks.map(x => (x.id === s.id ? { ...x, title: e.target.value } : x)) })}
              onBlur={e => { if (!e.target.value.trim()) removeStep(s.id); }} />
            <button type="button" onClick={() => removeStep(s.id)} aria-label={`Supprimer l'étape ${s.title}`} className="flex h-11 w-11 flex-shrink-0 items-center justify-center"><Trash2 size={16} color="#F27979" /></button>
          </div>
        ))}
        <div className="flex min-h-[52px] items-center gap-3 pl-4 pr-2" style={{ borderTop: draft.subtasks.length ? line : undefined }}>
          <Plus size={18} className="flex-shrink-0" style={muted} />
          <input value={newStep} onChange={e => setNewStep(e.target.value)} onKeyDown={e => e.key === 'Enter' && addStep()} onBlur={addStep} enterKeyHint="next" placeholder="Ajouter une sous-tâche…" className={field} style={primary} />
          {newStep.trim() && <button type="button" onClick={addStep} aria-label="Ajouter l’étape" className="flex h-11 w-11 flex-shrink-0 items-center justify-center"><Check size={18} style={{ color: ink(color) }} /></button>}
        </div>
      </Card>

      <Card title="Détails">
        <label className="flex min-h-[52px] items-center gap-3 pl-4 pr-3">
          <MapPin size={18} className="flex-shrink-0" style={muted} />
          <input value={draft.location ?? ''} maxLength={MAX_LOCATION} onChange={e => set({ location: e.target.value })} aria-label="Lieu" placeholder="Lieu" className={field} style={primary} />
        </label>
        <label className="flex min-h-[52px] items-center gap-3 pl-4 pr-3" style={{ borderTop: line }}>
          <Link2 size={18} className="flex-shrink-0" style={muted} />
          <input value={draft.link ?? ''} maxLength={MAX_LINK} onChange={e => set({ link: e.target.value })} type="url" inputMode="url" autoCapitalize="none" autoCorrect="off" aria-label="Lien" placeholder="Lien (visio, billet, page web…)" className={field} style={primary} />
        </label>
        <label className="flex items-start gap-3 pl-4 pr-3" style={{ borderTop: line }}>
          <FileText size={18} className="mt-[17px] flex-shrink-0" style={muted} />
          <textarea value={draft.notes} onChange={e => set({ notes: e.target.value })} aria-label="Notes" placeholder="Notes" rows={3} className={`${field} resize-none`} style={primary} />
        </label>
      </Card>

      <motion.button type="button" whileTap={{ scale: 0.97 }} onClick={onSave} className="min-h-[52px] w-full rounded-full py-4 text-base font-bold" style={{ backgroundColor: color, color: onColor(color) }}>
        {draft.id ? 'Enregistrer' : draft.date === null ? 'Ajouter à la Boîte' : "Ajouter à l'agenda"}
      </motion.button>
    </div>
  );
}
