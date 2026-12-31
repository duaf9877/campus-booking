const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const config = require('./config');
const { notFoundHandler, errorHandler } = require('./errors');
const reservationService = require('./services/reservationService');

function createApp({ cache, realtime }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json({ limit: '100kb' }));
  app.use(rateLimit({ windowMs: 60_000, limit: config.rateLimitMax, standardHeaders: true, legacyHeaders: false }));

  const service = reservationService({ cache, realtime });

  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api/v1/auth',
    rateLimit({ windowMs: 15 * 60_000, limit: config.rateLimitAuthMax, standardHeaders: true, legacyHeaders: false }),
    require('./routes/auth'));
  app.use(['/api/v1/events', '/api/v1/resources'], require('./routes/events')({ cache, realtime }));
  app.use(['/api/v1/reservations', '/api/v1/bookings'], require('./routes/reservations')({ service }));
  app.use('/api/v1/users', require('./routes/users'));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
