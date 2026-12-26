const { HttpError } = require('./http');

const PROFESSIONS = [
  'Electrician', 'Plumber', 'Cleaner', 'Painter',
  'Gardener', 'Carpenter', 'Mechanic', 'Technician',
];
const ROLES = ['requester', 'worker'];
const JOB_STEPS = ['arriving', 'arrived', 'in_progress', 'completed'];

function id(value, label = 'id') {
  const text = String(value ?? '');
  const number = Number(text);
  if (!/^\d+$/.test(text) || number < 1 || !Number.isSafeInteger(number)) {
    throw new HttpError(400, `Valid ${label} is required`);
  }
  return number;
}

function text(value, label, max) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) throw new HttpError(400, `${label} is required`);
  if (trimmed.length > max) {
    throw new HttpError(400, `${label} must be ${max} characters or fewer`);
  }
  return trimmed;
}

function optionalText(value, label, max) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') throw new HttpError(400, `${label} is invalid`);
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new HttpError(400, `${label} must be ${max} characters or fewer`);
  }
  return trimmed;
}

function oneOf(value, label, allowed) {
  if (!allowed.includes(value)) {
    throw new HttpError(400, `${label} must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

function number(value, label, min, max) {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new HttpError(400, `${label} must be a number between ${min} and ${max}`);
  }
  return parsed;
}

function integer(value, label, min, max) {
  const parsed = number(value, label, min, max);
  if (!Number.isInteger(parsed)) throw new HttpError(400, `${label} must be a whole number`);
  return parsed;
}

function email(value) {
  const trimmed = text(value, 'Email', 255);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed)) {
    throw new HttpError(400, 'Enter a valid email address');
  }
  return trimmed;
}

function newPassword(value) {
  if (typeof value !== 'string' || value.length < 6) {
    throw new HttpError(400, 'Password must be at least 6 characters');
  }
  return value;
}

function date(value, label) {
  const valid = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value))
    && new Date(value).toISOString().startsWith(value);
  if (!valid) throw new HttpError(400, `${label} must be a valid date`);
  return value;
}

function time(value, label) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value)) {
    throw new HttpError(400, `${label} must be a valid time`);
  }
  return value;
}

// Checks the file's own signature. The app uploads without a useful MIME type.
function profilePicture(file) {
  if (!file) throw new HttpError(400, 'Profile picture is required');
  const hex = file.buffer.subarray(0, 8).toString('hex');
  if (!hex.startsWith('ffd8ff') && hex !== '89504e470d0a1a0a') {
    throw new HttpError(400, 'Only PNG and JPG/JPEG files are allowed');
  }
  return file.buffer;
}

module.exports = {
  PROFESSIONS, ROLES, JOB_STEPS,
  id, text, optionalText, oneOf, number, integer,
  email, newPassword, date, time, profilePicture,
};
