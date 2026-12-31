/**
 * Reservation business rules (design sections 3.4 and 4.7).
 * Seat accounting uses ONE atomic conditional UPDATE, so two students racing for the last
 * seats are serialised by the row lock: one wins, the other gets 409 SEATS_EXHAUSTED.
 */
const db = require('../db');
const { notFound, forbidden, conflict } = require('../errors');
const { toReservation } = require('../serializers');

// forward-only state machine
const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

module.exports = ({ cache, realtime }) => {
  async function afterSeatChange(eventId, seatsLeft, capacity) {
    await cache.setSeats(eventId, seatsLeft, capacity);
    realtime.seatsChanged(eventId, seatsLeft, capacity);
  }

  async function create(student, { eventId, seats }) {
    let out;
    try {
      out = await db.tx(async (c) => {
        // 1) atomic seat decrement: 0 rows => no seats (or event not bookable)
        const upd = await c.query(
          `UPDATE events SET seats_left = seats_left - $2, updated_at = now()
            WHERE id = $1 AND status = 'published' AND ends_at > now() AND seats_left >= $2
            RETURNING seats_left, capacity, title`,
          [eventId, seats]);
        if (upd.rowCount === 0) {
          const ev = await c.query('SELECT status, ends_at FROM events WHERE id = $1', [eventId]);
          const e = ev.rows[0];
          if (!e || e.status === 'draft') throw notFound('Event');
          if (e.status === 'closed' || new Date(e.ends_at) <= new Date()) {
            throw conflict('EVENT_CLOSED', 'This event is closed for reservations');
          }
          throw conflict('SEATS_EXHAUSTED', 'No seats left');
        }
        // 2) create the reservation (unique partial index guards duplicates)
        const ins = await c.query(
          `INSERT INTO reservations (event_id, student_id, seats) VALUES ($1,$2,$3) RETURNING *`,
          [eventId, student.id, seats]);
        return { reservation: ins.rows[0], seatsLeft: upd.rows[0].seats_left, capacity: upd.rows[0].capacity, title: upd.rows[0].title };
      });
    } catch (e) {
      if (e.code === '23505') throw conflict('DUPLICATE_RESERVATION', 'You already have an active reservation for this event');
      throw e;
    }
    const r = toReservation({ ...out.reservation, event_title: out.title });
    await afterSeatChange(eventId, out.seatsLeft, out.capacity);
    realtime.reservationCreated(r);
    realtime.reservationUpdated(r); // owner sees their own booking appear live
    return r;
  }

  const BASE = `SELECT r.*, e.title AS event_title, u.name AS student_name
                  FROM reservations r
                  JOIN events e ON e.id = r.event_id
                  JOIN users u ON u.id = r.student_id`;

  async function list(user, { status, eventId, studentId, page, limit }) {
    const params = [];
    const where = [];
    if (user.role === 'student') {
      params.push(user.id); where.push(`r.student_id = $${params.length}`); // ownership guard
    } else if (studentId) {
      params.push(studentId); where.push(`r.student_id = $${params.length}`);
    }
    if (status) { params.push(status); where.push(`r.status = $${params.length}`); }
    if (eventId) { params.push(eventId); where.push(`r.event_id = $${params.length}`); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await db.query(`SELECT count(*)::int AS n FROM reservations r ${w}`, params);
    const { rows } = await db.query(
      `${BASE} ${w} ORDER BY r.created_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
    return { data: rows.map(toReservation), page, limit, total: total.rows[0].n };
  }

  async function get(user, id) {
    const params = [id];
    let w = 'WHERE r.id = $1';
    if (user.role === 'student') { params.push(user.id); w += ' AND r.student_id = $2'; }
    const { rows } = await db.query(`${BASE} ${w}`, params);
    if (!rows[0]) throw notFound('Reservation'); // students get 404 for other people's ids
    return toReservation(rows[0]);
  }

  async function changeStatus(user, id, target, reason) {
    const isStudent = user.role === 'student';
    // students may only cancel; confirm/complete are staff actions
    if (isStudent && target !== 'cancelled') throw forbidden('Students can only cancel their own reservations');

    const out = await db.tx(async (c) => {
      const params = [id];
      let w = 'WHERE id = $1';
      if (isStudent) { params.push(user.id); w += ' AND student_id = $2'; }
      const cur = await c.query(`SELECT * FROM reservations ${w} FOR UPDATE`, params);
      const r = cur.rows[0];
      if (!r) throw notFound('Reservation');
      if (!TRANSITIONS[r.status].includes(target)) {
        throw conflict('INVALID_TRANSITION', `Cannot move a ${r.status} reservation to ${target}`);
      }
      let seatInfo = null;
      if (target === 'cancelled') {
        const ev = await c.query(
          `UPDATE events SET seats_left = seats_left + $2, updated_at = now()
            WHERE id = $1 RETURNING seats_left, capacity`, [r.event_id, r.seats]);
        seatInfo = ev.rows[0];
      }
      const upd = await c.query(
        `UPDATE reservations SET status = $2, decided_by = $3, cancelled_reason = $4, updated_at = now()
          WHERE id = $1 RETURNING *`,
        [id, target, isStudent ? null : user.id, target === 'cancelled' ? (reason || null) : null]);
      return { row: upd.rows[0], seatInfo };
    });
    const r = toReservation(out.row);
    if (out.seatInfo) await afterSeatChange(r.eventId, out.seatInfo.seats_left, out.seatInfo.capacity);
    realtime.reservationUpdated(r);
    return r;
  }

  return { create, list, get, changeStatus };
};
