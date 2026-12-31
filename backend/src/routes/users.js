const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const db = require('../db');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const { wrap, AppError, notFound } = require('../errors');
const { toUser } = require('../serializers');

const router = express.Router();
router.use(authenticate, authorize('admin'));

const role = z.enum(['student', 'staff', 'admin']);
const listQuery = z.object({
  role: role.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(100),
  role,
});

router.get('/', validate(listQuery, 'query'), wrap(async (req, res) => {
  const { role: r, page, limit } = req.query;
  const params = r ? [r] : [];
  const where = r ? 'WHERE role = $1' : '';
  const total = await db.query(`SELECT count(*)::int AS n FROM users ${where}`, params);
  const { rows } = await db.query(
    `SELECT * FROM users ${where} ORDER BY created_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
  res.json({ data: rows.map(toUser), page, limit, total: total.rows[0].n });
}));

router.post('/', validate(createSchema), wrap(async (req, res) => {
  const { name, email, password, role: r } = req.body;
  try {
    const { rows } = await db.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING *',
      [name, email, await bcrypt.hash(password, 10), r]);
    res.status(201).json({ user: toUser(rows[0]) });
  } catch (e) {
    if (e.code === '23505') throw new AppError(409, 'EMAIL_TAKEN', 'Email is already registered');
    throw e;
  }
}));

router.patch('/:id/role', validate(z.object({ role }) ), wrap(async (req, res) => {
  const { rows } = await db.query(
    'UPDATE users SET role = $2, updated_at = now() WHERE id = $1 RETURNING *', [req.params.id, req.body.role]);
  if (!rows[0]) throw notFound('User');
  res.json({ user: toUser(rows[0]) });
}));

module.exports = router;
