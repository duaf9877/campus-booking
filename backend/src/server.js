const config = require('./config');
const { start } = require('./index');
const { pool } = require('./db');

start()
  .then(({ port, close }) => {
    console.log(`Campus Booking API listening on :${port} (redis: ${config.redisUrl ? 'on' : 'off, in-memory cache'})`);
    const shutdown = async () => { await close(); await pool.end(); process.exit(0); };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  })
  .catch((err) => { console.error('Failed to start:', err); process.exit(1); });
