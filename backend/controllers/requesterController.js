const { poolPromise, withTransaction } = require('../config/db');
const { HttpError } = require('../utils/http');
const validate = require('../utils/validation');
const { rateJob } = require('../services/ratingService');

// bid.worker_id and job.worker_id hold worker.id. The API returns the worker's
// users.id as worker_id.

exports.getRequesterJobs = async (req, res) => {
  const db = await poolPromise;
  const result = await db.request()
    .input('requesterId', req.user.id)
    .query(`
      SELECT
        j.id          AS job_id,
        j.status      AS job_status,
        w.user_id     AS worker_id,
        u.full_name   AS worker_name,
        sr.service_type,
        sr.description,
        sr.date,
        sr.location
      FROM job j
      JOIN service_request sr ON j.request_id = sr.id
      JOIN worker w ON j.worker_id = w.id
      JOIN users u ON w.user_id = u.id
      WHERE sr.requester_id = @requesterId
        AND LOWER(j.status) <> 'completed'
    `);
  res.json(result.recordset);
};

exports.postServiceRequest = async (req, res) => {
  const body = req.body || {};
  const serviceType = validate.oneOf(body.service_type, 'Service type', validate.PROFESSIONS);
  const description = validate.text(body.description, 'Description', 2000);
  const date = validate.date(body.date, 'Date');
  const time = validate.time(body.time, 'Time');
  const location = validate.text(body.location, 'Location', 255);

  const db = await poolPromise;
  await db.request()
    .input('requesterId', req.user.id)
    .input('serviceType', serviceType)
    .input('description', description)
    .input('date', date)
    .input('time', time)
    .input('location', location)
    .query(`
      INSERT INTO service_request (requester_id, service_type, description, date, time, location, status)
      VALUES (@requesterId, @serviceType, @description, @date, @time, @location, 'open')
    `);
  res.json({ message: 'Service request posted successfully' });
};

exports.getRequesterBids = async (req, res) => {
  const db = await poolPromise;
  const result = await db.request()
    .input('requesterId', req.user.id)
    .query(`
      SELECT
        b.id AS bid_id,
        b.bid_amount,
        b.bid_date,
        b.bid_time,
        b.status AS bid_status,
        sr.id AS request_id,
        sr.service_type,
        sr.description,
        sr.date AS request_date,
        sr.time AS request_time,
        sr.location,
        sr.status AS request_status,
        u.id AS worker_user_id,
        u.full_name AS worker_name,
        u.avg_rating AS worker_rating,
        w.profession,
        (SELECT COUNT(*) FROM job j WHERE j.worker_id = w.id AND LOWER(j.status) = 'completed') AS past_jobs
      FROM bid b
      JOIN service_request sr ON b.request_id = sr.id
      JOIN worker w ON b.worker_id = w.id
      JOIN users u ON w.user_id = u.id
      WHERE sr.requester_id = @requesterId
        AND sr.status = 'open'
        AND b.status = 'pending'
    `);
  res.json(result.recordset);
};

exports.acceptBid = async (req, res) => {
  const bidId = validate.id(req.params.id, 'bid id');

  await withTransaction(async (tx) => {
    const found = await tx.request().input('bidId', bidId)
      .query('SELECT request_id FROM bid WHERE id = @bidId');
    if (found.recordset.length === 0) throw new HttpError(404, 'Bid not found');
    const requestId = found.recordset[0].request_id;

    // Lock the request first: a second accept waits here, then sees it closed
    const request = await tx.request()
      .input('requestId', requestId)
      .input('requesterId', req.user.id)
      .query(`
        SELECT status FROM service_request
        WHERE id = @requestId AND requester_id = @requesterId
        FOR UPDATE
      `);
    if (request.recordset.length === 0) throw new HttpError(404, 'Bid not found');
    if (request.recordset[0].status !== 'open') {
      throw new HttpError(400, 'This service request is already closed');
    }

    // Read again under a lock, as the worker may have just cancelled it
    const locked = await tx.request().input('bidId', bidId)
      .query('SELECT worker_id, status FROM bid WHERE id = @bidId FOR UPDATE');
    const bid = locked.recordset[0];
    if (!bid) throw new HttpError(404, 'Bid not found');
    if (bid.status !== 'pending') throw new HttpError(400, 'Only pending bids can be accepted');

    await tx.request()
      .input('requestId', requestId)
      .input('workerId', bid.worker_id)
      .query(`
        INSERT INTO job (request_id, worker_id, status)
        VALUES (@requestId, @workerId, 'arriving')
      `);
    await tx.request()
      .input('requestId', requestId)
      .input('bidId', bidId)
      .query(`
        UPDATE bid
        SET status = CASE WHEN id = @bidId THEN 'accepted' ELSE 'rejected' END
        WHERE request_id = @requestId
      `);
    await tx.request().input('requestId', requestId)
      .query(`UPDATE service_request SET status = 'closed' WHERE id = @requestId`);
  });

  res.json({ message: 'Bid accepted, job created' });
};

