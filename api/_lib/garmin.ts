// Intégration Garmin Connect (API personnelle) : la clé personnelle sert à obtenir un jeton
// valable 24 h ; on va chercher les activités (pas de notification de la part de Garmin).
import { getStore } from './store.js';
import type { HevyWorkout } from './hevy.js';

const BASE = process.env.GARMIN_API_BASE ?? 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';

interface GarminAccount { apiKey: string; token: string | null; tokenExp: number; since: string; connectedAt: number; healthAt?: number; schema?: number; /** Jour le plus ancien déjà lu pour la santé (remontée progressive) */ healthBack?: string; /** Nom Garmin (pour le détail des nuits) */ displayName?: string; /** Chemin du détail des nuits qui a marché */ sleepRoute?: number; /** Version de la lecture santé : une version plus récente relit tout de suite */ healthSchema?: number }
/** Version du format des activités : une version plus récente relit toute l'année */
const SCHEMA = 2;

const k = {
  account: (space: string) => `planneros:garmin:acct:${space}`,
  workouts: (space: string) => `planneros:garmin:w:${space}`,
  watch: (space: string) => `planneros:garmin:x:${space}`,
  health: (space: string) => `planneros:garmin:h:${space}`,
  report: (space: string) => `planneros:garmin:r:${space}`,
};
const HEALTH_EVERY_MS = 60 * 60_000;
/** 2 : heures de coucher / lever au format de l'API personnelle (texte GMT) */
const HEALTH_SCHEMA = 2;

export class GarminError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

/** Renforcement musculaire : déjà suivi dans Hevy, on ne le double pas */
const SKIPPED = /strength|indoor_cardio|hiit|breathwork|meditation/;

async function getToken(acct: GarminAccount): Promise<GarminAccount> {
  if (acct.token && acct.tokenExp > Date.now()) return acct;
  const res = await fetch(`${BASE}${TOKEN_PATH}`, {
    method: 'POST',
    headers: { Authorization: `ApiKey ${acct.apiKey}`, Accept: '*/*' },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401 || res.status === 403) throw new GarminError('Clé Garmin refusée ou expirée : crée-en une nouvelle.', 401);
  if (!res.ok) throw new GarminError(`Garmin (jeton) a répondu ${res.status}`);
  // Réponse : le jeton (JWT) en texte brut ; sa date d'expiration est dans le champ « exp »
  const token = (await res.text()).trim().replace(/^"|"$/g, '');
  if (!token) throw new GarminError('Garmin n\'a pas renvoyé de jeton');
  let expMs = Date.now() + 23 * 3600_000;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp?: number };
    if (payload.exp) expMs = payload.exp * 1000;
  } catch { /* pas un JWT lisible : 23 h par défaut */ }
  // Renouvelé une heure avant l'expiration, comme le client officiel de Garmin
  return { ...acct, token, tokenExp: expMs - 3600_000 };
}

