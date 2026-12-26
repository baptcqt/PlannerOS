// GET /api/calendar/ics?t=JETON : les tâches PlannerOS au format iCalendar,
// pour un abonnement dans Calendrier Apple (et donc son widget).
// Heures « flottantes » : affichées à l'heure locale de l'appareil, comme dans l'app.
import { handle, json } from '../_lib/push.js';
import { getStore } from '../_lib/store.js';

interface Task {
  id: string;
  title?: string;
  notes?: string;
  location?: string;
  link?: string;
  date?: string | null;
  startTime?: string | null;
  durationMinutes?: number;
  isAllDay?: boolean;
  completed?: boolean;
  completedDates?: string[];
  excludedDates?: string[];
  recurrence?: string;
  recurrenceDays?: number[];
  recurrenceEnd?: string;
  subtasks?: { title?: string; completed?: boolean }[];
  source?: string;
  updatedAt?: number;
}

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function escapeText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Coupe les lignes à 75 octets (règle iCalendar), sans couper un caractère UTF-8. */
function fold(line: string): string {
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    if (bytes + size > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isTime = (v: unknown): v is string => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v);

function dateOnly(d: string): string {
  return d.replace(/-/g, '');
}

function dateTime(d: string, t: string): string {
  return `${dateOnly(d)}T${t.replace(':', '')}00`;
}

function stamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function addDays(d: string, n: number): string {
  const date = new Date(`${d}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

function weekday(d: string): number {
  return new Date(`${d}T12:00:00Z`).getUTCDay();
}

/** Règle de répétition + éventuel décalage du premier jour (jours précis). */
function recurrenceRule(task: Task, start: string): { rule: string | null; start: string } {
  switch (task.recurrence) {
    case 'daily':
      return { rule: 'FREQ=DAILY', start };
    case 'weekdays':
      return { rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', start: firstMatching(start, [1, 2, 3, 4, 5]) };
    case 'weekly':
      return { rule: 'FREQ=WEEKLY', start };
    case 'monthly': {
      const day = Number(start.slice(8, 10));
      // Le 31 (ou 29-30) tombe le dernier jour des mois plus courts, comme dans l'app
      return { rule: day >= 29 ? `FREQ=MONTHLY;BYMONTHDAY=${day === 31 ? -1 : day}` : 'FREQ=MONTHLY', start };
    }
    case 'custom': {
      const days = (task.recurrenceDays ?? []).filter(d => Number.isInteger(d) && d >= 0 && d <= 6);
      if (days.length === 0) return { rule: null, start };
      return {
        rule: `FREQ=WEEKLY;BYDAY=${[...new Set(days)].sort().map(d => BYDAY[d]).join(',')}`,
        start: firstMatching(start, days),
      };
    }
    default:
      return { rule: null, start };
  }
}

/** Premier jour ≥ start qui tombe un des jours demandés (une occurrence iCal doit commencer sur un jour valide). */
function firstMatching(start: string, days: number[]): string {
  let d = start;
  for (let i = 0; i < 7 && !days.includes(weekday(d)); i++) d = addDays(d, 1);
  return d;
}

function description(task: Task): string {
  const lines: string[] = [];
  if (task.notes) lines.push(task.notes);
  if (task.link) lines.push(task.link);
  const steps = (task.subtasks ?? []).filter(s => s.title);
  if (steps.length) {
    if (lines.length) lines.push('');
    for (const s of steps) lines.push(`${s.completed ? '✓' : '○'} ${s.title}`);
  }
  return lines.join('\n');
}

function eventLines(task: Task, overrides: { date: string; done: boolean } | null): string[] {
  const allDay = task.isAllDay || !isTime(task.startTime);
  const duration = Math.max(5, Math.min(24 * 60, Number(task.durationMinutes) || 30));
  const baseDate = task.date as string;
  const { rule, start } = overrides ? { rule: null, start: overrides.date } : recurrenceRule(task, baseDate);
  const done = overrides ? overrides.done : (task.recurrence ?? 'none') === 'none' && Boolean(task.completed);

  const lines = [
    'BEGIN:VEVENT',
    `UID:${task.id}@planneros`,
    `DTSTAMP:${stamp(task.updatedAt ?? Date.now())}`,
  ];
  if (allDay) {
    lines.push(`DTSTART;VALUE=DATE:${dateOnly(start)}`, `DTEND;VALUE=DATE:${dateOnly(addDays(start, 1))}`);
  } else {
    lines.push(`DTSTART:${dateTime(start, task.startTime as string)}`, `DURATION:PT${duration}M`);
  }
  if (overrides) {
    lines.push(allDay
      ? `RECURRENCE-ID;VALUE=DATE:${dateOnly(overrides.date)}`
      : `RECURRENCE-ID:${dateTime(overrides.date, task.startTime as string)}`);
  }
  if (rule) {
    // UNTIL : dernier jour inclus, même forme que DTSTART (date seule, ou heure locale)
    const until = isDate(task.recurrenceEnd) ? `;UNTIL=${dateOnly(task.recurrenceEnd)}${allDay ? '' : 'T235959'}` : '';
    lines.push(`RRULE:${rule}${until}`);
    const excluded = (task.excludedDates ?? []).filter(isDate);
    if (excluded.length) {
      lines.push(allDay
        ? `EXDATE;VALUE=DATE:${excluded.map(dateOnly).join(',')}`
        : `EXDATE:${excluded.map(d => dateTime(d, task.startTime as string)).join(',')}`);
    }
  }
  lines.push(`SUMMARY:${escapeText(`${done ? '✓ ' : ''}${task.title ?? 'Tâche'}`)}`);
  if (task.location) lines.push(`LOCATION:${escapeText(task.location)}`);
  const desc = description(task);
  if (desc) lines.push(`DESCRIPTION:${escapeText(desc)}`);
  lines.push(`TRANSP:${done ? 'TRANSPARENT' : 'OPAQUE'}`, 'END:VEVENT');
  return lines;
}

export const GET = handle(async (req) => {
  const token = new URL(req.url).searchParams.get('t') ?? '';
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return json({ error: 'Adresse invalide' }, 404);

  const store = getStore();
  const space = await store.feedGetSpace(token);
  if (!space) return json({ error: 'Abonnement introuvable ou désactivé' }, 404);
  const records = await store.syncGetAll(space);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PlannerOS//Agenda//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:PlannerOS',
    'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
    'X-PUBLISHED-TTL:PT15M',
  ];

  // Occurrences cochées affichées « ✓ » sur les 60 derniers jours et à venir
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);

  for (const record of Object.values(records)) {
    const task = record.task as Task | null;
    if (!task || !isDate(task.date) || typeof task.id !== 'string') continue;
    // Les événements importés depuis un calendrier y sont déjà : pas de doublon
    if (task.source === 'calendar_ics') continue;
    // Répétition finie avant son premier jour valable : rien à publier
    const last = (task.recurrence ?? 'none') !== 'none' && isDate(task.recurrenceEnd) ? task.recurrenceEnd : null;
    if (last && recurrenceRule(task, task.date).start > last) continue;
    lines.push(...eventLines(task, null));

    if ((task.recurrence ?? 'none') !== 'none') {
      const excluded = new Set(task.excludedDates ?? []);
      for (const d of (task.completedDates ?? []).filter(isDate)) {
        if (d >= since && d >= (task.date as string) && (!last || d <= last) && !excluded.has(d)) {
          lines.push(...eventLines(task, { date: d, done: true }));
        }
      }
    }
  }
  lines.push('END:VCALENDAR');

  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="planneros.ics"',
      'Cache-Control': 'no-store',
    },
  });
});