// Unfinished jobs, plus finished ones that still need a rating
exports.getRequesterActiveJobs = async (req, res) => {
  const db = await poolPromise;
  const result = await db.request()
    .input('requesterId', req.user.id)
    .query(`
      SELECT
        j.id AS job_id,
        j.status,
        w.user_id AS worker_id,
        sr.service_type,
        sr.description,
        sr.location,
        sr.date,
        sr.time,
        u.full_name AS worker_name,
        u.avg_rating AS worker_rating,
        u.contact_number AS worker_contact,
        w.profession,
        b.bid_amount
      FROM job j
      JOIN service_request sr ON j.request_id = sr.id
      JOIN worker w ON j.worker_id = w.id
      JOIN users u ON w.user_id = u.id
      LEFT JOIN bid b ON b.request_id = sr.id AND b.worker_id = w.id AND b.status = 'accepted'
      WHERE sr.requester_id = @requesterId
        AND (
          LOWER(j.status) <> 'completed'
          OR NOT EXISTS (
            SELECT 1 FROM rating_review rr
            WHERE rr.job_id = j.id AND rr.reviewer_id = @requesterId
          )
        )
    `);
  res.json(result.recordset);
};

exports.getRequesterJobHistory = async (req, res) => {
  const db = await poolPromise;
  const result = await db.request()
    .input('requesterId', req.user.id)
    .query(`
      SELECT
        j.id AS job_id,
        j.status,
        w.user_id AS worker_id,
        sr.service_type,
        sr.description,
        sr.location,
        sr.date,
        sr.time,
        u.full_name AS worker_name,
        u.avg_rating AS worker_rating,
        u.contact_number AS worker_contact,
        w.profession,
        b.bid_amount,
        rr.rating AS my_rating,
        rr.comment AS my_comment
      FROM job j
      JOIN service_request sr ON j.request_id = sr.id
      JOIN worker w ON j.worker_id = w.id
      JOIN users u ON w.user_id = u.id
      LEFT JOIN bid b ON b.request_id = sr.id AND b.worker_id = w.id AND b.status = 'accepted'
      LEFT JOIN rating_review rr ON rr.job_id = j.id AND rr.reviewer_id = sr.requester_id
      WHERE sr.requester_id = @requesterId
        AND LOWER(j.status) = 'completed'
    `);
  res.json(result.recordset);
};

exports.getAllOpenRequests = async (req, res) => {
  const db = await poolPromise;
  const result = await db.request().query(`
    SELECT
      sr.*,
      u.full_name AS requester_name,
      (SELECT COUNT(*) FROM bid b WHERE b.request_id = sr.id) AS bid_count
    FROM service_request sr
    JOIN users u ON sr.requester_id = u.id
    WHERE sr.status = 'open'
    ORDER BY sr.id DESC
  `);
  res.json(result.recordset);
};

exports.getRequesterOpenRequests = async (req, res) => {
  const db = await poolPromise;
  const result = await db.request()
    .input('requesterId', req.user.id)
    .query(`
      SELECT
        sr.*,
        (SELECT COUNT(*) FROM bid b WHERE b.request_id = sr.id) AS bid_count
      FROM service_request sr
      WHERE sr.requester_id = @requesterId
        AND sr.status = 'open'
      ORDER BY sr.id DESC
    `);
  res.json(result.recordset);
};

exports.getWorkerPublicProfile = async (req, res) => {
  const workerUserId = validate.id(req.params.id, 'worker id');
  const db = await poolPromise;
  const result = await db.request()
    .input('workerUserId', workerUserId)
    .query(`
      SELECT
        u.id,
        u.full_name,
        u.contact_number,
        u.avg_rating,
        w.profession,
        w.skills,
        w.experience_years,
        (SELECT COUNT(*) FROM job j WHERE j.worker_id = w.id AND LOWER(j.status) = 'completed') AS past_jobs
      FROM worker w
      JOIN users u ON w.user_id = u.id
      WHERE w.user_id = @workerUserId
    `);

  const worker = result.recordset[0];
  if (!worker) throw new HttpError(404, 'Worker not found');
  res.json(worker);
};

exports.submitRating = async (req, res) => {
  await rateJob(req.user, req.body);
  res.json({ message: 'Rating submitted successfully' });
};

exports.getRequesterRatings = async (req, res) => {
  const requesterId = validate.id(req.params.id, 'requester id');
  const db = await poolPromise;
  const result = await db.request()
    .input('requesterId', requesterId)
    .query(`
      SELECT rr.rating, rr.comment, u.full_name AS reviewer_name
      FROM rating_review rr
      JOIN users u ON rr.reviewer_id = u.id
      WHERE rr.reviewee_id = @requesterId
      ORDER BY rr.id DESC
    `);
  res.json(result.recordset);
};