async function garmin<T>(acct: GarminAccount, path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${acct.token}`, accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401 || res.status === 403) throw new GarminError('Accès Garmin refusé', 401);
  if (!res.ok) throw new GarminError(`Garmin a répondu ${res.status} sur ${path.split('?')[0]}`);
  // Certaines routes répondent 204 / vide quand il n'y a rien ce jour-là
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

type GarminActivity = Record<string, unknown> & {
  activityId: number; activityName?: string; startTimeGMT?: string; beginTimestamp?: number;
  duration?: number; elapsedDuration?: number; movingDuration?: number; distance?: number;
  activityType?: { typeKey?: string }; description?: string | null;
};

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Résumé utile d'une activité (cardio, zones, effet d'entraînement…) */
function summarize(a: GarminActivity) {
  const zones = [1, 2, 3, 4, 5].map(i => num(a[`hrTimeInZone_${i}`]) ?? 0);
  return {
    type: a.activityType?.typeKey ?? 'other',
    distance: num(a.distance), duration: a.duration ?? a.elapsedDuration ?? 0, movingDuration: num(a.movingDuration),
    location: typeof a.locationName === 'string' && a.locationName ? a.locationName : null,
    avgHr: num(a.averageHR), maxHr: num(a.maxHR), calories: num(a.calories),
    elevationGain: num(a.elevationGain), avgSpeed: num(a.averageSpeed),
    hrZones: zones.some(z => z > 0) ? zones : null,
    aerobicTE: num(a.aerobicTrainingEffect), anaerobicTE: num(a.anaerobicTrainingEffect),
    trainingLoad: num(a.activityTrainingLoad), bodyBattery: num(a.differenceBodyBattery),
    intensityMin: (num(a.moderateIntensityMinutes) ?? 0) + 2 * (num(a.vigorousIntensityMinutes) ?? 0) || null,
    avgCadence: num(a.averageRunningCadenceInStepsPerMinute), maxSpeed: num(a.maxSpeed),
    avgRespiration: num(a.avgRespirationRate),
  };
}

function toWorkout(a: GarminActivity): HevyWorkout | null {
  const startMs = a.beginTimestamp ?? (a.startTimeGMT ? Date.parse(`${a.startTimeGMT.replace(' ', 'T')}Z`) : NaN);
  if (!Number.isFinite(startMs)) return null;
  const g = summarize(a);
  // Garmin nomme les activités « Lieu Type » (« Marcq-en-Barœul Course à pied ») : on garde le type
  let title = (a.activityName || 'Activité Garmin').trim();
  if (g.location && title.toLowerCase().startsWith(g.location.toLowerCase()) && title.length > g.location.length + 1) {
    title = title.slice(g.location.length).replace(/^[\s\-–—·,]+/, '');
  }
  return {
    id: `g-${a.activityId}`,
    title,
    description: a.description ?? null,
    start_time: new Date(startMs).toISOString(),
    end_time: new Date(startMs + g.duration * 1000).toISOString(),
    updated_at: new Date().toISOString(),
    exercises: [],
    garmin: g,
  };
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Activités : course, vélo… = séances ; renfo/HIIT = données de montre pour les séances Hevy */
async function fetchActivities(acct: GarminAccount, from: Date) {
  const out: Record<string, HevyWorkout> = {};
  const watch: Record<string, HevyWorkout> = {};
  for (let start = 0; start < 500; start += 50) {
    const list = await garmin<GarminActivity[]>(acct,
      `/activitylist-service/activities/search/activities?start=${start}&limit=50&startDate=${day(from)}&endDate=${day(new Date(Date.now() + 86_400_000))}`);
    for (const a of Array.isArray(list) ? list : []) {
      const w = toWorkout(a);
      if (!w) continue;
      if (SKIPPED.test(w.garmin!.type)) watch[w.id] = w;
      else out[w.id] = w;
    }
    if (!Array.isArray(list) || list.length < 50) break;
  }
  return { out, watch };
}

// ---------- Santé du jour (sommeil, VFC, FC repos, pas…) ----------
export interface HealthDay {
  sleepSec?: number; sleepScore?: number; hrv?: number; restingHr?: number; steps?: number;
  stress?: number; bodyBattery?: number; vo2max?: number; weightKg?: number; intensityMin?: number; activeKcal?: number;
  // Détail de la nuit (rangée sur le jour du réveil, comme dans Garmin Connect)
  deepSec?: number; lightSec?: number; remSec?: number; awakeSec?: number;
  sleepStart?: number; sleepEnd?: number; respiration?: number; spo2?: number; sleepStress?: number; awakeCount?: number;
  /** Phases de la nuit : [début ms, fin ms, niveau] — 0 profond, 1 léger, 2 paradoxal, 3 éveil */
  stages?: [number, number, number][];
  // Journée
  totalKcal?: number; distanceM?: number; floors?: number; minHr?: number; maxHr?: number; bbLow?: number;
}

/** Champs numériques (tout sauf les phases) */
type NumKey = Exclude<keyof HealthDay, 'stages'>;

const DATE_KEYS = ['calendarDate', 'summaryDate', 'date', 'startDate', 'measurementDate'];
const isDay = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);

/** Valeur numérique trouvée dans un objet (en profondeur), d'après une liste de noms possibles */
function findNum(obj: unknown, names: string[], depth = 0): number | null {
  if (!obj || typeof obj !== 'object' || depth > 4) return null;
  const rec = obj as Record<string, unknown>;
  for (const n of names) {
    const path = n.split('.');
    let cur: unknown = rec;
    for (const k of path) cur = cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[k] : undefined;
    if (typeof cur === 'number' && Number.isFinite(cur)) return cur;
    // Heures (API personnelle officielle) : texte « 2026-12-21T22:41:00.0 » en GMT, sans fuseau → ms
    if (typeof cur === 'string' && /Timestamp/.test(n)) {
      const t = Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(cur) ? cur : `${cur}Z`);
      if (Number.isFinite(t)) return t;
    }
  }
  for (const v of Object.values(rec)) {
    if (v && typeof v === 'object') {
      const f = findNum(v, names, depth + 1);
      if (f !== null) return f;
    }
  }
  return null;
}

/** Découpe une réponse « plage de dates » en enregistrements par jour */
function byDay(json: unknown, out: Record<string, Record<string, unknown>[]> = {}, depth = 0) {
  if (!json || typeof json !== 'object' || depth > 5) return out;
  if (Array.isArray(json)) { json.forEach(x => byDay(x, out, depth + 1)); return out; }
  const rec = json as Record<string, unknown>;
  const dk = DATE_KEYS.find(k => isDay(rec[k]));
  if (dk) { const d = String(rec[dk]).slice(0, 10); (out[d] ??= []).push(rec); return out; }
  Object.values(rec).forEach(v => byDay(v, out, depth + 1));
  return out;
}

const HEALTH_SOURCES: { path: (a: string, b: string) => string; fields: Partial<Record<NumKey, string[]>> }[] = [
  { path: (a, b) => `/sleep-service/sleep/dailySleepSummariesByDate?startDate=${a}&endDate=${b}`,
    fields: { sleepSec: ['sleepTimeSeconds', 'sleepTimeInSeconds', 'totalSleepTimeInSeconds', 'totalSleepSeconds', 'durationInSeconds'],
      sleepScore: ['sleepScores.overall.value', 'overallSleepScore.value', 'sleepScore', 'overallScore', 'score'],
      deepSec: ['deepSleepSeconds'], lightSec: ['lightSleepSeconds'], remSec: ['remSleepSeconds'], awakeSec: ['awakeSleepSeconds'],
      // Heures de coucher / lever, si le résumé les donne (sinon : détail de la nuit plus bas)
      sleepStart: ['sleepStartTimestampGMT'], sleepEnd: ['sleepEndTimestampGMT'] } },
  { path: (a, b) => `/usersummary-service/v2/dailysummaries?startDate=${a}&endDate=${b}`,
    fields: { restingHr: ['restingHeartRate', 'restingHeartRateInBeatsPerMinute'], steps: ['totalSteps', 'steps'],
      stress: ['averageStressLevel', 'avgStressLevel'], bodyBattery: ['bodyBatteryHighestValue', 'bodyBatteryChargedValue'],
      intensityMin: ['intensityMinutes', 'vigorousIntensityMinutes'], activeKcal: ['activeKilocalories', 'activeKcal'],
      totalKcal: ['totalKilocalories'], distanceM: ['totalDistanceMeters'], floors: ['floorsAscended'],
      minHr: ['minHeartRate'], maxHr: ['maxHeartRate'], bbLow: ['bodyBatteryLowestValue'] } },
  { path: (a, b) => `/hrv-service/hrv/daily/${a}/${b}`, fields: { hrv: ['lastNightAvg', 'lastNight', 'weeklyAvg'] } },
  { path: (a, b) => `/metrics-service/metrics/maxmet/daily/${a}/${b}`, fields: { vo2max: ['generic.vo2MaxPreciseValue', 'generic.vo2MaxValue', 'vo2MaxPreciseValue', 'vo2MaxValue'] } },
  { path: (a, b) => `/weight-service/weight/range/${a}/${b}?includeAll=true`, fields: { weightKg: ['weight', 'weightInGrams'] } },
  { path: (a, b) => `/usersummary-service/stats/steps/daily/${a}/${b}`, fields: { steps: ['totalSteps', 'steps', 'value'] } },
  { path: (a, b) => `/usersummary-service/stats/stress/daily/${a}/${b}`, fields: { stress: ['values.overallStressLevel', 'overallStressLevel', 'averageStressLevel'] } },
  { path: (a, b) => `/wellness-service/wellness/bodyBattery/reports/daily?startDate=${a}&endDate=${b}`,
    fields: { bodyBattery: ['bodyBatteryHighestValue', 'highestValue', 'maxValue', 'charged'] } },
];

/** Sources « un jour à la fois », utilisées quand la plage n'a rien donné pour ce jour */
const DAY_SOURCES: { path: (d: string, who?: string) => string; alt?: ((d: string, who?: string) => string | null)[]; fields: Partial<Record<NumKey, string[]>>; stages?: boolean }[] = [
  // Détail d'une nuit : route officielle de l'API personnelle (GET /sleep-service/sleep/dailySleep?date=…).
  // Réponse « à plat » (sans dailySleepDTO), heures en texte date-heure GMT : sleepStartTimestampGMT / sleepEndTimestampGMT.
  // Les autres routes (celles de l'appli web) servent de secours si un jour la réponse change.
  { path: d => `/sleep-service/sleep/dailySleep?date=${d}`,
    alt: [
      d => `/sleep-service/sleep/dailySleepData?date=${d}&nonSleepBufferMinutes=60`,
      (d, who) => (who ? `/wellness-service/wellness/dailySleepData/${encodeURIComponent(who)}?date=${d}&nonSleepBufferMinutes=60` : null),
    ],
    fields: { sleepSec: ['dailySleepDTO.sleepTimeSeconds', 'sleepTimeSeconds'], sleepScore: ['dailySleepDTO.sleepScores.overall.value', 'sleepScores.overall.value'],
      deepSec: ['dailySleepDTO.deepSleepSeconds'], lightSec: ['dailySleepDTO.lightSleepSeconds'], remSec: ['dailySleepDTO.remSleepSeconds'],
      awakeSec: ['dailySleepDTO.awakeSleepSeconds'], sleepStart: ['sleepStartTimestampGMT', 'dailySleepDTO.sleepStartTimestampGMT'], sleepEnd: ['sleepEndTimestampGMT', 'dailySleepDTO.sleepEndTimestampGMT'],
      respiration: ['dailySleepDTO.averageRespirationValue'], spo2: ['dailySleepDTO.averageSpO2Value'],
      sleepStress: ['dailySleepDTO.avgSleepStress'], awakeCount: ['dailySleepDTO.awakeCount'], hrv: ['avgOvernightHrv'], restingHr: ['restingHeartRate'] },
    stages: true },
  { path: d => `/wellness-service/wellness/dailyHeartRate?date=${d}`, fields: { restingHr: ['restingHeartRate'] } },
];

/** Phases de la nuit (sleepLevels de Garmin) */
function parseStages(json: unknown): [number, number, number][] | undefined {
  const levels = (json as { sleepLevels?: { startGMT?: string; endGMT?: string; activityLevel?: number }[] })?.sleepLevels;
  if (!Array.isArray(levels)) return undefined;
  const ms = (v?: string) => (v ? Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`) : NaN);
  const out = levels.map(l => [ms(l.startGMT), ms(l.endGMT), Math.round(l.activityLevel ?? -1)] as [number, number, number])
    .filter(([a, b, lv]) => Number.isFinite(a) && Number.isFinite(b) && b > a && lv >= 0 && lv <= 3);
  return out.length ? out.slice(0, 200) : undefined;
}

