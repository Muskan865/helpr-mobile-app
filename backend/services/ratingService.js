const { withTransaction } = require('../config/db');
const { HttpError } = require('../utils/http');
const validate = require('../utils/validation');

// Lets one side of a completed job rate the other, once per job. The person
// being rated comes from the job, never from the client.
exports.rateJob = async (reviewer, body) => {
  const jobId = validate.id(body?.job_id, 'job id');
  const rating = validate.number(body?.rating, 'Rating', 1, 5);
  const comment = validate.optionalText(body?.comment, 'Comment', 1000);

  try {
    await withTransaction(async (tx) => {
      const result = await tx.request().input('jobId', jobId).query(`
        SELECT j.status, sr.requester_id, w.user_id AS worker_user_id
        FROM job j
        JOIN service_request sr ON sr.id = j.request_id
        JOIN worker w ON w.id = j.worker_id
        WHERE j.id = @jobId
      `);
      const job = result.recordset[0];
      const isWorker = reviewer.role === 'worker';
      const reviewerOnJob = job && (isWorker ? job.worker_user_id : job.requester_id);
      if (!job || reviewerOnJob !== reviewer.id) throw new HttpError(404, 'Job not found');
      if (job.status.toLowerCase() !== 'completed') {
        throw new HttpError(400, 'You can only rate completed jobs');
      }
      const revieweeId = isWorker ? job.requester_id : job.worker_user_id;

      // Lock the person being rated so simultaneous ratings average correctly
      await tx.request().input('id', revieweeId)
        .query('SELECT id FROM users WHERE id = @id FOR UPDATE');
      await tx.request()
        .input('jobId', jobId)
        .input('reviewerId', reviewer.id)
        .input('revieweeId', revieweeId)
        .input('rating', rating)
        .input('comment', comment)
        .query(`
          INSERT INTO rating_review (job_id, reviewer_id, reviewee_id, rating, comment)
          VALUES (@jobId, @reviewerId, @revieweeId, @rating, @comment)
        `);
      await tx.request().input('id', revieweeId).query(`
        UPDATE users
        SET avg_rating = (SELECT AVG(rating) FROM rating_review WHERE reviewee_id = @id)
        WHERE id = @id
      `);
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      throw new HttpError(400, 'You have already rated this job');
    }
    throw err;
  }
};
