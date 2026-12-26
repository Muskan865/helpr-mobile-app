const { poolPromise, withTransaction } = require('../config/db');
const validate = require('../utils/validation');
const { workerDetails, saveWorkerDetails } = require('../services/workerService');

const savePicture = (db, userId, picture) => db.request()
  .input('userId', userId)
  .input('picture', picture)
  .query('UPDATE users SET profile_picture = @picture WHERE id = @userId');

// REQUESTER PROFILE COMPLETION - Upload profile picture
exports.completeRequesterProfile = async (req, res) => {
  const picture = validate.profilePicture(req.file);
  await savePicture(await poolPromise, req.user.id, picture);
  res.json({ message: 'Requester profile completed successfully', userId: req.user.id });
};

// WORKER PROFILE COMPLETION - Upload profile picture and create worker profile
exports.completeWorkerProfile = async (req, res) => {
  const details = workerDetails(req.body);
  const picture = validate.profilePicture(req.file);

  const workerId = await withTransaction(async (tx) => {
    await savePicture(tx, req.user.id, picture);
    return saveWorkerDetails(tx, req.user.id, details);
  });

  res.json({
    message: 'Worker profile completed successfully',
    userId: req.user.id,
    workerId,
  });
};
