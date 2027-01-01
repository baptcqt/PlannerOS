// « Ajouter une activité » (bouton + de l'onglet Sport) : une séance faite sans Hevy ni Garmin,
// y compris un jour passé. Elle compte comme les autres : flamme, rattrapage, statistiques.
// Rangée dans le planning sport, donc synchronisée avec le code de synchro.
import { useEffect, useState } from 'react';
import { addDays, parseISO } from 'date-fns';
import { Trash2, ChevronDown } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useSportStore } from '@/sport/useSportStore';
import { useHaptics } from '@/hooks/useHaptics';
import { generateId, toLocalDateStr } from '@/lib/dateUtils';
import type { HevyWorkout } from '@/sport/hevy';
import { SPORT_TYPES, sportMeta, type SportType } from '@/sport/icons';
import { BottomSheet } from './BottomSheet';
import { PhotoPicker } from './PhotoPicker';
import { openPast } from '@/sport/gym/actions';
import { dayRoutine, useGym } from '@/sport/gym/store';
import { isGymType } from '@/sport/gym/types';
import { RoutineChips } from './gym/RoutineChips';
import { Big, TextButton } from './gym/ui';

const DURATIONS = [20, 30, 45, 60, 90, 120];
/** Sports où la distance a un sens */
const WITH_DISTANCE: SportType[] = ['run', 'bike', 'swim', 'hike'];
/** Type « Garmin » équivalent : les statistiques (km courus…) le reconnaissent */
const GARMIN_TYPE: Partial<Record<SportType, string>> = { run: 'running', bike: 'cycling', swim: 'swimming', hike: 'hiking' };

const pad = (n: number) => String(n).padStart(2, '0');

