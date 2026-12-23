// Stockage des abonnements push et des rappels à envoyer.
// Production : Upstash Redis (variables créées par l'intégration Vercel ↔ Upstash).
// Développement local (hors Vercel) : stockage en mémoire, perdu au redémarrage.
import { Redis } from '@upstash/redis';

export interface StoredSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface StoredReminder {
  id: string;
  fireAt: number;
  title: string;
  body: string;
  url?: string;
}

export interface DueReminder {
  subId: string;
  subscription: StoredSubscription | null;
  reminder: StoredReminder | null;
}

/** Version d'une tâche dans un espace de synchro (task = null : supprimée). */
export interface SyncRecord {
  updatedAt: number; // horloge de l'appareil qui a fait la modification
  receivedAt: number; // horloge du serveur : sert à savoir quoi renvoyer
  task: Record<string, unknown> | null;
}

export interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
}

export interface PushStore {
  getVapid(): Promise<VapidKeyPair | null>;
  /** Enregistre les clés seulement si aucune n'existe ; renvoie les clés en place. */
  initVapid(keys: VapidKeyPair): Promise<VapidKeyPair>;
  saveSubscription(subId: string, sub: StoredSubscription): Promise<void>;
  getSubscription(subId: string): Promise<StoredSubscription | null>;
  deleteSubscription(subId: string): Promise<void>;
  replaceReminders(subId: string, reminders: StoredReminder[]): Promise<void>;
  /** Retire atomiquement et renvoie les rappels arrivés à échéance. */
  claimDue(now: number, limit: number): Promise<DueReminder[]>;
  syncGetAll(spaceId: string): Promise<Record<string, SyncRecord>>;
  /** Seulement ces tâches (évite de relire tout l'espace) */
  syncGetMany(spaceId: string, ids: string[]): Promise<Record<string, SyncRecord>>;
  syncCount(spaceId: string): Promise<number>;
  /** Heure serveur de la dernière écriture dans l'espace (null : inconnue) */
  syncVersion(spaceId: string): Promise<number | null>;
  /** Note une heure d'écriture ; ne recule jamais */
  syncTouch(spaceId: string, at: number): Promise<void>;
  syncPut(spaceId: string, records: Record<string, SyncRecord>): Promise<void>;
  /** Adresse calendrier (lecture seule) : jeton → espace, et espace → jeton */
  feedGetSpace(token: string): Promise<string | null>;
  feedGetToken(spaceId: string): Promise<string | null>;
  feedSet(spaceId: string, token: string | null): Promise<void>;
  /** Stockage générique (intégrations : Hevy…) */
  kvGet<T>(k: string): Promise<T | null>;
  kvSet(k: string, value: unknown): Promise<void>;
  kvDel(k: string): Promise<void>;
  hashSet(k: string, fields: Record<string, unknown>): Promise<void>;
  hashDel(k: string, fields: string[]): Promise<void>;
  hashGetAll<T>(k: string): Promise<Record<string, T>>;
  hashCount(k: string): Promise<number>;
  /** Ajoute seulement les champs absents */
  hashSetNew(k: string, fields: Record<string, unknown>): Promise<void>;
  /** Lit et vide d'un coup */
  hashTake<T>(k: string): Promise<Record<string, T>>;
  /** File des notifications de calendriers partagés : une entrée déjà en attente garde son heure */
  queueAdd(member: string, at: number): Promise<void>;
  /** Entrées arrivées à échéance ; chacune n'est donnée qu'à un seul appelant */
  queueClaim(now: number, limit: number): Promise<string[]>;
}

const SYNC_TTL_SECONDS = 60 * 60 * 24 * 365; // espace oublié après 1 an sans synchro

const SUB_TTL_SECONDS = 60 * 60 * 24 * 45; // abonnement oublié après 45 j sans synchro

const key = {
  vapid: 'planneros:vapid',
  sub: (id: string) => `planneros:sub:${id}`,
  rem: (id: string) => `planneros:rem:${id}`,
  due: 'planneros:due',
  sync: (id: string) => `planneros:sync:${id}`,
  syncVersions: 'planneros:syncversions',
  queue: 'planneros:calqueue',
  feed: (token: string) => `planneros:feed:${token}`,
  feedOf: (space: string) => `planneros:feedof:${space}`,
};