const DAY_MS = 86_400_000;
/** Remontée de l'historique : jusqu'à un an, 14 jours de plus à chaque relecture */
const HISTORY_DAYS = 365;
const BACKFILL_DAYS = 14;

async function fetchHealth(acct: GarminAccount, known: Record<string, HealthDay> = {}) {
  // Fenêtres de 7 jours (certaines plages de Garmin sont limitées) : les 14 derniers jours,
  // puis 14 jours plus anciens que tout ce qui a déjà été lu
  const recent: [number, number][] = [[13, 7], [6, 0]];
  const backFrom = acct.healthBack ? Math.round((Date.now() - Date.parse(acct.healthBack)) / DAY_MS) : 14;
  const back: [number, number][] = backFrom < HISTORY_DAYS
    ? [[backFrom + 6, backFrom], [backFrom + 13, backFrom + 7]].filter(([a]) => a <= HISTORY_DAYS + 7) as [number, number][]
    : [];
  const windows = [...recent, ...back].map(([a, b]) => [day(new Date(Date.now() - a * DAY_MS)), day(new Date(Date.now() - b * DAY_MS))]);
  const oldest = back.length ? windows[windows.length - 1][0] : acct.healthBack;
  const days: Record<string, HealthDay> = {};
  const report: Record<string, string> = {};
  await Promise.all(HEALTH_SOURCES.map(async src => {
    const name = src.path('', '').split('?')[0].split('/').slice(1, 4).filter(Boolean).join('/');
    try {
      const parts = await Promise.all(windows.map(([from, to]) => garmin<unknown>(acct, src.path(from, to))));
      const grouped: Record<string, Record<string, unknown>[]> = {};
      for (const json of parts) byDay(json, grouped);
      let found = 0;
      for (const [d, recs] of Object.entries(grouped)) {
        for (const [field, names] of Object.entries(src.fields) as [NumKey, string[]][]) {
          for (const r of recs) {
            let v = findNum(r, names);
            if (v === null) continue;
            if (field === 'weightKg' && v > 1000) v = v / 1000; // Garmin compte en grammes
            (days[d] ??= {})[field] = v;
            found++;
            break;
          }
        }
      }
      // Pour le diagnostic : noms des champs reçus (jamais les valeurs)
      const sample = Object.values(grouped)[0]?.[0];
      report[name] = found ? `ok (${found})` : `aucune donnée reconnue${sample ? ` · champs : ${Object.keys(sample).slice(0, 25).join(', ')}` : ''}`;
      // Sommeil : combien de nuits ont leurs heures (sinon, le format reçu pour l'heure de coucher)
      if ('sleepStart' in src.fields) {
        const n = Object.keys(grouped).filter(d => days[d]?.sleepStart !== undefined).length;
        const raw = sample ? (sample as Record<string, unknown>).sleepStartTimestampGMT : undefined;
        report[name] += ` · horaires ${n}/${Object.keys(grouped).length} nuits${n ? '' : ` · heure reçue : ${raw === undefined ? 'absente' : typeof raw}`}`;
      }
    } catch (e) {
      report[name] = e instanceof Error ? e.message : 'erreur';
    }
  }));
  // Nom Garmin (route « wellness » du détail des nuits), lu une fois
  let who = acct.displayName;
  const needWho = async () => {
    if (who) return;
    try {
      const prof = await garmin<{ displayName?: string; userName?: string } | null>(acct, '/userprofile-service/socialProfile');
      who = prof?.displayName || prof?.userName || undefined;
    } catch { /* route absente */ }
  };
  let sleepPath = acct.sleepRoute;
  // Détail jour par jour (7 derniers jours) : nuits sans phases, FC repos manquante ; aujourd'hui toujours relu
  for (const src of DAY_SOURCES) {
    let name = src.path('').split('?')[0].split('/').slice(1, 4).join('/');
    const candidates = [src.path, ...(src.alt ?? [])];
    const has = (d: string, f: keyof HealthDay) => days[d]?.[f] !== undefined || known[d]?.[f] !== undefined;
    const today = day(new Date());
    // Nuit : le résumé par plage donne la durée et les phases, mais pas l'heure de coucher / lever
    // ni l'hypnogramme → on lit le détail du jour tant que l'heure de coucher manque
    // (30 derniers jours, 10 nuits par actualisation pour rester léger)
    const sleptAt = (d: string) => has(d, 'sleepSec') || has(d, 'deepSec');
    const missing = src.stages
      ? Array.from({ length: 30 }, (_, i) => day(new Date(Date.now() - i * DAY_MS)))
        .filter(d => d === today || (sleptAt(d) && !has(d, 'sleepStart')) || (!sleptAt(d) && !has(d, 'sleepStart') && Date.now() - Date.parse(d) < 3 * DAY_MS))
        .slice(0, 10)
      : Array.from({ length: 7 }, (_, i) => day(new Date(Date.now() - i * DAY_MS)))
        .filter(d => d === today || (['restingHr'] as const).some(f => !has(d, f)));
    let found = 0; let error = ''; let times = 0; let staged = 0; let keys = '';
    // Plusieurs routes possibles : on teste sur le premier jour, puis on garde celle qui a répondu
    let pick = src.alt ? (sleepPath ?? -1) : 0;
    if (pick < 0 && missing.length) {
      const errs: string[] = [];
      for (let i = 0; i < candidates.length && pick < 0; i++) {
        if (i === 2) await needWho();
        const path = candidates[i](missing[0], who);
        if (!path) continue;
        try { const j = await garmin<unknown>(acct, path); if (j && typeof j === 'object') pick = i; else errs.push(`${path.split('?')[0]} : vide`); }
        catch (e) { errs.push(e instanceof Error ? e.message : 'erreur'); }
      }
      if (pick < 0) { report[name] = `aucune route ne répond · ${errs.join(' · ')}`; continue; }
      sleepPath = pick;
    }
    const pathOf = (d: string) => candidates[Math.max(0, pick)](d, who) ?? src.path(d);
    if (src.alt) name = `${name} → ${pathOf('').split('?')[0]}`;
    await Promise.all(missing.map(async d => {
      try {
        const json = await garmin<unknown>(acct, pathOf(d));
        for (const [field, names] of Object.entries(src.fields) as [NumKey, string[]][]) {
          const v = findNum(json, names);
          if (v !== null && v > 0) { (days[d] ??= {})[field] = v; found++; if (field === 'sleepStart') times++; }
        }
        // Diagnostic : noms des champs de la nuit (jamais les valeurs)
        if (src.alt && !keys && json && typeof json === 'object') {
          const o = json as Record<string, unknown>;
          const dto = o.dailySleepDTO && typeof o.dailySleepDTO === 'object' ? o.dailySleepDTO as Record<string, unknown> : null;
          keys = `${Object.keys(o).slice(0, 12).join(', ')}${dto ? ` · DTO : ${Object.keys(dto).filter(x => /time|start|end|stamp/i.test(x)).slice(0, 10).join(', ') || 'aucun champ d\'heure'}` : ''}`;
        }
        if (src.stages) {
          const st = parseStages(json);
          if (st) {
            const rec = (days[d] ??= {});
            rec.stages = st; staged++;
            // Pas d'heure de coucher / lever dans la réponse : début et fin des phases
            if (rec.sleepStart === undefined && known[d]?.sleepStart === undefined) { rec.sleepStart = st[0][0]; times++; }
            if (rec.sleepEnd === undefined && known[d]?.sleepEnd === undefined) rec.sleepEnd = st[st.length - 1][1];
          }
        }
      } catch (e) { error = e instanceof Error ? e.message : 'erreur'; }
    }));
    if (missing.length) {
      report[name] = found ? `ok (${found})` : error || 'aucune donnée reconnue';
      if (src.alt) report[name] += ` · horaires ${times}/${missing.length} nuits · phases ${staged}/${missing.length}${times ? '' : ` · reçu : ${keys || 'rien'}`}`;
    }
    // La route retenue ne marche plus : on en cherchera une autre à la prochaine actualisation
    if (src.alt && !found && error) sleepPath = undefined;
  }
  return { days, report, oldest, who, sleepPath };
}

