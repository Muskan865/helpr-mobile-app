const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const MINUTE = 60 * 1000;

const limiter = (options) => rateLimit({
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many attempts. Please try again later.' },
  ...options,
});

// Limits by the account being targeted, falling back to the caller's IP.
const byField = (field) => (req) => {
  const value = req.body?.[field];
  return typeof value === 'string' && value.trim()
    ? `${field}:${value.trim().toLowerCase()}`
    : ipKeyGenerator(req.ip);
};

module.exports = {
  // Generous, because many phones can share one mobile-network IP.
  authByIp: limiter({ windowMs: 15 * MINUTE, limit: 200 }),
  loginByAccount: limiter({
    windowMs: 15 * MINUTE,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: byField('contact_number'),
  }),
  resetByEmail: limiter({
    windowMs: 60 * MINUTE,
    limit: 5,
    keyGenerator: byField('email'),
  }),
};