function dueMember(subId: string, reminderId: string): string {
  return `${subId}|${reminderId}`;
}

function splitMember(member: string): [string, string] {
  const i = member.indexOf('|');
  return [member.slice(0, i), member.slice(i + 1)];
}

class RedisStore implements PushStore {
  constructor(private redis: Redis) {}

  async getVapid() {
    return (await this.redis.get<VapidKeyPair>(key.vapid)) ?? null;
  }

  async initVapid(keys: VapidKeyPair) {
    await this.redis.set(key.vapid, keys, { nx: true });
    return (await this.getVapid()) ?? keys;
  }

  async saveSubscription(subId: string, sub: StoredSubscription) {
    await this.redis.set(key.sub(subId), sub, { ex: SUB_TTL_SECONDS });
  }

  async getSubscription(subId: string) {
    return (await this.redis.get<StoredSubscription>(key.sub(subId))) ?? null;
  }

  async deleteSubscription(subId: string) {
    await this.replaceReminders(subId, []);
    await this.redis.del(key.sub(subId));
  }

  async replaceReminders(subId: string, reminders: StoredReminder[]) {
    const oldIds = await this.redis.hkeys(key.rem(subId));
    const tx = this.redis.multi();
    if (oldIds.length > 0) {
      tx.zrem(key.due, ...oldIds.map(id => dueMember(subId, id)));
    }
    tx.del(key.rem(subId));
    if (reminders.length > 0) {
      tx.hset(key.rem(subId), Object.fromEntries(reminders.map(r => [r.id, r])));
      tx.expire(key.rem(subId), SUB_TTL_SECONDS);
      const [first, ...rest] = reminders.map(r => ({ score: r.fireAt, member: dueMember(subId, r.id) }));
      tx.zadd(key.due, first, ...rest);
    }
    await tx.exec();
  }

  async syncGetAll(spaceId: string) {
    return (await this.redis.hgetall<Record<string, SyncRecord>>(key.sync(spaceId))) ?? {};
  }

  async syncGetMany(spaceId: string, ids: string[]) {
    if (!ids.length) return {};
    const found = await this.redis.hmget<Record<string, SyncRecord | null>>(key.sync(spaceId), ...ids);
    return Object.fromEntries(Object.entries(found ?? {}).filter((e): e is [string, SyncRecord] => e[1] !== null));
  }

  async syncCount(spaceId: string) {
    return this.redis.hlen(key.sync(spaceId));
  }

  async syncVersion(spaceId: string) {
    const v = await this.redis.zscore(key.syncVersions, spaceId);
    return v === null ? null : Number(v);
  }

  async syncTouch(spaceId: string, at: number) {
    await this.redis.zadd(key.syncVersions, { gt: true }, { score: at, member: spaceId });
  }

  async syncPut(spaceId: string, records: Record<string, SyncRecord>) {
    const list = Object.values(records);
    const tx = this.redis.multi();
    if (list.length > 0) {
      tx.hset(key.sync(spaceId), records);
      // Même transaction : la version n'est jamais en retard sur les données
      tx.zadd(key.syncVersions, { gt: true }, { score: Math.max(...list.map(r => r.receivedAt)), member: spaceId });
    }
    tx.expire(key.sync(spaceId), SYNC_TTL_SECONDS);
    await tx.exec();
  }

  async feedGetSpace(token: string) {
    return (await this.redis.get<string>(key.feed(token))) ?? null;
  }

  async feedGetToken(spaceId: string) {
    return (await this.redis.get<string>(key.feedOf(spaceId))) ?? null;
  }

  async feedSet(spaceId: string, token: string | null) {
    const old = await this.feedGetToken(spaceId);
    const tx = this.redis.multi();
    if (old) tx.del(key.feed(old));
    if (token) {
      tx.set(key.feed(token), spaceId, { ex: SYNC_TTL_SECONDS });
      tx.set(key.feedOf(spaceId), token, { ex: SYNC_TTL_SECONDS });
    } else {
      tx.del(key.feedOf(spaceId));
    }
    await tx.exec();
  }