async function refreshHealth(space: string, acct: GarminAccount, force = false) {
  if (!force && acct.healthAt && Date.now() - acct.healthAt < HEALTH_EVERY_MS) return acct;
  const store = getStore();
  const known = (await store.hashGetAll<HealthDay>(k.health(space))) ?? {};
  const { days, report, oldest, who, sleepPath } = await fetchHealth(acct, known);
  // Fusion jour par jour : une relecture partielle n'efface pas ce qu'on savait déjà
  const merged: Record<string, HealthDay> = {};
  for (const [d, v] of Object.entries(days)) merged[d] = { ...known[d], ...v };
  if (Object.keys(merged).length) await store.hashSet(k.health(space), merged);
  await store.kvSet(k.report(space), report);
  return { ...acct, healthAt: Date.now(), healthBack: oldest, displayName: who, sleepRoute: sleepPath, healthSchema: HEALTH_SCHEMA };
}

export async function garminConnect(space: string, apiKey: string) {
  const store = getStore();
  let acct: GarminAccount = { apiKey, token: null, tokenExp: 0, since: new Date().toISOString(), connectedAt: Date.now(), schema: SCHEMA };
  acct = await getToken(acct);
  const { out, watch } = await fetchActivities(acct, new Date(Date.now() - 365 * 86_400_000));
  await store.kvDel(k.workouts(space));
  await store.kvDel(k.watch(space));
  await store.kvDel(k.health(space));
  await store.hashSet(k.workouts(space), out);
  await store.hashSet(k.watch(space), watch);
  acct = await refreshHealth(space, acct, true);
  await store.kvSet(k.account(space), acct);
  return { count: Object.keys(out).length + Object.keys(watch).length };
}

