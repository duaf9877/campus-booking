const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const config = require('../config');
const db = require('../db');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { wrap, AppError, unauthorized } = require('../errors');
const { toUser } = require('../serializers');

const router = express.Router();

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function issueTokens(user) {
  const accessToken = jwt.sign({ role: user.role }, config.jwtSecret, { subject: user.id, expiresIn: config.accessTtl });
  const refreshToken = crypto.randomBytes(48).toString('hex');
  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + ($3 || ' days')::interval)`,
    [user.id, sha256(refreshToken), String(config.refreshTtlDays)]
  );
  return { accessToken, refreshToken };
}

const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(8).max(100),
});
const loginSchema = z
  .object({ username: z.string().trim().optional(), email: z.string().trim().optional(), password: z.string().min(1) })
  .refine((v) => v.username || v.email, { message: 'username is required', path: ['username'] });
const refreshSchema = z.object({ refreshToken: z.string().min(10) });

router.post('/register', validate(registerSchema), wrap(async (req, res) => {
  const { name, email, password } = req.body;
  const hash = await bcrypt.hash(password, 10);
  try {
    // public self-registration ALWAYS creates a student
    const { rows } = await db.query(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,'student') RETURNING *`,
      [name, email, hash]
    );
    res.status(201).json({ user: toUser(rows[0]) });
  } catch (e) {
    if (e.code === '23505') throw new AppError(409, 'EMAIL_TAKEN', 'Email is already registered');
    throw e;
  }
}));

router.post('/login', validate(loginSchema), wrap(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM users WHERE email = $1', [(req.body.email || (req.body.username.includes('@') ? req.body.username : `${req.body.username}@cui.edu`)).toLowerCase()]);
  const user = rows[0];
  const ok = user && (await bcrypt.compare(req.body.password, user.password_hash));
  if (!ok) throw unauthorized('Invalid email or password');
  const tokens = await issueTokens(user);
  res.json({ ...tokens, user: toUser(user) });
}));

// Refresh-token rotation: old token is revoked, role is re-read from the DB.
router.post('/refresh', validate(refreshSchema), wrap(async (req, res) => {
  const hash = sha256(req.body.refreshToken);
  const { rows } = await db.query(
    `UPDATE refresh_tokens SET revoked = true
      WHERE token_hash = $1 AND revoked = false AND expires_at > now()
      RETURNING user_id`, [hash]);
  if (!rows[0]) throw unauthorized('Invalid or expired refresh token');
  const u = await db.query('SELECT * FROM users WHERE id = $1', [rows[0].user_id]);
  if (!u.rows[0]) throw unauthorized();
  res.json(await issueTokens(u.rows[0]));
}));

router.get('/me', authenticate, wrap(async (req, res) => {
  const { rows } = await db.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!rows[0]) throw unauthorized();
  res.json({ user: toUser(rows[0]) });
}));

module.exports = router;
