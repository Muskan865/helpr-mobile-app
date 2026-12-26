// Runs the real API against a throwaway MySQL database.
// See README.md for how to start one. Uses only TEST_DB_* variables, never
// the normal DB_* ones, so it can't touch a real database by accident.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

const connection = {
  host: process.env.TEST_DB_HOST || '127.0.0.1',
  port: Number(process.env.TEST_DB_PORT || 3307),
  user: process.env.TEST_DB_USER || 'root',
  password: process.env.TEST_DB_PASSWORD || 'helpr_test',
};
const database = `helpr_test_${process.pid}`;

process.env.DB_HOST = connection.host;
process.env.DB_PORT = String(connection.port);
process.env.DB_USER = connection.user;
process.env.DB_PASSWORD = connection.password;
process.env.DB_DATABASE = database;
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123';

const bcrypt = require('bcrypt');
const { pool } = require('../config/db');
const { createToken } = require('../middleware/auth');
const emailService = require('../services/emailService');
const app = require('../app');

let admin;
let server;
let base;
let sentEmails;
let nextPhone = 0;

before(async () => {
  console.log = () => {};
  admin = await mysql.createConnection({ ...connection, multipleStatements: true });
  await admin.query(`CREATE DATABASE ${database}; USE ${database};`);
  await admin.query(fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf8'));
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  server?.close();
  await pool.end();
  if (admin) {
    await admin.query(`DROP DATABASE IF EXISTS ${database}`);
    await admin.end();
  }
});

beforeEach(() => {
  sentEmails = [];
  emailService.isConfigured = true;
  emailService.sendEmail = async (to, subject, text) => { sentEmails.push({ to, text }); };
});

async function call(method, url, { token, body } = {}) {
  const isForm = body instanceof FormData;
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && !isForm && { 'Content-Type': 'application/json' }),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function ok(...args) {
  const res = await call(...args);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

async function createUser(role, { password = 'secret1' } = {}) {
  nextPhone += 1;
  const phone = `03${String(nextPhone).padStart(9, '0')}`;
  const email = `user${nextPhone}@example.com`;
  const hash = await bcrypt.hash(password, 4);
  const [user] = await pool.execute(
    'INSERT INTO users (full_name, contact_number, email, password, role) VALUES (?, ?, ?, ?, ?)',
    [`User ${nextPhone}`, phone, email, hash, role],
  );
  const result = { id: user.insertId, phone, email, token: createToken(user.insertId, hash) };
  if (role === 'worker') {
    await ok('PUT', `/profile/worker/${result.id}`, {
      token: result.token,
      body: { profession: 'Plumber', skills: 'pipes', experience_years: 3 },
    });
  }
  return result;
}

async function postRequest(requester) {
  await ok('POST', '/requester/request', {
    token: requester.token,
    body: {
      service_type: 'Plumber', description: 'Leak', date: '2030-01-02', time: '10:00:00', location: 'Karachi',
    },
  });
  const open = await ok('GET', `/requester/${requester.id}/requests/open`, { token: requester.token });
  return open[0].id;
}

const bidBody = (requestId) => ({
  request_id: requestId, bid_amount: 1500, bid_date: '2030-01-01', bid_time: '09:00:00',
});

async function placeBid(worker, requestId) {
  await ok('POST', `/worker/${worker.id}/place-bid`, { token: worker.token, body: bidBody(requestId) });
  const bids = await ok('GET', `/worker/${worker.id}/bids`, { token: worker.token });
  return bids[0].bid_id;
}

async function createJob(requester, worker) {
  const bidId = await placeBid(worker, await postRequest(requester));
  await ok('PUT', `/requester/bid/${bidId}/accept`, { token: requester.token });
  const jobs = await ok('GET', `/worker/${worker.id}/jobs`, { token: worker.token });
  return jobs[0].id;
}

async function completeJob(worker, jobId) {
  for (const status of ['arrived', 'in_progress', 'completed']) {
    await ok('PUT', `/worker/job/${jobId}/status`, { token: worker.token, body: { status } });
  }
}

test('every non-auth route rejects missing and invalid tokens', async () => {
  const routes = [
    ['GET', '/profile/user/1'], ['PUT', '/profile/worker/1'],
    ['POST', '/profile-completion/requester'], ['POST', '/profile-completion/worker'],
    ['GET', '/chat/1'], ['POST', '/chat/send'],
    ['GET', '/worker/requests'], ['GET', '/worker/1/jobs'], ['GET', '/worker/1/ratings'],
    ['DELETE', '/worker/bid/1'], ['PUT', '/worker/job/1/status'],
    ['GET', '/requester/1/bids'], ['PUT', '/requester/bid/1/accept'],
    ['GET', '/requester/worker/1/profile'], ['POST', '/requester/rating'],
  ];
  for (const [method, url] of routes) {
    assert.equal((await call(method, url)).status, 401, url);
    assert.equal((await call(method, url, { token: 'nonsense' })).status, 401, url);
  }
});

test('simultaneous signups each get their own id and a working token', async () => {
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => call('POST', '/auth/signup', {
    body: {
      full_name: `New ${i}`, contact_number: `0399900${String(i).padStart(4, '0')}`,
      email: `new${i}@gmail.com`, password: 'secret1', role: 'requester',
    },
  })));
  for (const [i, res] of results.entries()) {
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const profile = await ok('GET', `/profile/user/${res.body.userId}`, { token: res.body.token });
    assert.equal(profile.full_name, `New ${i}`);
  }
});

