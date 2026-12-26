const express = require('express');
const router = express.Router();

const auth = require('../controllers/authController');
const { authByIp, loginByAccount, resetByEmail } = require('../middleware/rateLimits');

router.use(authByIp);

router.post('/signup', auth.signup);
router.post('/check-email', auth.checkEmailExists);
router.post('/login', loginByAccount, auth.login);
router.post('/request-password-reset', resetByEmail, auth.requestPasswordReset);
router.post('/confirm-password-reset', auth.confirmPasswordReset);

module.exports = router;
