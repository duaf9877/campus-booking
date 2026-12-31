// Vercel entry point (no WebSockets on serverless)
const { createApp } = require('../src/app');
const { createCache } = require('../src/cache');
const noop = () => {};
const realtime = new Proxy({}, { get: () => noop });
const app = createApp({ cache: createCache(null), realtime });
app.set('trust proxy', 1);
module.exports = app;