  async kvGet<T>(k: string) {
    return (await this.redis.get<T>(k)) ?? null;
  }

  async kvSet(k: string, value: unknown) {
    await this.redis.set(k, value, { ex: SYNC_TTL_SECONDS });
  }

  async kvDel(k: string) {
    await this.redis.del(k);
  }

  async hashSet(k: string, fields: Record<string, unknown>) {
    if (!Object.keys(fields).length) return;
    const tx = this.redis.multi();
    tx.hset(k, fields);
    tx.expire(k, SYNC_TTL_SECONDS);
    await tx.exec();
  }

  async hashDel(k: string, fields: string[]) {
    if (fields.length) await this.redis.hdel(k, ...fields);
  }

  async hashGetAll<T>(k: string) {
    return (await this.redis.hgetall<Record<string, T>>(k)) ?? {};
  }

  async hashCount(k: string) {
    return this.redis.hlen(k);
  }

  async hashSetNew(k: string, fields: Record<string, unknown>) {
    const list = Object.entries(fields);
    if (!list.length) return;
    const tx = this.redis.multi();
    for (const [f, v] of list) tx.hsetnx(k, f, v);
    tx.expire(k, SUB_TTL_SECONDS);
    await tx.exec();
  }

  async hashTake<T>(k: string) {
    const [all] = await this.redis.multi().hgetall<Record<string, T>>(k).del(k).exec<[Record<string, T> | null, number]>();
    return all ?? {};
  }

  async queueAdd(member: string, at: number) {
    await this.redis.zadd(key.queue, { nx: true }, { score: at, member });
  }

  async queueClaim(now: number, limit: number) {
    const members = await this.redis.zrange<string[]>(key.queue, 0, now, { byScore: true, offset: 0, count: limit });
    const mine: string[] = [];
    for (const m of members) if ((await this.redis.zrem(key.queue, m)) === 1) mine.push(m);
    return mine;
  }

  async claimDue(now: number, limit: number) {
    const members = await this.redis.zrange<string[]>(key.due, 0, now, {
      byScore: true,
      offset: 0,
      count: limit,
    });
    const result: DueReminder[] = [];

    for (const member of members) {
      // zrem renvoie 1 pour un seul appelant : évite les doublons si deux
      // déclenchements du cron se chevauchent
      const removed = await this.redis.zrem(key.due, member);
      if (removed !== 1) continue;
      const [subId, reminderId] = splitMember(member);
      const [reminder, subscription] = await Promise.all([
        this.redis.hget<StoredReminder>(key.rem(subId), reminderId),
        this.redis.get<StoredSubscription>(key.sub(subId)),
      ]);
      await this.redis.hdel(key.rem(subId), reminderId);
      result.push({ subId, reminder: reminder ?? null, subscription: subscription ?? null });
    }
    return result;
  }
}

class MemoryStore implements PushStore {
  private spaces = new Map<string, Record<string, SyncRecord>>();
  private kv = new Map<string, unknown>();
  private hashes = new Map<string, Record<string, unknown>>();

  async kvGet<T>(k: string) {
    return (this.kv.get(k) as T) ?? null;
  }

  async kvSet(k: string, value: unknown) {
    this.kv.set(k, value);
  }

  async kvDel(k: string) {
    this.kv.delete(k);
  }

  async hashSet(k: string, fields: Record<string, unknown>) {
    this.hashes.set(k, { ...(this.hashes.get(k) ?? {}), ...fields });
  }

  async hashDel(k: string, fields: string[]) {
    const h = { ...(this.hashes.get(k) ?? {}) };
    for (const f of fields) delete h[f];
    this.hashes.set(k, h);
  }

  async hashGetAll<T>(k: string) {
    return { ...(this.hashes.get(k) ?? {}) } as Record<string, T>;
  }

  async hashCount(k: string) {
    return Object.keys(this.hashes.get(k) ?? {}).length;
  }

