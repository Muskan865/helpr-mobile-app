const express = require('express');
const router = express.Router();

const requester = require('../controllers/requesterController');
const { requireRole, requireSelf } = require('../middleware/auth');

const requesterOnly = requireRole('requester');

// Any logged-in user
router.get('/requests/open', requester.getAllOpenRequests);
router.get('/worker/:id/profile', requester.getWorkerPublicProfile);
router.get('/:id/ratings', requester.getRequesterRatings);

// Requesters, acting on their own data
router.post('/request', requesterOnly, requester.postServiceRequest);
router.put('/bid/:id/accept', requesterOnly, requester.acceptBid);
router.post('/rating', requesterOnly, requester.submitRating);

router.get('/:id/requests/open', requesterOnly, requireSelf, requester.getRequesterOpenRequests);
router.get('/:id/bids', requesterOnly, requireSelf, requester.getRequesterBids);
router.get('/:id/active-jobs', requesterOnly, requireSelf, requester.getRequesterActiveJobs);
router.get('/:id/job-history', requesterOnly, requireSelf, requester.getRequesterJobHistory);
router.get('/:id/jobs', requesterOnly, requireSelf, requester.getRequesterJobs);

module.exports = router;
