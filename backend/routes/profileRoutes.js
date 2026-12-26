const express = require('express');
const router = express.Router();

const { getUserProfile, getProfilePicture, updateWorkerDetails } = require('../controllers/profileController');
const { requireRole, requireSelf } = require('../middleware/auth');

router.get('/user/:id', requireSelf, getUserProfile);
router.get('/user/:id/picture', getProfilePicture);
router.put('/worker/:id', requireRole('worker'), requireSelf, updateWorkerDetails);

module.exports = router;
