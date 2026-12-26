const crypto = require('crypto');
const dns = require('dns').promises;
const bcrypt = require('bcrypt');
const { poolPromise } = require('../config/db');
const { createToken } = require('../middleware/auth');
const { HttpError } = require('../utils/http');
const validate = require('../utils/validation');
const emailService = require('../services/emailService');

const MAX_RESET_ATTEMPTS = 5;

// Only a definite "no such record" counts as missing. A DNS outage shouldn't
// block signups.
async function hasDnsRecord(lookup) {
  try {
    return (await lookup).length > 0;
  } catch (err) {
    return !['ENOTFOUND', 'ENODATA'].includes(err.code);
  }
}

async function domainCanReceiveMail(domain) {
  return await hasDnsRecord(dns.resolveMx(domain))
    || await hasDnsRecord(dns.resolve4(domain));
}

// SIGNUP
exports.signup = async (req, res) => {
  const body = req.body || {};
  const fullName = validate.text(body.full_name, 'Full name', 100);
  const contactNumber = validate.text(body.contact_number, 'Phone number', 20);
  if (!/^03\d{9}$/.test(contactNumber)) {
    throw new HttpError(400, 'Enter phone like 03XXXXXXXXX');
  }
  const email = validate.email(body.email);
  const password = validate.newPassword(body.password);
  const role = validate.oneOf(body.role, 'Role', validate.ROLES);

  if (!await domainCanReceiveMail(email.split('@').pop())) {
    throw new HttpError(400, 'Email domain cannot receive mail or is invalid');
  }

  const alreadyExists = new HttpError(400, 'A user already exists with this phone number or email');
  const db = await poolPromise;

  const existing = await db.request()
    .input('contactNumber', contactNumber)
    .input('email', email)
    .query('SELECT id FROM users WHERE contact_number = @contactNumber OR email = @email');
  if (existing.recordset.length > 0) throw alreadyExists;

  const hashedPassword = await bcrypt.hash(password, 10);

  let result;
  try {
    result = await db.request()
      .input('fullName', fullName)
      .input('contactNumber', contactNumber)
      .input('email', email)
      .input('password', hashedPassword)
      .input('role', role)
      .query(`
        INSERT INTO users (full_name, contact_number, email, password, role, profile_picture, avg_rating)
        VALUES (@fullName, @contactNumber, @email, @password, @role, '', 0.0)
      `);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw alreadyExists;
    throw err;
  }

  res.json({
    message: 'User created successfully',
    userId: result.insertId,
    role,
    token: createToken(result.insertId, hashedPassword),
  });
};

exports.checkEmailExists = async (req, res) => {
  const email = validate.email(req.body?.email);
  const db = await poolPromise;
  const result = await db.request()
    .input('email', email)
    .query('SELECT id FROM users WHERE email = @email');
  res.json({ exists: result.recordset.length > 0 });
};

// REQUEST PASSWORD RESET OTP
exports.requestPasswordReset = async (req, res) => {
  const email = validate.email(req.body?.email);

  // Never return the code in the response: whoever asks would own the account.
  if (!emailService.isConfigured) {
    console.error('Password reset requested but EMAIL_* variables are not set');
    throw new HttpError(503, 'Password reset is unavailable right now. Please try again later.');
  }

  const otp = crypto.randomInt(100000, 1000000).toString();
  const db = await poolPromise;
  const result = await db.request()
    .input('otp', otp)
    .input('email', email)
    .query(`
      UPDATE users
      SET password_reset_code = @otp,
          password_reset_expires_at = DATE_ADD(NOW(), INTERVAL 10 MINUTE),
          password_reset_used = 0,
          password_reset_attempts = 0
      WHERE email = @email
    `);

  if (result.rowsAffected > 0) {
    await emailService.sendEmail(
      email,
      'Helpr password reset code',
      `Your Helpr password reset code is ${otp}. It expires in 10 minutes.`,
    );
  }

  res.json({ message: 'If this email is registered, a reset code has been sent to it.' });
};

// CONFIRM PASSWORD RESET WITH OTP
exports.confirmPasswordReset = async (req, res) => {
  const email = validate.email(req.body?.email);
  const otp = validate.text(req.body?.otp_code, 'OTP code', 10);
  const password = validate.newPassword(req.body?.password);
  const invalid = new HttpError(400, 'Invalid or expired code. Please check it or request a new one.');
  const db = await poolPromise;

  // Count the attempt before checking the code, so parallel guesses can't
  // get past the limit.
  const attempt = await db.request()
    .input('email', email)
    .input('maxAttempts', MAX_RESET_ATTEMPTS)
    .query(`
      UPDATE users
      SET password_reset_attempts = password_reset_attempts + 1
      WHERE email = @email
        AND password_reset_code IS NOT NULL
        AND password_reset_used = 0
        AND password_reset_expires_at > NOW()
        AND password_reset_attempts < @maxAttempts
    `);
  if (attempt.rowsAffected === 0) throw invalid;

  const hashedPassword = await bcrypt.hash(password, 10);
  const updated = await db.request()
    .input('hashedPassword', hashedPassword)
    .input('email', email)
    .input('otp', otp)
    .query(`
      UPDATE users
      SET password = @hashedPassword,
          password_reset_code = NULL,
          password_reset_used = 1
      WHERE email = @email
        AND password_reset_code = @otp
        AND password_reset_used = 0
        AND password_reset_expires_at > NOW()
    `);
  if (updated.rowsAffected === 0) throw invalid;

  res.json({ message: 'Password reset successful. Please log in with your new password.' });
};

// LOGIN
exports.login = async (req, res) => {
  const contactNumber = validate.text(req.body?.contact_number, 'Phone number', 20);
  const password = req.body?.password;
  if (typeof password !== 'string' || !password) {
    throw new HttpError(400, 'Password is required');
  }

  const incorrect = new HttpError(400, 'Incorrect phone number or password');
  const db = await poolPromise;
  const result = await db.request()
    .input('contactNumber', contactNumber)
    .query('SELECT id, full_name, role, password FROM users WHERE contact_number = @contactNumber');

  const user = result.recordset[0];
  if (!user || !user.password) throw incorrect;

  let passwordHash = user.password;
  if (passwordHash.startsWith('$2b$')) {
    if (!await bcrypt.compare(password, passwordHash)) throw incorrect;
  } else {
    // Old accounts stored in plain text are hashed on their next login
    if (password !== passwordHash) throw incorrect;
    passwordHash = await bcrypt.hash(password, 10);
    await db.request()
      .input('passwordHash', passwordHash)
      .input('id', user.id)
      .query('UPDATE users SET password = @passwordHash WHERE id = @id');
  }

  res.json({
    message: 'Login successful',
    token: createToken(user.id, passwordHash),
    user: { id: user.id, name: user.full_name, role: user.role },
  });
};
