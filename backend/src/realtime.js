/**
 * Real-time gateway (design section 6). Socket.IO at /realtime.
 * Rooms: events (everyone), user:{id} (owner only), staff (staff + admin).
 * Clients cannot choose rooms: membership is decided by the server from the verified JWT.
 * All emits happen AFTER the DB transaction commits.
 */
const { Server } = require('socket.io');
const { verifyToken } = require('./middleware/auth');

function createRealtime(httpServer, { pubClient, subClient, corsOrigin } = {}) {
  const io = new Server(httpServer, {
    path: '/realtime',
    cors: { origin: corsOrigin || '*' },
  });

  if (pubClient && subClient) {
    const { createAdapter } = require('@socket.io/redis-adapter');
    io.adapter(createAdapter(pubClient, subClient));
  }

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      if (!token) throw new Error('missing token');
      socket.data.user = verifyToken(token);
      next();
    } catch (e) {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { id, role } = socket.data.user;
    socket.join('events');
    socket.join(`user:${id}`);
    if (role === 'staff' || role === 'admin') socket.join('staff');
  });

  const at = () => new Date().toISOString();

  return {
    io,
    seatsChanged: (eventId, seatsLeft, capacity) =>
      io.to('events').emit('seats:changed', { eventId, seatsLeft, capacity, at: at() }),
    eventCreated: (event) => io.to('events').emit('event:created', event),
    eventUpdated: (event) => io.to('events').emit('event:updated', event),
    eventDeleted: (eventId) => io.to('events').emit('event:deleted', { eventId }),
    reservationCreated: (reservation) => io.to('staff').emit('reservation:created', reservation),
    // owner + staff only; other students never receive it
    reservationUpdated: (reservation) =>
      io.to(`user:${reservation.studentId}`).to('staff').emit('reservation:updated', reservation),
    close: () => new Promise((resolve) => io.close(resolve)),
  };
}

/** No-op realtime used when no HTTP server is attached (unit scripts). */
const nullRealtime = new Proxy({}, { get: () => () => {} });

module.exports = { createRealtime, nullRealtime };
