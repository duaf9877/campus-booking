const jwt = require('jsonwebtoken');
const config = require('../config');
const { unauthorized, forbidden } = require('../errors');

function verifyToken(token) {
  const payload = jwt.verify(token, config.jwtSecret);
  return { id: payload.sub, role: payload.role };
}

/** Verifies the Bearer JWT and sets req.user = { id, role }. */
function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return next(unauthorized());
  try {
    req.user = verifyToken(token);
    next();
  } catch (e) {
    next(unauthorized('Invalid or expired token'));
  }
}

/** Role guard: authorize('staff','admin'). Must run after authenticate. */
const authorize = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : next(forbidden());

const isStaff = (user) => user.role === 'staff' || user.role === 'admin';

module.exports = { authenticate, authorize, verifyToken, isStaff };