export async function garminDisconnect(space: string) {
  const store = getStore();
  for (const key of [k.account, k.workouts, k.watch, k.health, k.report]) await store.kvDel(key(space));
}

/** Nouvelles activités depuis la dernière fois (on relit 3 jours pour attraper les modifications) */
/** force : Actualiser à la main relit aussi la santé (au plus une fois par minute) */
export async function garminPull(space: string, force = false) {
  const store = getStore();
  let acct = await store.kvGet<GarminAccount>(k.account(space));
  if (!acct) return { connected: false, changed: 0, healthAt: null };
  acct = await getToken(acct);
  const full = (acct.schema ?? 1) < SCHEMA;
  const from = full ? new Date(Date.now() - 365 * 86_400_000) : new Date(Date.parse(acct.since) - 3 * 86_400_000);
  const startedAt = new Date().toISOString();
  const { out, watch } = await fetchActivities(acct, from);
  await store.hashSet(k.workouts(space), out);
  await store.hashSet(k.watch(space), watch);
  const now = force && (!acct.healthAt || Date.now() - acct.healthAt > 60_000);
  // Nouvelle façon de lire la santé : relecture immédiate, sans attendre l'heure ni le bouton (l'appli peut être en cache)
  const upgrade = (acct.healthSchema ?? 1) < HEALTH_SCHEMA;
  acct = await refreshHealth(space, acct, full || now || upgrade).catch(() => acct!);
  await store.kvSet(k.account(space), { ...acct, since: startedAt, schema: SCHEMA });
  return { connected: true, changed: Object.keys(out).length, healthAt: acct.healthAt ?? null };
}

export async function garminStatus(space: string) {
  const acct = await getStore().kvGet<GarminAccount>(k.account(space));
  return acct ? { connected: true, connectedAt: acct.connectedAt } : { connected: false };
}

export async function garminWorkouts(space: string) {
  return Object.values(await getStore().hashGetAll<HevyWorkout>(k.workouts(space)));
}

/** Données de montre, santé et diagnostic pour l'appli */
export async function garminExtras(space: string) {
  const store = getStore();
  return {
    garminWatch: Object.values(await store.hashGetAll<HevyWorkout>(k.watch(space))),
    health: await store.hashGetAll<HealthDay>(k.health(space)),
    garminReport: await store.kvGet<Record<string, string>>(k.report(space)),
  };
}
