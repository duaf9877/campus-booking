const { migrate, pool } = require('../src/db');
migrate().then(() => { console.log('Schema applied.'); return pool.end(); })
  .catch((e) => { console.error(e); process.exit(1); });
