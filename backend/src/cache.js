/**
 * Caching layer (see design section 7).
 *  - events:list:v{ver}:{audience}:{hash}   list pages (static fields), TTL 60s, invalidated by version bump
 *  - events:item:{id}                       single event (static fields), TTL 300s
 *  - events:ver                             integer version counter
 *  - seats:{eventId}  (hash)                live seatsLeft + capacity, merged on read
 * Redis is used when REDIS_URL is set; otherwise an in-memory store (single node / tests).
 * Any Redis failure falls through to the database; correctness never depends on the cache.
 */
const crypto = require('crypto');

class MemoryStore {
  constructor() { this.m = new Map(); }
  _live(k) {
    const e = this.m.get(k);
    if (!e) return undefined;
    if (e.exp && e.exp < Date.now()) { this.m.delete(k); return undefined; }
    return e;
  }
  async get(k) { const e = this._live(k); return e ? e.v : null; }
  async set(k, v, ttl) { this.m.set(k, { v, exp: ttl ? Date.now() + ttl * 1000 : 0 }); }
  async del(k) { this.m.delete(k); }
  async incr(k) { const e = this._live(k); const n = (e ? Number(e.v) : 0) + 1; this.m.set(k, { v: String(n), exp: 0 }); return n; }
  async hset(k, obj, ttl) { this.m.set(k, { v: { ...obj }, exp: ttl ? Date.now() + ttl * 1000 : 0 }); }
  async hgetallMany(keys) { return keys.map((k) => { const e = this._live(k); return e ? e.v : null; }); }
}

class RedisStore {
  constructor(redis) { this.r = redis; }
  get(k) { return this.r.get(k); }
  async set(k, v, ttl) { await this.r.set(k, v, 'EX', ttl); }
  async del(k) { await this.r.del(k); }
  incr(k) { return this.r.incr(k); }
  async hset(k, obj, ttl) { await this.r.pipeline().hset(k, obj).expire(k, ttl).exec(); }
  async hgetallMany(keys) {
    const p = this.r.pipeline();
    keys.forEach((k) => p.hgetall(k));
    const res = await p.exec();
    return res.map(([err, v]) => (!err && v && Object.keys(v).length ? v : null));
  }
}

const jitter = (ttl) => Math.round(ttl * (0.9 + Math.random() * 0.2));

class Cache {
  constructor(store) {
    this.store = store;
    this.inflight = new Map(); // single-flight: key -> Promise
    this.hits = 0;
    this.misses = 0;
  }

  async _safe(fn, fallback = null) {
    try { return await fn(); } catch (e) { console.warn('[cache] degraded:', e.message); return fallback; }
  }

  async version() {
    const v = await this._safe(() => this.store.get('events:ver'));
    return v ? Number(v) : 0;
  }
  bumpVersion() { return this._safe(() => this.store.incr('events:ver')); }

  /** Cache-aside with single-flight protection against stampedes. */
  async getOrSet(key, ttl, loader) {
    const cached = await this._safe(() => this.store.get(key));
    if (cached) { this.hits++; return JSON.parse(cached); }
    this.misses++;
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = (async () => {
      const value = await loader();
      await this._safe(() => this.store.set(key, JSON.stringify(value), jitter(ttl)));
      return value;
    })().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  delItem(id) { return this._safe(() => this.store.del(`events:item:${id}`)); }

  setSeats(id, seatsLeft, capacity) {
    return this._safe(() => this.store.hset(`seats:${id}`, { seatsLeft: String(seatsLeft), capacity: String(capacity) }, 600));
  }
  delSeats(id) { return this._safe(() => this.store.del(`seats:${id}`)); }

  /** Returns Map(eventId -> {seatsLeft, capacity}) for the ids found in the cache. */
  async getSeats(ids) {
    const rows = await this._safe(() => this.store.hgetallMany(ids.map((i) => `seats:${i}`)), []);
    const out = new Map();
    ids.forEach((id, i) => {
      const r = rows[i];
      if (r) out.set(id, { seatsLeft: Number(r.seatsLeft), capacity: Number(r.capacity) });
    });
    return out;
  }
}

function createCache(redis) {
  return new Cache(redis ? new RedisStore(redis) : new MemoryStore());
}

const hashQuery = (obj) => crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex').slice(0, 16);

module.exports = { createCache, hashQuery, Cache, MemoryStore };
