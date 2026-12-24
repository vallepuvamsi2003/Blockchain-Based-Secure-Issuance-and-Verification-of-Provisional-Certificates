const express = require('express');
const rateLimit = require('express-rate-limit');
const { env } = require('../config/env');
const { authenticateSession, validateRequest } = require('../middleware/authMiddleware');
const { loginSchema, walletLoginStartSchema, challengeSchema, verifyProofSchema, devWalletSignSchema } = require('../validators/schemas');
const authController = require('../controllers/authController');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts. Please wait and try again.',
    error: { code: 'RATE_LIMIT_EXCEEDED', details: [] },
  },
});

const pollLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/login', authLimiter, validateRequest(loginSchema), authController.login);
router.post('/wallet/start', authLimiter, validateRequest(walletLoginStartSchema), authController.startWalletLogin);
router.get('/wallet/:sessionId/status', pollLimiter, authController.pollWalletLoginStatus);
router.post('/wallet/:sessionId/cancel', pollLimiter, authController.cancelWalletLogin);
router.post('/challenge', authLimiter, validateRequest(challengeSchema), authController.createChallenge);
router.post('/verify-proof', authLimiter, validateRequest(verifyProofSchema), authController.verifyProof);

if (env.nodeEnv !== 'production' && env.authIntegrationMode === 'development_mock') {
  router.post('/dev-wallet-sign', authLimiter, validateRequest(devWalletSignSchema), authController.devWalletSign);
}

router.get('/session', authController.getSession);
router.get('/profile', authenticateSession, authController.getProfile);
router.post('/logout', authenticateSession, authController.logout);

module.exports = router;
