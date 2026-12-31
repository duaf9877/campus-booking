const http = require('http');
const config = require('./config');
const db = require('./db');
const { createApp } = require('./app');
const { createCache } = require('./cache');
const { createRealtime } = require('./realtime');

/** Boots DB, cache, HTTP and WebSocket. Returns { server, port, close }. */
async function start({ port = config.port, redisUrl = config.redisUrl } = {}) {
  if (config.autoMigrate) await db.migrate();

  let redis = null, pub = null, sub = null;
  if (redisUrl) {
    const Redis = require('ioredis');
    redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
    redis.on('error', (e) => console.warn('[redis]', e.message));
    pub = redis.duplicate();
    sub = redis.duplicate();
    pub.on('error', () => {}); sub.on('error', () => {});
  }

  const cache = createCache(redis);
  const server = http.createServer();
  const realtime = createRealtime(server, { pubClient: pub, subClient: sub, corsOrigin: config.corsOrigin });
  server.on('request', createApp({ cache, realtime }));

  await new Promise((resolve) => server.listen(port, resolve));
  const actualPort = server.address().port;

  return {
    server, port: actualPort, cache,
    close: async () => {
      await realtime.close(); // also closes the HTTP server
      for (const c of [redis, pub, sub]) if (c) c.disconnect();
    },
  };
}

module.exports = { start };
