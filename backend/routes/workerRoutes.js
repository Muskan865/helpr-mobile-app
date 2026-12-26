const express = require('express');
const router = express.Router();

const worker = require('../controllers/workerController');
const { updateWorkerDetails } = require('../controllers/profileController');
const { requireRole, requireSelf } = require('../middleware/auth');

// Any logged-in user
router.get('/:id/ratings', worker.getWorkerRatings);

// Workers, acting on their own data
router.use(requireRole('worker'));

router.get('/requests', worker.getAllRequests);
router.post('/review', worker.submitReview);
router.post('/profile', updateWorkerDetails);
router.delete('/bid/:id', worker.cancelBid);
router.put('/job/:id/status', worker.updateJobStatus);

router.get('/:id/matching-requests', requireSelf, worker.getMatchingRequests);
router.get('/:id/jobs', requireSelf, worker.getWorkerJobs);
router.get('/:id/bids', requireSelf, worker.getWorkerBids);
router.get('/:id/profile', requireSelf, worker.getWorkerProfile);
router.post('/:id/place-bid', requireSelf, worker.placeBid);

module.exports = router;
