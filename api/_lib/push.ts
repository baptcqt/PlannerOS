// Outils partagés des fonctions push : clés VAPID, validation, envoi, réponses
import { createHash } from 'node:crypto';
import { generateVAPIDKeys, sendNotification, WebPushError } from 'web-push';
import { getStore, StoreNotConfiguredError, type StoredSubscription, type VapidKeyPair } from './store.js';

const VAPID_SUBJECT = process.env.VAPID_SUBJECT ?? 'mailto:planneros@example.com';

/**
 * Clés VAPID (identité du serveur auprès d'Apple/Google/Mozilla).
 * Variables d'environnement si définies, sinon générées une fois et
 * conservées dans Redis : aucune clé à copier à la main.
 */
export async function getVapidKeys(): Promise<VapidKeyPair> {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  }
  const store = getStore();
  const existing = await store.getVapid();
  if (existing) return existing;
  return store.initVapid(generateVAPIDKeys());
}

export function subscriptionId(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

export function parseSubscription(value: unknown): StoredSubscription | null {
  if (!value || typeof value !== 'object') return null;
  const sub = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof sub.endpoint !== 'string' || !sub.endpoint.startsWith('https://')) return null;
  if (sub.endpoint.length > 1000) return null;
  if (typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string') return null;
  if (sub.keys.p256dh.length > 200 || sub.keys.auth.length > 100) return null;
  return { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
}

export interface PushPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  /** Durée de validité si le téléphone est éteint (secondes) */
  ttl?: number;
}

/** Envoie une notification. Renvoie 'gone' si l'abonnement n'existe plus. */
export async function sendPush(
  subscription: StoredSubscription,
  { ttl, ...payload }: PushPayload
): Promise<'ok' | 'gone' | 'error'> {
  const vapid = await getVapidKeys();
  try {
    await sendNotification(subscription, JSON.stringify(payload), {
      vapidDetails: { subject: VAPID_SUBJECT, ...vapid },
      TTL: ttl ?? 60 * 30, // inutile de livrer un rappel avec plus de 30 min de retard
      urgency: 'high',
      topic: payload.tag ? subscriptionId(payload.tag).slice(0, 32) : undefined,
    });
    return 'ok';
  } catch (err) {
    if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410)) {
      return 'gone';
    }
    console.error('Échec envoi push', err instanceof WebPushError ? `${err.statusCode} ${err.body}` : err);
    return 'error';
  }
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Enveloppe commune : convertit les erreurs en réponses JSON lisibles. */
export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    try {
      return await fn(req);
    } catch (err) {
      if (err instanceof StoreNotConfiguredError) return json({ error: err.message }, 503);
      console.error(err);
      return json({ error: 'Erreur serveur' }, 500);
    }
  };
}

/** Lit le corps JSON ; renvoie null s'il est invalide ou trop volumineux. */
export async function readJson(req: Request, maxBytes = 200_000): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
