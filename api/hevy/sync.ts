// POST /api/hevy/sync — { code, action: 'status' | 'connect' | 'disconnect' | 'pull', apiKey? }
// pull : récupère les nouveautés chez Hevy puis renvoie toutes les séances.
import { handle, json, readJson } from '../_lib/push.js';
import { normalizeCode, spaceId } from '../_lib/space.js';
import { garminConnect, garminDisconnect, GarminError, garminExtras, garminPull, garminStatus, garminWorkouts } from '../_lib/garmin.js';
import { connect, disconnect, getPlan, HevyError, listTemplates, listWorkouts, pull, savePlan, status } from '../_lib/hevy.js';

export const POST = handle(async (req) => {
  const data = (await readJson(req)) as { code?: unknown; action?: unknown; apiKey?: unknown; plan?: unknown; force?: unknown } | null;
  const code = normalizeCode(data?.code);
  if (!code) return json({ error: 'Active d’abord la synchro (Paramètres › Sauvegarde et synchro).' }, 400);
  const space = spaceId(code);
  try {
    switch (data?.action) {
      case 'connect': {
        const apiKey = typeof data.apiKey === 'string' ? data.apiKey.trim() : '';
        if (!/^[A-Za-z0-9_-]{16,128}$/.test(apiKey)) return json({ error: 'Clé API Hevy invalide' }, 400);
        const origin = new URL(req.url).origin;
        const r = await connect(space, apiKey, origin);
        return json({ ...r, garmin: (await garminStatus(space)).connected, workouts: [...await listWorkouts(space), ...await garminWorkouts(space)], templates: await listTemplates(space) });
      }
      case 'disconnect':
        await disconnect(space);
        return json({ connected: false, garmin: (await garminStatus(space)).connected, workouts: await garminWorkouts(space) });
      case 'pull': {
        // Hevy et Garmin : une source en panne n'empêche pas l'autre
        const errors: string[] = [];
        let hevyError: string | null = null, garminError: string | null = null;
        const h = await pull(space).catch((e: Error) => { hevyError = e.message; errors.push(e.message); return { connected: true as const, changed: 0 }; });
        const g = await garminPull(space, data?.force === true).catch((e: Error) => { garminError = e.message; errors.push(e.message); return { connected: true, changed: 0, healthAt: null }; });
        return json({
          connected: h.connected, garmin: g.connected,
          changed: (h.connected ? h.changed : 0) + g.changed,
          workouts: [...await listWorkouts(space), ...await garminWorkouts(space)],
          templates: await listTemplates(space), plan: await getPlan(space),
          ...(g.connected ? await garminExtras(space) : {}),
          error: errors[0],
          // État de chaque source, pour l'écran « Synchronisation »
          sources: {
            hevy: h.connected ? { at: Date.now(), error: hevyError } : null,
            garmin: g.connected ? { at: Date.now(), healthAt: g.healthAt, error: garminError } : null,
          },
        });
      }
      case 'garmin-connect': {
        const apiKey = typeof data.apiKey === 'string' ? data.apiKey.trim() : '';
        if (apiKey.length < 16 || apiKey.length > 512 || /\s/.test(apiKey)) return json({ error: 'Clé Garmin invalide' }, 400);
        const r = await garminConnect(space, apiKey);
        return json({ ...r, garmin: true, workouts: [...await listWorkouts(space), ...await garminWorkouts(space)], ...await garminExtras(space) });
      }
      case 'garmin-disconnect':
        await garminDisconnect(space);
        return json({ garmin: false, workouts: await listWorkouts(space) });
      case 'plan':
        return json({ plan: await getPlan(space) });
      case 'plan-save': {
        const plan = data.plan;
        if (!plan || typeof plan !== 'object' || JSON.stringify(plan).length > 300_000) return json({ error: 'Planning invalide' }, 400);
        return json({ plan: await savePlan(space, plan as Record<string, unknown>) });
      }
      default:
        return json({ ...await status(space), garmin: (await garminStatus(space)).connected });
    }
  } catch (err) {
    if (err instanceof HevyError || err instanceof GarminError) return json({ error: err.message }, err.status === 401 ? 400 : 502);
    throw err;
  }
});
