const { poolPromise, withTransaction } = require('../config/db');
const { HttpError } = require('../utils/http');
const validate = require('../utils/validation');
const { workerDetails, saveWorkerDetails } = require('../services/workerService');

// GET OWN PROFILE (name, phone, role). The picture is a separate request.
exports.getUserProfile = async (req, res) => {
  const db = await poolPromise;
  const result = await db.request()
    .input('userId', req.user.id)
    .query(`
      SELECT
        u.id,
        u.full_name,
        u.contact_number,
        u.role,
        u.avg_rating,
        w.profession,
        w.skills,
        w.experience_years
      FROM users u
      LEFT JOIN worker w ON u.id = w.user_id
      WHERE u.id = @userId
    `);

  const user = result.recordset[0];
  if (!user) throw new HttpError(404, 'User not found');
  res.json(user);
};

// GET PROFILE PICTURE as an image. Workers' pictures are visible to any
// logged-in user, requesters' only to themselves.
exports.getProfilePicture = async (req, res) => {
  const userId = validate.id(req.params.id, 'user id');
  const db = await poolPromise;
  const result = await db.request()
    .input('userId', userId)
    .input('viewerId', req.user.id)
    .query(`
      SELECT profile_picture
      FROM users
      WHERE id = @userId AND (role = 'worker' OR id = @viewerId)
    `);

  const picture = result.recordset[0]?.profile_picture;
  if (!picture || picture.length === 0) throw new HttpError(404, 'No profile picture');
  res.set('Cache-Control', 'private, max-age=3600');
  res.set('X-Content-Type-Options', 'nosniff');
  res.type(picture[0] === 0x89 ? 'png' : 'jpeg').send(Buffer.from(picture));
};

// CREATE OR UPDATE WORKER-ONLY PROFILE DETAILS
exports.updateWorkerDetails = async (req, res) => {
  const details = workerDetails(req.body);
  await withTransaction((tx) => saveWorkerDetails(tx, req.user.id, details));
  res.json({ message: 'Worker details updated successfully' });
};
