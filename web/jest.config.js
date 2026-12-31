const nextJest = require('next/jest');
module.exports = nextJest({ dir: './' })({ testEnvironment: 'jsdom', testMatch: ['**/__tests__/**/*.test.tsx'] });
