# CUI Campus Resource Booking Service

**Variant 1:** Catalogue resource A = **Event (seats)**, Booking resource B = **Reservation**,
409 rule = **No seats left**, live event = **`seats:changed`**. Roles: `student`, `staff`, `admin`.

Stack: Node.js + Express, PostgreSQL, Redis (cache + Socket.IO adapter), Socket.IO, JWT.

## Run with Docker (API + Postgres + Redis)
```
docker compose up --build
docker compose exec api node scripts/seed.js     # demo users + events
```
API: http://localhost:3000/api/v1 · Health: http://localhost:3000/health

## Run locally
```
cp .env.example .env        # set DATABASE_URL; leave REDIS_URL empty to use the in-memory cache
npm install
npm run seed                # applies schema + demo data
npm start
```
Demo logins (password `Password123!`): admin@cui.edu, staff@cui.edu, student1@cui.edu, student2@cui.edu

## Tests
Needs a Postgres database (default `postgres://campus:campus@localhost:5432/campus_test`, override with `DATABASE_URL`).
```
npm test
```
Covers auth, RBAC, ownership, caching, the state machine, a 10-way race for 3 seats (exactly 3 succeed, 7 get 409),
and real-time privacy (other students never receive your reservation updates).

## API summary (`/api/v1`)
| Method | URI | Who |
|---|---|---|
| POST | /auth/register, /auth/login, /auth/refresh | public |
| GET | /auth/me | any role |
| GET | /events, /events/:id | any role (cached) |
| POST, PUT, PATCH, DELETE | /events, /events/:id | staff, admin |
| POST | /reservations | student |
| GET | /reservations, /reservations/:id | student: own only; staff/admin: all |
| PATCH | /reservations/:id/status | student: cancel own; staff/admin: confirmed, completed, cancelled |
| DELETE | /reservations/:id | shorthand for cancel (state change, not a hard delete) |
| GET | /events/:eventId/reservations | staff, admin (nested) |
| GET, POST, PATCH | /users, /users/:id/role | admin |

Errors: `{ "error": { "code", "message", "details?" } }`. **409** codes: `SEATS_EXHAUSTED` ("No seats left"),
`DUPLICATE_RESERVATION`, `INVALID_TRANSITION`, `EVENT_CLOSED`, `CAPACITY_BELOW_HELD`, `HAS_ACTIVE_RESERVATIONS`, `EMAIL_TAKEN`.

## Real-time (Socket.IO, path `/realtime`)
```js
import { io } from "socket.io-client";
const socket = io("http://localhost:3000", { path: "/realtime", auth: { token: accessToken } });
socket.on("seats:changed", ({ eventId, seatsLeft, capacity, at }) => {});
socket.on("reservation:updated", (reservation) => {});   // your own bookings only
```
| Event | Room | Receivers |
|---|---|---|
| `seats:changed` | events | everyone |
| `event:created / updated / deleted` | events | everyone |
| `reservation:created` | staff | staff, admin |
| `reservation:updated` | user:{id} + staff | owner student + staff |

## Where the key rules live
- Atomic seat check (the 409): `src/services/reservationService.js` (`UPDATE events ... WHERE seats_left >= $n`)
- Forward-only state machine: same file, `TRANSITIONS`
- Caching (cache-aside, version key, live seat hash, single-flight): `src/cache.js`, `src/routes/events.js`
- RBAC: `src/middleware/auth.js` + route guards; ownership filters in the service
- Realtime rooms: `src/realtime.js`