test('signup rejects bad roles, short passwords and duplicates', async () => {
  const existing = await createUser('requester');
  const valid = {
    full_name: 'A', contact_number: '03888888888', email: 'a@gmail.com', password: 'secret1', role: 'worker',
  };
  for (const change of [
    { role: 'admin' }, { password: '123' }, { contact_number: '12' }, { email: 'nope' },
    { contact_number: existing.phone },
  ]) {
    assert.equal((await call('POST', '/auth/signup', { body: { ...valid, ...change } })).status, 400);
  }
});

test('login works, and upgrades old plain-text passwords', async () => {
  const user = await createUser('requester');
  await pool.execute('UPDATE users SET password = ? WHERE id = ?', ['oldplain', user.id]);

  const login = (password) => call('POST', '/auth/login', { body: { contact_number: user.phone, password } });
  assert.equal((await login('wrong')).status, 400);
  const res = await login('oldplain');
  assert.equal(res.body.user.id, user.id);
  await ok('GET', `/profile/user/${user.id}`, { token: res.body.token });

  const [[row]] = await pool.query('SELECT password FROM users WHERE id = ?', [user.id]);
  assert.match(row.password, /^\$2b\$/);
  assert.equal((await login('oldplain')).status, 200);
});

test('repeated wrong passwords are rate limited', async () => {
  const user = await createUser('requester');
  const statuses = [];
  for (let i = 0; i < 11; i += 1) {
    statuses.push((await call('POST', '/auth/login', {
      body: { contact_number: user.phone, password: 'wrong' },
    })).status);
  }
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(400));
  assert.equal(statuses[10], 429);
});

test('password reset emails the code, never returns it, and signs out old sessions', async () => {
  const user = await createUser('requester');
  const res = await ok('POST', '/auth/request-password-reset', { body: { email: user.email } });
  const code = sentEmails[0].text.match(/\d{6}/)[0];
  assert.ok(!JSON.stringify(res).includes(code));

  const confirm = { email: user.email, otp_code: code, password: 'brandnew' };
  await ok('POST', '/auth/confirm-password-reset', { body: confirm });
  assert.equal((await call('POST', '/auth/confirm-password-reset', { body: confirm })).status, 400);
  assert.equal((await call('GET', `/profile/user/${user.id}`, { token: user.token })).status, 401);
  await ok('POST', '/auth/login', { body: { contact_number: user.phone, password: 'brandnew' } });
});

test('a reset code stops working after five wrong guesses, even sent in parallel', async () => {
  const user = await createUser('requester');
  await ok('POST', '/auth/request-password-reset', { body: { email: user.email } });
  const code = sentEmails[0].text.match(/\d{6}/)[0];
  const guess = (otp) => call('POST', '/auth/confirm-password-reset', {
    body: { email: user.email, otp_code: otp, password: 'hacked1' },
  });
  await Promise.all(Array.from({ length: 5 }, () => guess('000000')));
  assert.equal((await guess(code)).status, 400);
});

