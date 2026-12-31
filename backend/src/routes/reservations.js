const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const { wrap, notFound } = require('../errors');

const UUID = z.string().uuid();
const createSchema = z.object({ eventId: UUID, seats: z.number().int().min(1).max(5).default(1) });
const listQuery = z.object({
  status: z.enum(['pending', 'confirmed', 'completed', 'cancelled']).optional(),
  eventId: UUID.optional(),
  studentId: UUID.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const statusSchema = z.object({
  status: z.enum(['pending', 'confirmed', 'completed', 'cancelled']),
  reason: z.string().max(255).optional(),
});

module.exports = ({ service }) => {
  const router = express.Router();
  router.use(authenticate);

  const checkId = (req, res, next) => (UUID.safeParse(req.params.id).success ? next() : next(notFound('Reservation')));

  router.get('/mine', authorize('student'), validate(listQuery, 'query'), wrap(async (req, res) => {
    res.json(await service.list(req.user, req.query));
  }));

  router.post('/', authorize('student'), (req, res, next) => {
    if (req.body?.resourceId) { req.body.eventId = req.body.resourceId; delete req.body.resourceId; }
    next();
  }, validate(createSchema), wrap(async (req, res) => {
    res.status(201).json({ reservation: await service.create(req.user, req.body) });
  }));

  router.get('/', validate(listQuery, 'query'), wrap(async (req, res) => {
    res.json(await service.list(req.user, req.query));
  }));

  router.get('/:id', checkId, wrap(async (req, res) => {
    res.json({ reservation: await service.get(req.user, req.params.id) });
  }));

  router.patch('/:id/status', checkId, authorize('staff', 'admin'), validate(statusSchema), wrap(async (req, res) => {
    const r = await service.changeStatus(req.user, req.params.id, req.body.status, req.body.reason);
    res.json({ reservation: r });
  }));

  // Shorthand for cancelling: a state change, never a hard delete
  router.delete('/:id', checkId, wrap(async (req, res) => {
    await service.changeStatus(req.user, req.params.id, 'cancelled');
    res.status(204).end();
  }));

  return router;
};