  async hashSetNew(k: string, fields: Record<string, unknown>) {
    this.hashes.set(k, { ...fields, ...(this.hashes.get(k) ?? {}) });
  }

  async hashTake<T>(k: string) {
    const all = await this.hashGetAll<T>(k);
    this.hashes.delete(k);
    return all;
  }

  private queue = new Map<string, number>();

  async queueAdd(member: string, at: number) {
    if (!this.queue.has(member)) this.queue.set(member, at);
  }

  async queueClaim(now: number, limit: number) {
    const mine = [...this.queue].filter(([, at]) => at <= now).slice(0, limit).map(([m]) => m);
    for (const m of mine) this.queue.delete(m);
    return mine;
  }

  private feeds = new Map<string, string>();
  private feedOf = new Map<string, string>();

  async feedGetSpace(token: string) {
    return this.feeds.get(token) ?? null;
  }

  async feedGetToken(spaceId: string) {
    return this.feedOf.get(spaceId) ?? null;
  }

  async feedSet(spaceId: string, token: string | null) {
    const old = this.feedOf.get(spaceId);
    if (old) this.feeds.delete(old);
    if (token) {
      this.feeds.set(token, spaceId);
      this.feedOf.set(spaceId, token);
    } else {
      this.feedOf.delete(spaceId);
    }
  }

  async syncGetAll(spaceId: string) {
    return { ...(this.spaces.get(spaceId) ?? {}) };
  }

  private versions = new Map<string, number>();

  async syncGetMany(spaceId: string, ids: string[]) {
    const all = this.spaces.get(spaceId) ?? {};
    return Object.fromEntries(ids.filter(id => all[id]).map(id => [id, all[id]]));
  }

  async syncCount(spaceId: string) {
    return Object.keys(this.spaces.get(spaceId) ?? {}).length;
  }

  async syncVersion(spaceId: string) {
    return this.versions.get(spaceId) ?? null;
  }

  async syncTouch(spaceId: string, at: number) {
    this.versions.set(spaceId, Math.max(at, this.versions.get(spaceId) ?? 0));
  }

  async syncPut(spaceId: string, records: Record<string, SyncRecord>) {
    this.spaces.set(spaceId, { ...(this.spaces.get(spaceId) ?? {}), ...records });
    for (const r of Object.values(records)) await this.syncTouch(spaceId, r.receivedAt);
  }

  private vapid: VapidKeyPair | null = null;
  private subs = new Map<string, StoredSubscription>();
  private rems = new Map<string, Map<string, StoredReminder>>();

  async getVapid() {
    return this.vapid;
  }

  async initVapid(keys: VapidKeyPair) {
    this.vapid ??= keys;
    return this.vapid;
  }

  async saveSubscription(subId: string, sub: StoredSubscription) {
    this.subs.set(subId, sub);
  }

  async getSubscription(subId: string) {
    return this.subs.get(subId) ?? null;
  }

  async deleteSubscription(subId: string) {
    this.subs.delete(subId);
    this.rems.delete(subId);
  }

  async replaceReminders(subId: string, reminders: StoredReminder[]) {
    this.rems.set(subId, new Map(reminders.map(r => [r.id, r])));
  }

  async claimDue(now: number, limit: number) {
    const result: DueReminder[] = [];
    for (const [subId, map] of this.rems) {
      for (const [id, reminder] of map) {
        if (result.length >= limit) return result;
        if (reminder.fireAt > now) continue;
        map.delete(id);
        result.push({ subId, reminder, subscription: this.subs.get(subId) ?? null });
      }
    }
    return result;
  }
}

let store: PushStore | null = null;

export class StoreNotConfiguredError extends Error {}

export function getStore(): PushStore {
  if (store) return store;

  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;

  if (url && token) {
    store = new RedisStore(new Redis({ url, token }));
  } else if (!process.env.VERCEL) {
    store = new MemoryStore();
  } else {
    throw new StoreNotConfiguredError(
      'Base Upstash Redis non connectée : ajoute-la dans Vercel > Storage, puis redéploie.'
    );
  }
  return store;
}
