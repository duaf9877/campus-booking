require('dotenv').config();

const isProd = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET || 'dev-secret-change-me';
if (isProd && jwtSecret === 'dev-secret-change-me') {
  throw new Error('JWT_SECRET must be set in production');
}

module.exports = {
  isProd,
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL || 'postgres://campus:campus@localhost:5432/campus',
  redisUrl: process.env.REDIS_URL || '',
  jwtSecret,
  accessTtl: process.env.ACCESS_TTL || '15m',
  refreshTtlDays: Number(process.env.REFRESH_TTL_DAYS) || 7,
  corsOrigin: process.env.CORS_ORIGIN || '*',
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX) || 300,
  rateLimitAuthMax: Number(process.env.RATE_LIMIT_AUTH_MAX) || 20,
  autoMigrate: process.env.AUTO_MIGRATE !== 'false',
};
