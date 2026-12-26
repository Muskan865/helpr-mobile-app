const { poolPromise, withTransaction } = require('../config/db');
const { HttpError } = require('../utils/http');
const validate = require('../utils/validation');
const { rateJob } = require('../services/ratingService');

// bid.worker_id and job.worker_id hold worker.id, while the app identifies
// people by users.id. This returns the worker row for the logged-in user.
async function getWorkerRow(db, userId) {
  const result = await db.request()
    .input('userId', userId)
    .query('SELECT id, profession, skills FROM worker WHERE user_id = @userId');
  if (result.recordset.length === 0) {
    throw new HttpError(404, 'Please complete your worker profile first');
  }
  return result.recordset[0];
}

// ===================== GET WORKER JOBS =====================
exports.getWorkerJobs = async (req, res) => {
  const db = await poolPromise;
  const worker = await getWorkerRow(db, req.user.id);

  const result = await db.request()
    .input('workerId', worker.id)
    .query(`
      SELECT
        j.id,
        j.request_id,
        j.worker_id,
        j.status,
        sr.service_type,
        sr.description,
        sr.location,
        sr.date,
        sr.time,
        u.full_name AS client_name,
        u.id AS client_id,
        b.bid_amount
      FROM job j
      JOIN service_request sr ON j.request_id = sr.id
      JOIN users u ON sr.requester_id = u.id
      LEFT JOIN bid b
        ON b.request_id = j.request_id
       AND b.worker_id = j.worker_id
       AND b.status = 'accepted'
      WHERE j.worker_id = @workerId
      ORDER BY j.id DESC
    `);
  res.json(result.recordset);
};

// ===================== GET WORKER BIDS =====================
exports.getWorkerBids = async (req, res) => {
  const db = await poolPromise;
  const worker = await getWorkerRow(db, req.user.id);

  const result = await db.request()
    .input('workerId', worker.id)
    .query(`
      SELECT
        b.id AS bid_id,
        b.request_id,
        b.worker_id,
        b.bid_amount,
        b.status AS bid_status,
        r.requester_id,
        r.service_type,
        r.description,
        r.date,
        r.time,
        r.location
      FROM bid b
      JOIN service_request r ON b.request_id = r.id
      WHERE b.worker_id = @workerId
        AND NOT EXISTS (
          SELECT 1
          FROM job j
          WHERE j.request_id = b.request_id
            AND j.worker_id = b.worker_id
            AND LOWER(j.status) = 'completed'
        )
      ORDER BY b.id DESC
    `);
  res.json(result.recordset);
};

// ===================== GET WORKER PROFILE =====================
exports.getWorkerProfile = async (req, res) => {
  const db = await poolPromise;
  const result = await db.request()
    .input('userId', req.user.id)
    .query(`
      SELECT u.full_name, u.avg_rating,
             w.profession, w.skills, w.experience_years
      FROM worker w
      JOIN users u ON w.user_id = u.id
      WHERE w.user_id = @userId
    `);

  const profile = result.recordset[0];
  if (!profile) throw new HttpError(404, 'Please complete your worker profile first');
  res.json(profile);
};

// ===================== GET ALL REQUESTS =====================
exports.getAllRequests = async (req, res) => {
  const db = await poolPromise;
  const result = await db.request()
    .query(`SELECT * FROM service_request WHERE status = 'open'`);
  res.json(result.recordset);
};

// ===================== GET MATCHING REQUESTS =====================
exports.getMatchingRequests = async (req, res) => {
  const db = await poolPromise;
  const worker = await getWorkerRow(db, req.user.id);

  const profession = (worker.profession || '').toLowerCase();
  const skills = (worker.skills || '').toLowerCase().split(',').map((s) => s.trim());
  const terms = [profession, ...skills].filter(Boolean);

  const result = await db.request()
    .input('workerId', worker.id)
    .query(`
      SELECT * FROM service_request r
      WHERE r.status = 'open'
        AND NOT EXISTS (
          SELECT 1 FROM bid b
          WHERE b.request_id = r.id AND b.worker_id = @workerId
        )
    `);

  res.json(result.recordset.filter((request) => {
    const serviceType = (request.service_type || '').toLowerCase();
    return terms.some((term) => serviceType.includes(term));
  }));
};

