// Creates demo users and events: admin / staff / student (password: pass1234)
const bcrypt = require('bcryptjs');
const { query, migrate, pool } = require('../src/db');

(async () => {
  await migrate();
  const hash = await bcrypt.hash('pass1234', 10);
  const users = [
    ['Admin User', 'admin@cui.edu', 'admin'],
    ['Staff User', 'staff1@cui.edu', 'staff'],
    ['Student One', 'student1@cui.edu', 'student'],
    ['Student Two', 'student2@cui.edu', 'student'],
  ];
  for (const [name, email, role] of users) {
    await query(
      `INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,$4)
       ON CONFLICT (email) DO NOTHING`, [name, email, hash, role]);
  }
  const staff = (await query(`SELECT id FROM users WHERE email='staff1@cui.edu'`)).rows[0].id;
  const has = (await query('SELECT count(*)::int n FROM events')).rows[0].n;
  if (!has) {
    const day = 86400000;
    const ev = [
      ['Career Fair 2026', 'Meet employers', 'Main Auditorium', 7, 200],
      ['AI Workshop', 'Hands-on intro to ML', 'CS Lab 3', 10, 30],
      ['Alumni Meetup', 'Networking evening', 'Cafeteria Hall', 14, 5],
    ];
    for (const [t, d, v, off, cap] of ev) {
      const s = new Date(Date.now() + off * day);
      await query(
        `INSERT INTO events (title,description,venue,starts_at,ends_at,capacity,seats_left,created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$6,$7)`,
        [t, d, v, s, new Date(s.getTime() + 3 * 3600000), cap, staff]);
    }
  }
  console.log('Seeded. Logins: admin@cui.edu, staff@cui.edu, student1@cui.edu, student2@cui.edu / pass1234');
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
