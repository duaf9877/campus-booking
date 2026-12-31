const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { hashQuery } = require('../cache');
const validate = require('../middleware/validate');
const { authenticate, authorize, isStaff } = require('../middleware/auth');
const { wrap, notFound, conflict, badRequest } = require('../errors');
const { toEvent, toEventStatic, toReservation } = require('../serializers');

const UUID = z.string().uuid();
const eventFields = {
  title: z.string().trim().min(1).max(150),
  description: z.string().max(5000).default(''),
  venue: z.string().trim().min(1).max(150),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  capacity: z.number().int().min(1).max(100000),
  status: z.enum(['draft', 'published', 'closed']).default('published'),
};
const createSchema = z.object(eventFields).refine((v) => v.endsAt > v.startsAt, { message: 'endsAt must be after startsAt', path: ['endsAt'] });
const patchSchema = z.object(eventFields).partial().refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field' });
const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  status: z.enum(['draft', 'published', 'closed']).optional(),
});
const reservationsQuery = z.object({
  status: z.enum(['pending', 'confirmed', 'completed', 'cancelled']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

module.exports = ({ cache, realtime }) => {
  const router = express.Router();
  // GET is public; a request with a token or any write is authenticated
  router.use((req, res, next) => {
    if (req.method === 'GET' && !req.headers.authorization) { req.user = { role: 'student' }; return next(); }
    return authenticate(req, res, next);
  });

  const checkId = (req, res, next) => {
    if (!UUID.safeParse(req.params.id || req.params.eventId).success) return next(notFound('Event'));
    next();
  };

  /** Overwrite seatsLeft/capacity with live values: Redis hash first, DB for any misses. */
  async function mergeSeats(events) {
    if (!events.length) return events;
    const ids = events.map((e) => e.id);
    const live = await cache.getSeats(ids);
    const missing = ids.filter((id) => !live.has(id));
    if (missing.length) {
      const { rows } = await db.query('SELECT id, seats_left, capacity FROM events WHERE id = ANY($1)', [missing]);
      for (const r of rows) {
        live.set(r.id, { seatsLeft: r.seats_left, capacity: r.capacity });
        cache.setSeats(r.id, r.seats_left, r.capacity);
      }
    }
    return events.map((e) => {
      const s = live.get(e.id);
      return s ? { ...e, capacity: s.capacity, seatsLeft: s.seatsLeft } : e;
    });
  }

  // ---- GET /events (cached list) ----
  router.get('/', validate(listQuery, 'query'), wrap(async (req, res) => {
    const staff = isStaff(req.user);
    const q = { ...req.query };
    if (!staff) delete q.status; // students only ever see published
    const audience = staff ? 'staff' : 'student';
    const ver = await cache.version();
    const key = `events:list:v${ver}:${audience}:${hashQuery(q)}`;

    const page = await cache.getOrSet(key, 60, async () => {
      const params = [];
      const where = [];
      if (!staff) where.push(`status = 'published'`);
      else if (q.status) { params.push(q.status); where.push(`status = $${params.length}`); }
      if (q.q) { params.push(`%${q.q}%`); where.push(`(title ILIKE $${params.length} OR venue ILIKE $${params.length})`); }
      if (q.from) { params.push(q.from); where.push(`starts_at >= $${params.length}`); }
      if (q.to) { params.push(q.to); where.push(`starts_at <= $${params.length}`); }
      const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = await db.query(`SELECT count(*)::int AS n FROM events ${w}`, params);
      const { rows } = await db.query(
        `SELECT * FROM events ${w} ORDER BY starts_at ASC, id ASC LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`, params);
      return { data: rows.map(toEventStatic), page: q.page, limit: q.limit, total: total.rows[0].n };
    });

    res.set('Cache-Control', 'private, max-age=15');
    const meta = { page: page.page, limit: page.limit, total: page.total, totalPages: Math.ceil(page.total / page.limit) };
    res.json({ ...page, meta, data: await mergeSeats(page.data) });
  }));

  // ---- GET /events/:id (cached) ----
  router.get('/:id', checkId, wrap(async (req, res) => {
    const id = req.params.id;
    const ev = await cache.getOrSet(`events:item:${id}`, 300, async () => {
      const { rows } = await db.query('SELECT * FROM events WHERE id = $1', [id]);
      return rows[0] ? toEventStatic(rows[0]) : null;
    });
    // a cached "null" is not stored by JSON roundtrip issues; handle both
    if (!ev || (ev.status !== 'published' && !isStaff(req.user))) throw notFound('Event');
    const [merged] = await mergeSeats([ev]);
    res.set('Cache-Control', 'private, max-age=15');
    res.json({ event: merged });
  }));

  // ---- Staff: create ----
  router.post('/', authorize('staff', 'admin'), validate(createSchema), wrap(async (req, res) => {
    const b = req.body;
    const { rows } = await db.query(
      `INSERT INTO events (title, description, venue, starts_at, ends_at, capacity, seats_left, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$8) RETURNING *`,
      [b.title, b.description, b.venue, b.startsAt, b.endsAt, b.capacity, b.status, req.user.id]);
    const ev = rows[0];
    await cache.bumpVersion();
    await cache.setSeats(ev.id, ev.seats_left, ev.capacity);
    if (ev.status === 'published') realtime.eventCreated(toEvent(ev));
    res.status(201).json({ event: toEvent(ev) });
  }));

  async function updateEvent(req, res) {
    const b = req.body;
    const updated = await db.tx(async (c) => {
      const cur = await c.query('SELECT * FROM events WHERE id = $1 FOR UPDATE', [req.params.id]);
      const e = cur.rows[0];
      if (!e) throw notFound('Event');
      const held = e.capacity - e.seats_left;
      const capacity = b.capacity ?? e.capacity;
      if (capacity < held) {
        throw conflict('CAPACITY_BELOW_HELD', `Capacity cannot be below the ${held} seats already held`);
      }
      const next = {
        title: b.title ?? e.title,
        description: b.description ?? e.description,
        venue: b.venue ?? e.venue,
        starts_at: b.startsAt ?? e.starts_at,
        ends_at: b.endsAt ?? e.ends_at,
        status: b.status ?? e.status,
      };
      if (new Date(next.ends_at) <= new Date(next.starts_at)) {
        throw badRequest('endsAt must be after startsAt');
      }
      const r = await c.query(
        `UPDATE events SET title=$2, description=$3, venue=$4, starts_at=$5, ends_at=$6,
                capacity=$7, seats_left=$8, status=$9, updated_at=now()
          WHERE id=$1 RETURNING *`,
        [e.id, next.title, next.description, next.venue, next.starts_at, next.ends_at,
         capacity, capacity - held, next.status]);
      return { before: e, after: r.rows[0] };
    });
    const ev = updated.after;
    await cache.bumpVersion();
    await cache.delItem(ev.id);
    await cache.setSeats(ev.id, ev.seats_left, ev.capacity);
    if (ev.status === 'published') {
      realtime.eventUpdated(toEvent(ev));
      if (ev.seats_left !== updated.before.seats_left) realtime.seatsChanged(ev.id, ev.seats_left, ev.capacity);
    } else {
      realtime.eventDeleted(ev.id); // hidden from students
    }
    res.json({ event: toEvent(ev) });
  }

  router.put('/:id', checkId, authorize('staff', 'admin'), validate(createSchema), wrap(updateEvent));
  router.patch('/:id', checkId, authorize('staff', 'admin'), validate(patchSchema), wrap(updateEvent));

  router.delete('/:id', checkId, authorize('staff', 'admin'), wrap(async (req, res) => {
    const id = req.params.id;
    await db.tx(async (c) => {
      const cur = await c.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [id]);
      if (!cur.rows[0]) throw notFound('Event');
      const active = await c.query(
        `SELECT 1 FROM reservations WHERE event_id = $1 AND status IN ('pending','confirmed') LIMIT 1`, [id]);
      if (active.rows[0]) throw conflict('HAS_ACTIVE_RESERVATIONS', 'Event has active reservations; cancel them first');
      await c.query('DELETE FROM events WHERE id = $1', [id]);
    });
    await cache.bumpVersion();
    await cache.delItem(id);
    await cache.delSeats(id);
    realtime.eventDeleted(id);
    res.status(204).end();
  }));

  // ---- Nested: reservations of one event (staff) ----
  router.get('/:eventId/reservations', checkId, authorize('staff', 'admin'), validate(reservationsQuery, 'query'), wrap(async (req, res) => {
    const { status, page, limit } = req.query;
    const ev = await db.query('SELECT id FROM events WHERE id = $1', [req.params.eventId]);
    if (!ev.rows[0]) throw notFound('Event');
    const params = [req.params.eventId];
    let w = 'WHERE r.event_id = $1';
    if (status) { params.push(status); w += ` AND r.status = $${params.length}`; }
    const total = await db.query(`SELECT count(*)::int AS n FROM reservations r ${w}`, params);
    const { rows } = await db.query(
      `SELECT r.*, e.title AS event_title, u.name AS student_name
         FROM reservations r JOIN events e ON e.id = r.event_id JOIN users u ON u.id = r.student_id
         ${w} ORDER BY r.created_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
    res.json({ data: rows.map(toReservation), page, limit, total: total.rows[0].n });
  }));

  return router;
};
