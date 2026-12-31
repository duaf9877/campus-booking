// Integration tests. Needs Postgres: DATABASE_URL (default points at a local "campus_test" DB).
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://campus:campus@localhost:5432/campus_test';
process.env.RATE_LIMIT_AUTH_MAX = '1000';
process.env.RATE_LIMIT_MAX = '100000';
process.env.REDIS_URL = ''; // in-memory cache for tests

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { io: ioClient } = require('socket.io-client');
const db = require('../src/db');
const { start } = require('../src/index');

let app, base;
const PW = 'Password123!';
const stamp = Date.now();
const email = (n) => `${n}.${stamp}@cui.test`;

async function api(method, path, token, body) {
  const res = await fetch(base + '/api/v1' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function makeUser(name, role) {
  const e = email(name);
  await db.query('INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,$4)',
    [name, e, await bcrypt.hash(PW, 4), role]);
  const r = await api('POST', '/auth/login', null, { email: e, password: PW });
  assert.equal(r.status, 200);
  return { token: r.body.accessToken, id: r.body.user.id, email: e };
}
async function makeStudent(name) {
  const e = email(name);
  const reg = await api('POST', '/auth/register', null, { name, email: e, password: PW });
  assert.equal(reg.status, 201);
  const r = await api('POST', '/auth/login', null, { email: e, password: PW });
  return { token: r.body.accessToken, id: r.body.user.id, email: e };
}
const evBody = (over = {}) => ({
  title: 'Test Event', description: 'd', venue: 'Hall A',
  startsAt: new Date(Date.now() + 864e5).toISOString(),
  endsAt: new Date(Date.now() + 864e5 + 36e5).toISOString(),
  capacity: 10, ...over,
});
const connect = (token) => new Promise((resolve, reject) => {
  const s = ioClient(`http://localhost:${app.port}`, { path: '/realtime', auth: { token }, transports: ['websocket'] });
  s.on('connect', () => resolve(s));
  s.on('connect_error', (e) => { s.close(); reject(e); });
});
const collect = (socket, names) => {
  const got = {};
  names.forEach((n) => { got[n] = []; socket.on(n, (p) => got[n].push(p)); });
  return got;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let staff, admin, s1, s2;

before(async () => {
  app = await start({ port: 0, redisUrl: '' });
  base = `http://localhost:${app.port}`;
  staff = await makeUser('staff', 'staff');
  admin = await makeUser('admin', 'admin');
  s1 = await makeStudent('student1');
  s2 = await makeStudent('student2');
});
after(async () => { await app.close(); await db.pool.end(); });

test('auth: register is student-only, duplicate email 409, bad login 401, refresh rotates', async () => {
  const dup = await api('POST', '/auth/register', null, { name: 'x', email: s1.email, password: PW });
  assert.equal(dup.status, 409);
  const bad = await api('POST', '/auth/login', null, { email: s1.email, password: 'wrong-password' });
  assert.equal(bad.status, 401);
  const weak = await api('POST', '/auth/register', null, { name: 'x', email: 'a@b.co', password: '123' });
  assert.equal(weak.status, 400);
  const me = await api('GET', '/auth/me', s1.token);
  assert.equal(me.body.user.role, 'student');
  const login = await api('POST', '/auth/login', null, { email: s1.email, password: PW });
  const r1 = await api('POST', '/auth/refresh', null, { refreshToken: login.body.refreshToken });
  assert.equal(r1.status, 200);
  const reuse = await api('POST', '/auth/refresh', null, { refreshToken: login.body.refreshToken });
  assert.equal(reuse.status, 401, 'old refresh token must be revoked after rotation');
  assert.equal((await api('GET', '/events')).status, 401);
  assert.equal((await api('GET', '/events', 'garbage')).status, 401);
});

test('RBAC: students read events only; staff CRUD; admin manages users', async () => {
  assert.equal((await api('POST', '/events', s1.token, evBody())).status, 403);
  assert.equal((await api('POST', '/events', staff.token, { title: '' })).status, 400);
  const created = await api('POST', '/events', staff.token, evBody());
  assert.equal(created.status, 201);
  assert.equal(created.body.event.seatsLeft, 10);
  const id = created.body.event.id;
  assert.equal((await api('GET', `/events/${id}`, s1.token)).status, 200);
  assert.equal((await api('PATCH', `/events/${id}`, s1.token, { title: 'hack' })).status, 403);
  assert.equal((await api('DELETE', `/events/${id}`, s1.token)).status, 403);
  const put = await api('PUT', `/events/${id}`, staff.token, evBody({ title: 'Renamed' }));
  assert.equal(put.body.event.title, 'Renamed');
  assert.equal((await api('DELETE', `/events/${id}`, staff.token)).status, 204);
  assert.equal((await api('GET', `/events/${id}`, staff.token)).status, 404);
  // user admin
  assert.equal((await api('GET', '/users', staff.token)).status, 403);
  assert.equal((await api('GET', '/users', admin.token)).status, 200);
  assert.equal((await api('GET', '/events/not-a-uuid', s1.token)).status, 404);
});

test('students never see draft events; staff do', async () => {
  const d = await api('POST', '/events', staff.token, evBody({ title: `Secret${stamp}`, status: 'draft' }));
  const id = d.body.event.id;
  assert.equal((await api('GET', `/events/${id}`, s1.token)).status, 404);
  assert.equal((await api('GET', `/events/${id}`, staff.token)).status, 200);
  const list = await api('GET', `/events?limit=100&q=Secret${stamp}`, s1.token);
  assert.equal(list.body.data.length, 0);
  const slist = await api('GET', `/events?limit=100&q=Secret${stamp}`, staff.token);
  assert.equal(slist.body.data.length, 1);
  assert.equal((await api('POST', '/reservations', s1.token, { eventId: id, seats: 1 })).status, 404);
});

test('409 No seats left, duplicate, seat accounting, and cache stays live', async () => {
  const ev = (await api('POST', '/events', staff.token, evBody({ title: `CachedEv${stamp}`, capacity: 5 }))).body.event;
  // warm the cache, then book: seat count must change WITHOUT a stale list
  const before = await api('GET', `/events?q=CachedEv${stamp}`, s1.token);
  assert.equal(before.body.data[0].seatsLeft, 5);
  const r1 = await api('POST', '/reservations', s1.token, { eventId: ev.id, seats: 3 });
  assert.equal(r1.status, 201);
  assert.equal(r1.body.reservation.status, 'pending');
  const after = await api('GET', `/events?q=CachedEv${stamp}`, s2.token);
  assert.equal(after.body.data[0].seatsLeft, 2, 'live seats merged over cached list');
  assert.equal((await api('GET', `/events/${ev.id}`, s2.token)).body.event.seatsLeft, 2);
  const dup = await api('POST', '/reservations', s1.token, { eventId: ev.id, seats: 1 });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'DUPLICATE_RESERVATION');
  const tooMany = await api('POST', '/reservations', s2.token, { eventId: ev.id, seats: 3 });
  assert.equal(tooMany.status, 409);
  assert.equal(tooMany.body.error.code, 'SEATS_EXHAUSTED');
  assert.equal(tooMany.body.error.message, 'No seats left');
  assert.equal((await api('POST', '/reservations', staff.token, { eventId: ev.id, seats: 1 })).status, 403);
  assert.equal((await api('POST', '/reservations', s2.token, { eventId: ev.id, seats: 9 })).status, 400);
  // failed attempts must not have consumed seats
  assert.equal((await api('GET', `/events/${ev.id}`, s2.token)).body.event.seatsLeft, 2);
});

test('concurrency: 10 students race for 3 seats -> exactly 3 succeed, rest 409, never negative', async () => {
  const ev = (await api('POST', '/events', staff.token, evBody({ title: 'Race', capacity: 3 }))).body.event;
  const students = [];
  for (let i = 0; i < 10; i++) students.push(await makeStudent(`racer${i}`));
  const results = await Promise.all(students.map((s) => api('POST', '/reservations', s.token, { eventId: ev.id, seats: 1 })));
  const ok = results.filter((r) => r.status === 201).length;
  const full = results.filter((r) => r.status === 409 && r.body.error.code === 'SEATS_EXHAUSTED').length;
  assert.equal(ok, 3);
  assert.equal(full, 7);
  const row = (await db.query('SELECT seats_left FROM events WHERE id=$1', [ev.id])).rows[0];
  assert.equal(row.seats_left, 0);
  const held = (await db.query(`SELECT COALESCE(SUM(seats),0)::int n FROM reservations WHERE event_id=$1`, [ev.id])).rows[0].n;
  assert.equal(held, 3, 'invariant: seats_left = capacity - held');
});

test('ownership: students see only their own reservations; staff see all + nested list', async () => {
  const ev = (await api('POST', '/events', staff.token, evBody({ title: 'Own', capacity: 10 }))).body.event;
  const a = (await api('POST', '/reservations', s1.token, { eventId: ev.id, seats: 1 })).body.reservation;
  const b = (await api('POST', '/reservations', s2.token, { eventId: ev.id, seats: 2 })).body.reservation;
  assert.equal((await api('GET', `/reservations/${b.id}`, s1.token)).status, 404, 'foreign id hidden');
  assert.equal((await api('DELETE', `/reservations/${b.id}`, s1.token)).status, 404, 'cannot cancel foreign');
  assert.equal((await api('PATCH', `/reservations/${b.id}/status`, s1.token, { status: 'cancelled' })).status, 404);
  const mine = await api('GET', `/reservations?eventId=${ev.id}`, s1.token);
  assert.deepEqual(mine.body.data.map((r) => r.id), [a.id]);
  const snoop = await api('GET', `/reservations?eventId=${ev.id}&studentId=${s2.id}`, s1.token);
  assert.deepEqual(snoop.body.data.map((r) => r.id), [a.id], 'studentId filter ignored for students');
  const all = await api('GET', `/reservations?eventId=${ev.id}`, staff.token);
  assert.equal(all.body.total, 2);
  const nested = await api('GET', `/events/${ev.id}/reservations`, staff.token);
  assert.equal(nested.body.total, 2);
  assert.ok(nested.body.data[0].studentName);
  assert.equal((await api('GET', `/events/${ev.id}/reservations`, s1.token)).status, 403);
  assert.equal((await api('GET', `/events/${crypto.randomUUID()}/reservations`, staff.token)).status, 404);
});

test('state machine: forward only, student cancel restores seats', async () => {
  const ev = (await api('POST', '/events', staff.token, evBody({ title: 'States', capacity: 4 }))).body.event;
  const r = (await api('POST', '/reservations', s1.token, { eventId: ev.id, seats: 2 })).body.reservation;
  const patch = (tok, status) => api('PATCH', `/reservations/${r.id}/status`, tok, { status });

  assert.equal((await patch(s1.token, 'confirmed')).status, 403, 'student cannot confirm');
  assert.equal((await patch(staff.token, 'completed')).body.error.code, 'INVALID_TRANSITION', 'pending -> completed blocked');
  assert.equal((await patch(staff.token, 'confirmed')).body.reservation.status, 'confirmed');
  assert.equal((await patch(staff.token, 'pending')).status, 409, 'no backward move');
  assert.equal((await patch(staff.token, 'completed')).body.reservation.status, 'completed');
  assert.equal((await patch(s1.token, 'cancelled')).status, 409, 'completed is terminal');
  assert.equal((await patch(staff.token, 'cancelled')).status, 409);
  // seats held by completed reservation stay held
  assert.equal((await api('GET', `/events/${ev.id}`, s1.token)).body.event.seatsLeft, 2);

  // cancel path releases seats
  const r2 = (await api('POST', '/reservations', s2.token, { eventId: ev.id, seats: 2 })).body.reservation;
  assert.equal((await api('GET', `/events/${ev.id}`, s1.token)).body.event.seatsLeft, 0);
  const del = await api('DELETE', `/reservations/${r2.id}`, s2.token);
  assert.equal(del.status, 204);
  assert.equal((await api('GET', `/events/${ev.id}`, s1.token)).body.event.seatsLeft, 2);
  assert.equal((await api('DELETE', `/reservations/${r2.id}`, s2.token)).status, 409, 'cannot cancel twice');
  // after cancel the student may book again (partial unique index only covers active)
  assert.equal((await api('POST', '/reservations', s2.token, { eventId: ev.id, seats: 1 })).status, 201);
});

test('event edits: capacity below held seats -> 409; delete with active reservations -> 409', async () => {
  const ev = (await api('POST', '/events', staff.token, evBody({ title: 'Edits', capacity: 5 }))).body.event;
  await api('POST', '/reservations', s1.token, { eventId: ev.id, seats: 3 });
  const low = await api('PATCH', `/events/${ev.id}`, staff.token, { capacity: 2 });
  assert.equal(low.status, 409);
  assert.equal(low.body.error.code, 'CAPACITY_BELOW_HELD');
  const up = await api('PATCH', `/events/${ev.id}`, staff.token, { capacity: 8 });
  assert.equal(up.body.event.seatsLeft, 5);
  const del = await api('DELETE', `/events/${ev.id}`, staff.token);
  assert.equal(del.status, 409);
  assert.equal(del.body.error.code, 'HAS_ACTIVE_RESERVATIONS');
  // closing an event blocks new reservations with 409
  await api('PATCH', `/events/${ev.id}`, staff.token, { status: 'closed' });
  assert.equal((await api('POST', '/reservations', s2.token, { eventId: ev.id, seats: 1 })).body.error.code, 'EVENT_CLOSED');
});

test('realtime: seats:changed to everyone, reservation updates only to owner + staff', async () => {
  await assert.rejects(() => connect(undefined), /unauthorized/);
  await assert.rejects(() => connect('bad-token'), /unauthorized/);

  const ev = (await api('POST', '/events', staff.token, evBody({ title: 'Live', capacity: 6 }))).body.event;
  const sock = { s1: await connect(s1.token), s2: await connect(s2.token), staff: await connect(staff.token) };
  const names = ['seats:changed', 'reservation:created', 'reservation:updated', 'event:updated'];
  const got = { s1: collect(sock.s1, names), s2: collect(sock.s2, names), staff: collect(sock.staff, names) };
  await sleep(100);

  const r = (await api('POST', '/reservations', s1.token, { eventId: ev.id, seats: 2 })).body.reservation;
  await sleep(250);
  // everyone sees availability
  for (const k of ['s1', 's2', 'staff']) {
    const m = got[k]['seats:changed'].find((x) => x.eventId === ev.id);
    assert.ok(m, `${k} receives seats:changed`);
    assert.equal(m.seatsLeft, 4);
  }
  // only owner (+ staff) sees the booking
  assert.ok(got.s1['reservation:updated'].some((x) => x.id === r.id), 'owner gets own booking');
  assert.equal(got.s2['reservation:updated'].length, 0, 'other student gets NO booking updates');
  assert.equal(got.s2['reservation:created'].length, 0);
  assert.ok(got.staff['reservation:created'].some((x) => x.id === r.id));

  // staff confirms -> owner + staff notified, other student not
  await api('PATCH', `/reservations/${r.id}/status`, staff.token, { status: 'confirmed' });
  await sleep(250);
  assert.ok(got.s1['reservation:updated'].some((x) => x.status === 'confirmed'));
  assert.ok(got.staff['reservation:updated'].some((x) => x.status === 'confirmed'));
  assert.equal(got.s2['reservation:updated'].length, 0);

  // cancel -> seats released and broadcast
  await api('DELETE', `/reservations/${r.id}`, s1.token);
  await sleep(250);
  const last = got.s2['seats:changed'].filter((x) => x.eventId === ev.id).pop();
  assert.equal(last.seatsLeft, 6);
  Object.values(sock).forEach((s) => s.close());
});