test('expired codes fail, unknown emails look the same, and no email setup means 503', async () => {
  const user = await createUser('requester');
  const known = await ok('POST', '/auth/request-password-reset', { body: { email: user.email } });
  const unknown = await ok('POST', '/auth/request-password-reset', { body: { email: 'nobody@example.com' } });
  assert.deepEqual(known, unknown);
  assert.equal(sentEmails.length, 1);

  await pool.execute('UPDATE users SET password_reset_expires_at = NOW() - INTERVAL 1 SECOND WHERE id = ?', [user.id]);
  const otp = sentEmails[0].text.match(/\d{6}/)[0];
  assert.equal((await call('POST', '/auth/confirm-password-reset', {
    body: { email: user.email, otp_code: otp, password: 'secret2' },
  })).status, 400);

  emailService.isConfigured = false;
  assert.equal((await call('POST', '/auth/request-password-reset', { body: { email: user.email } })).status, 503);
});

test("users can't reach each other's data or the other role's actions", async () => {
  const [requester, other, worker] = [
    await createUser('requester'), await createUser('requester'), await createUser('worker'),
  ];
  const as = (user) => ({ token: user.token });
  assert.equal((await call('GET', `/profile/user/${requester.id}`, as(other))).status, 403);
  assert.equal((await call('GET', `/requester/${requester.id}/bids`, as(other))).status, 403);
  assert.equal((await call('GET', `/worker/${worker.id}/jobs`, as(requester))).status, 403);
  assert.equal((await call('POST', '/requester/request', { ...as(worker), body: {} })).status, 403);
});

test('only the requester can accept, only the bidder can cancel', async () => {
  const [requester, other, worker, rival] = [
    await createUser('requester'), await createUser('requester'),
    await createUser('worker'), await createUser('worker'),
  ];
  const bidId = await placeBid(worker, await postRequest(requester));
  assert.equal((await call('PUT', `/requester/bid/${bidId}/accept`, { token: other.token })).status, 404);
  assert.equal((await call('DELETE', `/worker/bid/${bidId}`, { token: rival.token })).status, 404);
  await ok('DELETE', `/worker/bid/${bidId}`, { token: worker.token });
});

test('accepting bids at the same time creates exactly one job', async () => {
  const requester = await createUser('requester');
  const workers = [await createUser('worker'), await createUser('worker')];
  const requestId = await postRequest(requester);
  const bids = [await placeBid(workers[0], requestId), await placeBid(workers[1], requestId)];

  const results = await Promise.all([bids[0], bids[0], bids[1], bids[1]]
    .map((id) => call('PUT', `/requester/bid/${id}/accept`, { token: requester.token })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400, 400, 400]);

  const [jobs] = await pool.query('SELECT id FROM job WHERE request_id = ?', [requestId]);
  assert.equal(jobs.length, 1);
  const [statuses] = await pool.query('SELECT status FROM bid WHERE request_id = ? ORDER BY status', [requestId]);
  assert.deepEqual(statuses.map((b) => b.status), ['accepted', 'rejected']);
});

test('bids are validated and limited to one per worker', async () => {
  const [requester, worker] = [await createUser('requester'), await createUser('worker')];
  const requestId = await postRequest(requester);
  const bid = (change) => call('POST', `/worker/${worker.id}/place-bid`, {
    token: worker.token, body: { ...bidBody(requestId), ...change },
  });
  for (const change of [{ bid_amount: -5 }, { bid_amount: 'x' }, { bid_date: '2030-02-31' }, { bid_time: '25:00' }]) {
    assert.equal((await bid(change)).status, 400, JSON.stringify(change));
  }
  const results = await Promise.all([bid({}), bid({}), bid({})]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400, 400]);
});

test('jobs move one step at a time, by their own worker', async () => {
  const [requester, worker, rival] = [
    await createUser('requester'), await createUser('worker'), await createUser('worker'),
  ];
  const jobId = await createJob(requester, worker);
  const move = (user, status) => call('PUT', `/worker/job/${jobId}/status`, { token: user.token, body: { status } });
  assert.equal((await move(worker, 'completed')).status, 400);
  assert.equal((await move(worker, 'banana')).status, 400);
  assert.equal((await move(rival, 'arrived')).status, 404);
  assert.equal((await move(worker, 'arrived')).status, 200);
});