export function ActivitySheet() {
  const form = useSportStore(s => s.activityForm);
  const close = useSportStore(s => s.closeActivityForm);
  const saveManual = useSportStore(s => s.saveManual);
  const deleteManual = useSportStore(s => s.deleteManual);
  const days = useSportStore(s => s.plan.days);
  const { accentColor: accent, syncCode } = useAppStore(s => s.settings);
  const { vibrateSuccess, vibrateLight } = useHaptics();

  const [type, setType] = useState<SportType>('street');
  const [date, setDate] = useState(toLocalDateStr());
  const [time, setTime] = useState('18:00');
  const [minutes, setMinutes] = useState(60);
  const [km, setKm] = useState('');
  const [kcal, setKcal] = useState('');
  const [note, setNote] = useState('');
  /** Titre libre ; vide = nom du sport */
  const [title, setTitle] = useState('');
  /** Photos (références « photo:<id> ») : elles apparaissent dans les Souvenirs */
  const [photos, setPhotos] = useState<string[]>([]);
  /** Salle ou Street workout, nouvelle séance : sa routine (null : séance libre) */
  const [rt, setRt] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // À l'ouverture : l'activité à modifier, sinon le sport prévu aujourd'hui et l'heure actuelle
  useEffect(() => {
    if (!form) return;
    setConfirmDelete(false);
    setMore(false);
    const w = form.w;
    if (w) {
      const s = parseISO(w.start_time);
      setType(w.manual?.type ?? 'other');
      setDate(toLocalDateStr(s));
      setTime(`${pad(s.getHours())}:${pad(s.getMinutes())}`);
      setMinutes(Math.max(5, Math.round((Date.parse(w.end_time) - Date.parse(w.start_time)) / 60_000)));
      setKm(w.garmin?.distance ? String(Math.round(w.garmin.distance / 10) / 100).replace('.', ',') : '');
      setKcal(w.garmin?.calories ? String(w.garmin.calories) : '');
      setNote(w.description ?? '');
      setTitle(w.title !== sportMeta(w.manual?.type).title ? w.title : '');
      setPhotos((w.media ?? []).map(m => m.url));
      setMore(!!(w.description || w.media?.length || w.garmin?.calories || w.title !== sportMeta(w.manual?.type).title));
    } else {
      const now = new Date();
      const planned = days[String(now.getDay())] ?? 'street';
      setType(planned);
      setRt(isGymType(planned) ? dayRoutine(useGym.getState().items, now.getDay())?.id ?? null : null);
      setDate(toLocalDateStr());
      // Par défaut : une séance qui vient de finir (début = maintenant − 1 h, au quart d'heure)
      const start = Math.max(0, Math.floor((now.getHours() * 60 + now.getMinutes() - 60) / 15) * 15);
      setTime(`${pad(Math.floor(start / 60))}:${pad(start % 60)}`);
      setMinutes(60);
      setKm(''); setKcal(''); setNote(''); setTitle(''); setPhotos([]);
    }
  }, [form]); // eslint-disable-line react-hooks/exhaustive-deps

  const gym = !form?.w && isGymType(type);
  const today = toLocalDateStr();
  const yesterday = toLocalDateStr(addDays(new Date(), -1));
  const meta = sportMeta(type);
  const distM = WITH_DISTANCE.includes(type) ? Math.round(parseFloat(km.replace(',', '.')) * 1000) || 0 : 0;
  const cal = parseInt(kcal, 10) || 0;
  const startMs = new Date(`${date}T${time || '12:00'}:00`).getTime();
  const future = startMs > Date.now();
  // Heure de fin : déduite de la durée, et inversement (une fin avant le début = le lendemain)
  const startMin = time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : 0;
  const endMin = (startMin + minutes) % 1440;
  const endTime = `${pad(Math.floor(endMin / 60))}:${pad(endMin % 60)}`;
  const setEnd = (v: string) => {
    if (!v) return;
    const e = Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
    setMinutes(Math.max(5, (e - startMin + 1440) % 1440 || 1440));
  };

  const save = () => {
    if (future || !form) return;
    const start = new Date(startMs);
    const end = new Date(startMs + minutes * 60_000);
    const w: HevyWorkout = {
      id: form.w?.id ?? `m-${generateId()}`,
      title: title.trim() || meta.title,
      description: note.trim() || null,
      start_time: start.toISOString(),
      end_time: end.toISOString(),
      updated_at: new Date().toISOString(),
      exercises: [],
      manual: { type },
      ...(photos.length ? { media: photos.map(url => ({ type: 'image', url })) } : {}),
      ...(distM || cal ? {
        garmin: {
          type: GARMIN_TYPE[type] ?? 'other', distance: distM || null, duration: minutes * 60, movingDuration: null,
          avgHr: null, maxHr: null, calories: cal || null, elevationGain: null, avgSpeed: distM ? distM / (minutes * 60) : null,
        },
      } : {}),
    };
    saveManual(w, syncCode || null);
    vibrateSuccess();
    close();
  };

  /** Noter les séries : la page de séance, avec ce qui est déjà rempli ici */
  const log = () => {
    if (future || !isGymType(type)) return;
    close();
    openPast({
      type, rt, start: new Date(startMs).toISOString(), end: new Date(startMs + minutes * 60_000).toISOString(),
      title: title.trim() || undefined, note: note.trim() || undefined, kcal: cal || undefined, media: photos.length ? photos.map(url => ({ type: 'image', url })) : undefined,
    });
  };

  const remove = () => {
    if (!form?.w) return;
    if (!confirmDelete) { setConfirmDelete(true); vibrateLight(); return; }
    deleteManual(form.w.id, syncCode || null);
    close();
  };

  const chip = (active: boolean) => ({
    backgroundColor: active ? accent : 'var(--bg-secondary)',
    color: active ? 'var(--on-accent)' : 'var(--text-primary)',
  });
  const label = 'mb-2 block px-1 text-[14px] font-semibold';
  const grey = { color: 'var(--text-secondary)' }, soft = { backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)' };
  // 16 px au moins : en dessous, l'iPhone zoome dans la page. appearance-none : ses champs date et heure débordaient de leur colonne
  const field = 'block h-12 w-full min-w-0 appearance-none rounded-xl px-3 text-[16px] font-medium outline-none';

  return (
    <BottomSheet open={!!form} onClose={close} z={60} scroll={false} header={
      <h2 className="px-5 pb-3 text-[22px] font-bold" style={{ color: 'var(--text-primary)' }}>{form?.w ? "Modifier l'activité" : 'Ajouter une activité'}</h2>
    }>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-hidden scroll-touch px-5 pb-5 pt-1">
        <div className="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-1.5" role="group" aria-label="Sport">
          {SPORT_TYPES.map(t => (
            <button key={t.id} type="button" onClick={() => { vibrateLight(); setType(t.id); }} aria-pressed={type === t.id} aria-label={t.label}
              className="flex h-[66px] flex-col items-center justify-center gap-1.5 rounded-2xl" style={chip(type === t.id)}>
              <t.Icon size={22} color={type === t.id ? 'var(--on-accent)' : 'var(--accent-ink)'} />
              <span className="max-w-full truncate px-0.5 text-[12px] font-semibold leading-none">{t.id === 'street' ? 'Street' : t.label}</span>
            </button>
          ))}
        </div>

        {gym && (
          <div>
            <h4 className={label} style={grey}>Routine</h4>
            <RoutineChips free value={rt} onPick={setRt} z={65} />
          </div>
        )}

        <div>
          <h4 className={label} style={grey}>Quand</h4>
          <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-2">
            {[[today, "Aujourd'hui"], [yesterday, 'Hier']].map(([d, l]) => (
              <button key={d} type="button" onClick={() => setDate(d)} aria-pressed={date === d} className="h-12 rounded-xl px-3.5 text-[15px] font-semibold" style={chip(date === d)}>{l}</button>
            ))}
            <label className="flex h-12 min-w-0 items-center overflow-hidden rounded-xl" style={soft}>
              <input type="date" value={date} max={today} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Date" className="h-full min-w-0 flex-1 appearance-none bg-transparent px-2 text-center text-[16px] font-semibold outline-none" />
            </label>
          </div>
          <div className="mt-2 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
            {([['Début', time, setTime, 'Heure de début'], ['Fin', endTime, setEnd, 'Heure de fin']] as [string, string, (v: string) => void, string][]).map(([l, v, on, name]) => (
              <label key={l} className="flex h-12 min-w-0 items-center overflow-hidden rounded-xl pl-3" style={soft}>
                <span className="flex-shrink-0 text-[15px]" style={grey}>{l}</span>
                <input type="time" value={v} onChange={e => on(e.target.value)} aria-label={name} className="h-full min-w-0 flex-1 appearance-none bg-transparent px-3 text-right text-[16px] font-semibold tabular-nums outline-none" />
              </label>
            ))}
          </div>
          {!gym && (
            <div className="mt-2 grid grid-cols-[repeat(6,minmax(0,1fr))] gap-1.5" role="group" aria-label="Durée">
              {DURATIONS.map(m => (
                <button key={m} type="button" onClick={() => setMinutes(m)} aria-pressed={minutes === m} className="h-11 rounded-xl text-[13px] font-semibold" style={chip(minutes === m)}>
                  {m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60}` : `${m / 60} h`}
                </button>
              ))}
            </div>
          )}
          {future && <p className="mt-2 px-1 text-[13px]" role="status" style={{ color: 'var(--danger-ink)' }}>Cette heure est dans le futur : pour une séance à venir, planifie-la dans l'agenda.</p>}
        </div>

        {WITH_DISTANCE.includes(type) && (
          <label className="flex h-12 items-center rounded-xl pl-3" style={soft}>
            <span className="flex-shrink-0 text-[15px]" style={grey}>Distance</span>
            <input inputMode="decimal" value={km} onChange={e => setKm(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Facultatif" aria-label="Distance en km"
              className="h-full min-w-0 flex-1 bg-transparent px-2 text-right text-[16px] font-semibold outline-none" />
            <span className="pr-3 text-[15px]" style={grey}>km</span>
          </label>
        )}

        <div>
          <button type="button" aria-expanded={more} onClick={() => { vibrateLight(); setMore(m => !m); }} className="flex min-h-[44px] w-full items-center justify-center gap-1.5 text-[15px] font-semibold" style={{ color: 'var(--accent-ink)' }}>
            {more ? 'Moins de détails' : 'Plus de détails'}<ChevronDown size={17} className="transition-transform" style={{ transform: more ? 'rotate(180deg)' : 'none' }} aria-hidden />
          </button>
          {more && (
            <div className="space-y-4 pt-2">
              <label className="block"><span className={label} style={grey}>Titre</span>
                <input value={title} onChange={e => setTitle(e.target.value)} placeholder={meta.title} aria-label="Titre" className={field} style={soft} /></label>
              <label className="block"><span className={label} style={grey}>Calories</span>
                <input inputMode="numeric" value={kcal} onChange={e => setKcal(e.target.value.replace(/\D/g, ''))} placeholder="Facultatif" className={field} style={soft} /></label>
              <label className="block"><span className={label} style={grey}>Note</span>
                <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Comment tu t'es senti…" className="block w-full resize-none rounded-xl px-3 py-3 text-[16px] outline-none" style={soft} /></label>
              <div>
                <span className={label} style={grey}>Photos</span>
                <PhotoPicker photos={photos} onAdd={r => setPhotos(p => [...p, r])} onRemove={r => setPhotos(p => p.filter(x => x !== r))} />
              </div>
            </div>
          )}
        </div>

        {form?.w && (
          <button type="button" onClick={remove} className="flex min-h-[48px] w-full items-center justify-center gap-2 text-[16px] font-semibold" style={{ color: 'var(--danger-ink)' }}>
            <Trash2 size={17} /> {confirmDelete ? 'Toucher encore pour supprimer' : "Supprimer l'activité"}
          </button>
        )}
      </div>
      <div className="flex-shrink-0 px-5 pb-safe"><div className="pb-3 pt-2">
        {gym ? <><Big disabled={future} onClick={log}>Noter les séries</Big>{!future && <TextButton onClick={save}>Ajouter sans les séries</TextButton>}</>
          : <Big disabled={future} onClick={save}>{form?.w ? 'Enregistrer' : "Ajouter l'activité"}</Big>}
      </div></div>
    </BottomSheet>
  );
}
