const { badRequest } = require('../errors');

/** validate(zodSchema, 'body' | 'query') -> replaces req[source] with the parsed value. */
module.exports = (schema, source = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    return next(badRequest('Invalid request', details));
  }
  req[source] = result.data;
  next();
};