test('chat is private to the job, and the sender comes from the token', async () => {
  const [requester, worker, stranger] = [
    await createUser('requester'), await createUser('worker'), await createUser('requester'),
  ];
  const jobId = await createJob(requester, worker);
  await ok('POST', '/chat/send', {
    token: requester.token, body: { jobId, senderId: worker.id, content: 'Hello' },
  });
  const messages = await ok('GET', `/chat/${jobId}`, { token: worker.token });
  assert.equal(messages[0].sender_id, requester.id);

  await ok('POST', '/chat/send', { token: worker.token, body: { jobId, content: 'Hi back' } });
  const newer = await ok('GET', `/chat/${jobId}?after=${messages[0].id}`, { token: requester.token });
  assert.deepEqual(newer.map((m) => m.content), ['Hi back']);
  assert.equal((await call('GET', `/chat/${jobId}?after=x`, { token: requester.token })).status, 400);
  assert.equal((await call('GET', `/chat/${jobId}`, { token: stranger.token })).status, 404);
  assert.equal((await call('POST', '/chat/send', {
    token: stranger.token, body: { jobId, content: 'Hi' },
  })).status, 404);
});

test('both sides rate once per job, and repeat jobs can be rated again', async () => {
  const [requester, worker, stranger] = [
    await createUser('requester'), await createUser('worker'), await createUser('requester'),
  ];
  const rate = (user, jobId, rating) => call('POST', user === worker ? '/worker/review' : '/requester/rating', {
    token: user.token, body: { job_id: jobId, rating, comment: 'ok' },
  });

  const first = await createJob(requester, worker);
  assert.equal((await rate(requester, first, 5)).status, 400, 'not completed yet');
  await completeJob(worker, first);
  assert.equal((await rate(stranger, first, 1)).status, 404);
  assert.equal((await rate(requester, first, 6)).status, 400);
  assert.equal((await rate(requester, first, 5)).status, 200);
  assert.equal((await rate(requester, first, 1)).status, 400);
  assert.equal((await rate(worker, first, 4)).status, 200);
  assert.equal((await rate(worker, first, 4)).status, 400);

  const second = await createJob(requester, worker);
  await completeJob(worker, second);
  const active = await ok('GET', `/requester/${requester.id}/active-jobs`, { token: requester.token });
  assert.deepEqual(active.map((j) => j.job_id), [second], 'only the unrated job is left');
  assert.equal((await rate(requester, second, 2)).status, 200);

  const history = await ok('GET', `/requester/${requester.id}/job-history`, { token: requester.token });
  assert.deepEqual(history.map((j) => [j.job_id, j.my_rating]).sort(), [[first, 5], [second, 2]].sort());

  const profile = await ok('GET', `/requester/worker/${worker.id}/profile`, { token: requester.token });
  assert.equal(profile.avg_rating, 3.5);
  assert.equal(profile.past_jobs, 2);
});

test('photos load separately as images, and non-images are refused', async () => {
  const worker = await createUser('worker');
  const upload = (bytes) => {
    const body = new FormData();
    body.set('profession', 'Plumber');
    body.set('skills', 'pipes');
    body.set('experience_years', '4');
    body.set('profile_picture', new Blob([bytes]), 'me.png');
    return call('POST', '/profile-completion/worker', { token: worker.token, body });
  };
  const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
  assert.equal((await upload(Buffer.from('<script>'))).status, 400);
  assert.equal((await upload(png)).status, 200);

  const picture = (id, token) => fetch(`${base}/profile/user/${id}/picture`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const requester = await createUser('requester');
  const res = await picture(worker.id, requester.token);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), png);

  // Requesters' photos stay private, and having no photo is a plain 404
  await pool.execute('UPDATE users SET profile_picture = ? WHERE id = ?', [png, requester.id]);
  assert.equal((await picture(requester.id, requester.token)).status, 200);
  assert.equal((await picture(requester.id, worker.token)).status, 404);
  assert.equal((await picture((await createUser('worker')).id, worker.token)).status, 404);

  for (const url of [
    `/requester/worker/${worker.id}/profile`, `/worker/${worker.id}/profile`, `/profile/user/${worker.id}`,
  ]) {
    assert.ok(!('profile_picture' in await ok('GET', url, { token: worker.token })), url);
  }
});
