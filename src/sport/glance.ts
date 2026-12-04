// Tuiles « coup d'œil » de l'onglet Sport : 30 tuiles, rangées en 4 catégories.
// Chaque tuile dit sur quelle période elle porte (semaine affichée, mois, moyenne par nuit…).
import { parseISO } from 'date-fns';
import {
  Activity, AudioWaveform, BatteryMedium, BedDouble, Brain, CalendarCheck, CalendarDays, CalendarRange, Clock, Dumbbell,
  Flame, Footprints, Gauge, Heart, HeartPulse, History, Layers, Moon, Mountain, Repeat, Route, Scale, Target, Timer,
  TrendingUp, Trophy, Weight, Wind, Zap, type LucideIcon,
} from 'lucide-react';
import { formatMinutes, workoutDate, workoutStats, type HealthDay, type HevyWorkout } from './hevy';
import { flameRecord } from './plan';

export interface GlanceCtx {
  plan?: import('./plan').SportPlan;
  /** Activités de la semaine affichée (une par activité, même regroupées) */
  week: HevyWorkout[];
  all: HevyWorkout[];
  /** Séances faites (un regroupement compte pour une) et prévues, semaine affichée */
  sessionsDone: number;
  plannedCount: number;
  /** Séances (regroupées) depuis le début */
  unitsAll: HevyWorkout[];
  today: string;
  dates: string[];
  health: Record<string, HealthDay>;
  regularity: number | null;
}

export type GlanceGroup = 'general' | 'strength' | 'run' | 'recovery';
export const GROUPS: { id: GlanceGroup; label: string; color: string }[] = [
  { id: 'general', label: 'Général', color: '#0A84FF' },
  { id: 'strength', label: 'Street workout et salle', color: '#FF9F0A' },
  { id: 'run', label: 'Course', color: '#30D158' },
  { id: 'recovery', label: 'Sommeil et récupération', color: '#BF5AF2' },
];
export const groupColor = (g: GlanceGroup) => GROUPS.find(x => x.id === g)!.color;

export interface GlanceTile {
  id: string; label: string; period: string; group: GlanceGroup; Icon: LucideIcon;
  value: (c: GlanceCtx) => string;
}

const NONE = '—';
const fr1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('fr-FR');
const sum = (list: HevyWorkout[], f: (s: ReturnType<typeof workoutStats>) => number) =>
  list.reduce((acc, w) => acc + f(workoutStats(w)), 0);
const garminOf = (w: HevyWorkout) => w.garmin ?? w.watch;
const isRun = (w: HevyWorkout) => !!w.garmin && /run|trail|treadmill/.test(w.garmin.type);
const strength = (list: HevyWorkout[]) => list.filter(w => !w.garmin);
const runs = (list: HevyWorkout[]) => list.filter(isRun);
const km = (list: HevyWorkout[]) => list.reduce((a, w) => a + (w.garmin?.distance ?? 0), 0) / 1000;
const month = (c: GlanceCtx) => c.today.slice(0, 7);