// ===================== PLACE BID =====================
exports.placeBid = async (req, res) => {
  const requestId = validate.id(req.body?.request_id, 'request id');
  const amount = validate.number(req.body?.bid_amount, 'Bid amount', 1, 10000000);
  const bidDate = validate.date(req.body?.bid_date, 'Bid date');
  const bidTime = validate.time(req.body?.bid_time, 'Bid time');

  await withTransaction(async (tx) => {
    const worker = await getWorkerRow(tx, req.user.id);

    // The lock stops a bid landing while the request is being closed, and
    // makes simultaneous duplicate bids wait for each other.
    const request = await tx.request().input('requestId', requestId)
      .query('SELECT status FROM service_request WHERE id = @requestId FOR UPDATE');
    if (request.recordset.length === 0) throw new HttpError(404, 'Service request not found');
    if (request.recordset[0].status !== 'open') {
      throw new HttpError(400, 'This service request is already closed');
    }

    const existing = await tx.request()
      .input('requestId', requestId)
      .input('workerId', worker.id)
      .query('SELECT id FROM bid WHERE request_id = @requestId AND worker_id = @workerId FOR UPDATE');
    if (existing.recordset.length > 0) {
      throw new HttpError(400, 'You have already bid on this request');
    }

    await tx.request()
      .input('requestId', requestId)
      .input('workerId', worker.id)
      .input('amount', amount)
      .input('bidDate', bidDate)
      .input('bidTime', bidTime)
      .query(`
        INSERT INTO bid (request_id, worker_id, bid_amount, bid_date, bid_time, status)
        VALUES (@requestId, @workerId, @amount, @bidDate, @bidTime, 'pending')
      `);
  });

  res.json({ success: true, message: 'Bid placed successfully' });
};

// ===================== CANCEL BID =====================
exports.cancelBid = async (req, res) => {
  const bidId = validate.id(req.params.id, 'bid id');
  const db = await poolPromise;
  const worker = await getWorkerRow(db, req.user.id);

  const deleted = await db.request()
    .input('bidId', bidId)
    .input('workerId', worker.id)
    .query(`DELETE FROM bid WHERE id = @bidId AND worker_id = @workerId AND status = 'pending'`);

  if (deleted.rowsAffected === 0) {
    const bid = await db.request()
      .input('bidId', bidId)
      .input('workerId', worker.id)
      .query('SELECT id FROM bid WHERE id = @bidId AND worker_id = @workerId');
    if (bid.recordset.length === 0) throw new HttpError(404, 'Bid not found');
    throw new HttpError(400, 'Only pending bids can be cancelled');
  }
  res.json({ message: 'Bid cancelled successfully' });
};

// ===================== UPDATE JOB STATUS =====================
exports.updateJobStatus = async (req, res) => {
  const jobId = validate.id(req.params.id, 'job id');
  const status = validate.oneOf(req.body?.status, 'Status', validate.JOB_STEPS);

  await withTransaction(async (tx) => {
    const worker = await getWorkerRow(tx, req.user.id);
    const result = await tx.request()
      .input('jobId', jobId)
      .input('workerId', worker.id)
      .query('SELECT status FROM job WHERE id = @jobId AND worker_id = @workerId FOR UPDATE');
    const job = result.recordset[0];
    if (!job) throw new HttpError(404, 'Job not found');

    // Jobs move one step at a time. An unknown old status has index -1, so it
    // restarts at the first step, which matches the app.
    const current = validate.JOB_STEPS.indexOf((job.status || '').toLowerCase());
    if (validate.JOB_STEPS.indexOf(status) !== current + 1) {
      throw new HttpError(400, `Job can't change from ${job.status} to ${status}`);
    }

    await tx.request()
      .input('jobId', jobId)
      .input('status', status)
      .query('UPDATE job SET status = @status WHERE id = @jobId');
  });

  res.json({ message: 'Status updated' });
};

// ===================== RATE THE CLIENT =====================
exports.submitReview = async (req, res) => {
  await rateJob(req.user, req.body);
  res.json({ message: 'Review submitted' });
};

// ===================== GET WORKER RATINGS =====================
exports.getWorkerRatings = async (req, res) => {
  const userId = validate.id(req.params.id, 'worker id');
  const db = await poolPromise;
  const result = await db.request()
    .input('userId', userId)
    .query(`
      SELECT rr.id, rr.rating, rr.comment, u.full_name AS reviewer_name
      FROM rating_review rr
      JOIN users u ON rr.reviewer_id = u.id
      WHERE rr.reviewee_id = @userId
      ORDER BY rr.id DESC
    `);
  res.json(result.recordset);
};
