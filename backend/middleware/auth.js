const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { poolPromise } = require('../config/db');
const { HttpError } = require('../utils/http');

const TOKEN_LIFETIME = '30d';

function secret() {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) {
    throw new Error('JWT_SECRET must be set to a random string of at least 32 characters');
  }
  return value;
}

// Ties a token to the current password, so a password reset signs out
// every existing session.
function passwordVersion(passwordHash) {
  return crypto.createHmac('sha256', secret())
    .update(passwordHash || '').digest('hex').slice(0, 16);
}

function createToken(userId, passwordHash) {
  return jwt.sign({ pv: passwordVersion(passwordHash) }, secret(), {
    subject: String(userId),
    expiresIn: TOKEN_LIFETIME,
    algorithm: 'HS256',
  });
}

async function requireAuth(req, res, next) {
  const expired = new HttpError(401, 'Please log in again');
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw expired;

  let payload;
  try {
    payload = jwt.verify(token, secret(), { algorithms: ['HS256'] });
  } catch {
    throw expired;
  }

  const db = await poolPromise;
  const result = await db.request()
    .input('id', payload.sub)
    .query('SELECT id, role, password FROM users WHERE id = @id');
  const user = result.recordset[0];
  if (!user || passwordVersion(user.password) !== payload.pv) throw expired;

  // Older accounts may be stored as "client"; everyone who isn't a worker
  // is a requester.
  req.user = { id: user.id, role: user.role === 'worker' ? 'worker' : 'requester' };
  next();
}

const requireRole = (role) => (req, res, next) => {
  if (req.user.role !== role) {
    throw new HttpError(403, `Only ${role}s can do this`);
  }
  next();
};

// For routes with a user id in the URL: only that user may call them.
function requireSelf(req, res, next) {
  if (req.params.id !== String(req.user.id)) {
    throw new HttpError(403, "You can't access another user's data");
  }
  next();
}

module.exports = { secret, createToken, requireAuth, requireRole, requireSelf };