function healthAvg(c: GlanceCtx, f: (h: HealthDay) => number | undefined) {
  const vals = c.dates.filter(d => d <= c.today).map(d => c.health[d] && f(c.health[d])).filter((v): v is number => typeof v === 'number' && v > 0);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
function healthLast(c: GlanceCtx, f: (h: HealthDay) => number | undefined) {
  const d = Object.keys(c.health).sort().reverse().find(k => k <= c.today && (f(c.health[k]) ?? 0) > 0);
  return d ? f(c.health[d])! : null;
}
const hm = (sec: number) => `${Math.floor(sec / 3600)} h ${String(Math.round((sec % 3600) / 60)).padStart(2, '0')}`;

export const GLANCE_TILES: GlanceTile[] = [
  // ---- Général ----
  { id: 'sessionsWeek', group: 'general', Icon: CalendarCheck, label: 'Séances', period: 'fait/prévu · sem.',
    value: c => (c.plannedCount ? `${c.sessionsDone}/${c.plannedCount}` : String(c.sessionsDone)) },
  { id: 'durationWeek', group: 'general', Icon: Timer, label: 'Temps actif', period: 'semaine', value: c => formatMinutes(sum(c.week, s => s.minutes)) },
  { id: 'regularity', group: 'general', Icon: Target, label: 'Régularité', period: '4 dernières semaines',
    value: c => (c.regularity === null ? NONE : `${Math.round(c.regularity * 100)} %`) },
  { id: 'activeDays', group: 'general', Icon: CalendarDays, label: 'Jours actifs', period: 'semaine', value: c => `${new Set(c.week.map(workoutDate)).size}/7` },
  { id: 'sessionsMonth', group: 'general', Icon: CalendarRange, label: 'Séances', period: 'mois en cours', value: c => String(c.unitsAll.filter(w => workoutDate(w).startsWith(month(c))).length) },
  { id: 'sessionsTotal', group: 'general', Icon: History, label: 'Séances', period: 'depuis le début', value: c => String(c.unitsAll.length) },
  { id: 'bestFlame', group: 'general', Icon: Flame, label: 'Flamme max', period: "semaines d'affilée", value: c => String(c.plan ? flameRecord(c.plan, c.unitsAll, c.today) : 0) },
  { id: 'lastSession', group: 'general', Icon: Clock, label: 'Dernière', period: 'séance', value: c => {
    const last = [...c.all].sort((a, b) => b.start_time.localeCompare(a.start_time))[0];
    if (!last) return NONE;
    const days = Math.round((parseISO(c.today).getTime() - parseISO(workoutDate(last)).getTime()) / 86_400_000);
    return days <= 0 ? "Aujourd'hui" : days === 1 ? 'Hier' : `${days} jours`;
  } },
  { id: 'loadWeek', group: 'general', Icon: TrendingUp, label: 'Charge', period: "d'entraînement · sem.", value: c => {
    const l = c.week.reduce((a, w) => a + (garminOf(w)?.trainingLoad ?? 0), 0);
    return l ? String(Math.round(l)) : NONE;
  } },
  { id: 'caloriesWeek', group: 'general', Icon: Zap, label: 'Calories', period: 'sport · semaine', value: c => {
    const k = c.week.reduce((a, w) => a + (garminOf(w)?.calories ?? 0), 0);
    return k ? `${Math.round(k).toLocaleString('fr-FR')} kcal` : NONE;
  } },
  { id: 'steps', group: 'general', Icon: Footprints, label: 'Pas', period: 'moyenne par jour', value: c => { const v = healthAvg(c, h => h.steps); return v ? Math.round(v).toLocaleString('fr-FR') : NONE; } },
  { id: 'vo2max', group: 'general', Icon: Wind, label: 'VO2 max', period: 'dernière mesure', value: c => { const v = healthLast(c, h => h.vo2max); return v ? fr1(v) : NONE; } },
  { id: 'weight', group: 'general', Icon: Scale, label: 'Poids', period: 'dernière pesée', value: c => { const v = healthLast(c, h => h.weightKg); return v ? `${fr1(v)} kg` : NONE; } },
  // ---- Street workout et salle ----
  { id: 'strengthCount', group: 'strength', Icon: Dumbbell, label: 'Muscu', period: 'séances · semaine', value: c => String(strength(c.week).length) },
  { id: 'setsWeek', group: 'strength', Icon: Layers, label: 'Séries', period: 'semaine', value: c => String(sum(strength(c.week), s => s.sets)) },
  { id: 'repsWeek', group: 'strength', Icon: Repeat, label: 'Répétitions', period: 'semaine', value: c => sum(strength(c.week), s => s.reps).toLocaleString('fr-FR') },
  { id: 'volumeWeek', group: 'strength', Icon: Weight, label: 'Volume', period: 'kg soulevés · sem.', value: c => {
    const v = sum(strength(c.week), s => s.volume);
    return v ? `${v.toLocaleString('fr-FR')} kg` : NONE;
  } },
  { id: 'strengthHr', group: 'strength', Icon: HeartPulse, label: 'FC en séance', period: 'moyenne · semaine', value: c => {
    const hr = strength(c.week).map(w => w.watch?.avgHr).filter((v): v is number => !!v);
    return hr.length ? `${Math.round(hr.reduce((a, b) => a + b, 0) / hr.length)} bpm` : NONE;
  } },
  // ---- Course ----
  { id: 'runKmWeek', group: 'run', Icon: Route, label: 'Km courus', period: 'semaine', value: c => `${fr1(km(runs(c.week)))} km` },
  { id: 'runKmMonth', group: 'run', Icon: CalendarRange, label: 'Km courus', period: 'mois en cours', value: c => `${fr1(km(runs(c.all.filter(w => workoutDate(w).startsWith(month(c))))))} km` },
  { id: 'runCountWeek', group: 'run', Icon: Activity, label: 'Sorties', period: 'semaine', value: c => String(runs(c.week).length) },
  { id: 'paceWeek', group: 'run', Icon: Gauge, label: 'Allure', period: 'moyenne · semaine', value: c => {
    const r = runs(c.week);
    const dist = km(r);
    const sec = r.reduce((a, w) => a + (w.garmin?.duration ?? 0), 0);
    if (!dist) return NONE;
    const p = sec / dist;
    return `${Math.floor(p / 60)}:${String(Math.round(p % 60)).padStart(2, '0')} /km`;
  } },
  { id: 'longestRun', group: 'run', Icon: Trophy, label: 'Sortie max', period: 'depuis le début', value: c => {
    const m = Math.max(0, ...runs(c.all).map(w => w.garmin?.distance ?? 0));
    return m ? `${fr1(m / 1000)} km` : NONE;
  } },
  { id: 'elevationWeek', group: 'run', Icon: Mountain, label: 'Dénivelé +', period: 'semaine', value: c => `${Math.round(runs(c.week).reduce((a, w) => a + (w.garmin?.elevationGain ?? 0), 0))} m` },
  // ---- Sommeil et récupération ----
  { id: 'sleepAvg', group: 'recovery', Icon: Moon, label: 'Sommeil', period: 'moyenne par nuit', value: c => { const v = healthAvg(c, h => h.sleepSec); return v ? hm(v) : NONE; } },
  { id: 'sleepScore', group: 'recovery', Icon: BedDouble, label: 'Sommeil', period: 'score moyen · sem.', value: c => { const v = healthAvg(c, h => h.sleepScore); return v ? String(Math.round(v)) : NONE; } },
  { id: 'hrv', group: 'recovery', Icon: AudioWaveform, label: 'VFC', period: 'moyenne par nuit', value: c => { const v = healthAvg(c, h => h.hrv); return v ? `${Math.round(v)} ms` : NONE; } },
  { id: 'restingHr', group: 'recovery', Icon: Heart, label: 'FC au repos', period: 'moyenne · semaine', value: c => { const v = healthAvg(c, h => h.restingHr); return v ? `${Math.round(v)} bpm` : NONE; } },
  { id: 'bodyBattery', group: 'recovery', Icon: BatteryMedium, label: 'Body Battery', period: 'max moyen par jour', value: c => { const v = healthAvg(c, h => h.bodyBattery); return v ? String(Math.round(v)) : NONE; } },
  { id: 'stress', group: 'recovery', Icon: Brain, label: 'Stress', period: 'moyenne par jour', value: c => { const v = healthAvg(c, h => h.stress); return v ? String(Math.round(v)) : NONE; } },
];

export const tileById = (id: string) => GLANCE_TILES.find(t => t.id === id);

/** Anciennes tuiles → nouvelles (mise à jour des réglages enregistrés) */
export const LEGACY_TILES: Record<string, string> = {
  sets: 'setsWeek', reps: 'repsWeek', volume: 'volumeWeek', activeDays: 'activeDays', regularity: 'regularity',
  month: 'sessionsMonth', total: 'sessionsTotal', lastSession: 'lastSession', bestFlame: 'bestFlame', sessionHr: 'strengthHr',
  trainingLoad: 'loadWeek', runKm: 'runKmWeek', runKmMonth: 'runKmMonth', runCount: 'runCountWeek', runPace: 'paceWeek',
  longestRun: 'longestRun', elevation: 'elevationWeek', calories: 'caloriesWeek', sleep: 'sleepAvg', sleepScore: 'sleepScore',
  hrv: 'hrv', restingHr: 'restingHr', bodyBattery: 'bodyBattery', stress: 'stress', steps: 'steps', vo2max: 'vo2max', weight: 'weight',
};
