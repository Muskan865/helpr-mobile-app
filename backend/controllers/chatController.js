const { poolPromise } = require('../config/db');
const { HttpError } = require('../utils/http');
const validate = require('../utils/validation');

// Only the job's requester and its worker may use its chat.
async function requireParticipant(db, jobId, userId) {
  const result = await db.request()
    .input('jobId', jobId)
    .input('userId', userId)
    .query(`
      SELECT j.id
      FROM job j
      JOIN service_request sr ON sr.id = j.request_id
      JOIN worker w ON w.id = j.worker_id
      WHERE j.id = @jobId
        AND (sr.requester_id = @userId OR w.user_id = @userId)
    `);
  if (result.recordset.length === 0) throw new HttpError(404, 'Chat not found');
}

// Pass ?after=<message id> to get only newer messages
exports.getMessages = async (req, res) => {
  const jobId = validate.id(req.params.jobId, 'job id');
  const after = validate.integer(req.query.after ?? 0, 'after', 0, Number.MAX_SAFE_INTEGER);
  const db = await poolPromise;
  await requireParticipant(db, jobId, req.user.id);

  const result = await db.request()
    .input('jobId', jobId)
    .input('after', after)
    .query(`
      SELECT id, job_id, sender_id, content, sent_at
      FROM message
      WHERE job_id = @jobId AND id > @after
      ORDER BY id ASC
    `);
  res.json(result.recordset);
};

exports.sendMessage = async (req, res) => {
  const jobId = validate.id(req.body?.jobId, 'job id');
  const content = validate.text(req.body?.content, 'Message', 2000);
  const db = await poolPromise;
  await requireParticipant(db, jobId, req.user.id);

  await db.request()
    .input('jobId', jobId)
    .input('senderId', req.user.id)
    .input('content', content)
    .query(`
      INSERT INTO message (job_id, sender_id, content, sent_at)
      VALUES (@jobId, @senderId, @content, NOW())
    `);
  res.json({ success: true, message: 'Message sent' });
};
