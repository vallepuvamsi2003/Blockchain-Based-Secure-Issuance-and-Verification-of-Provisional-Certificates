const express = require('express');
const { ROLES } = require('../config/permissions');
const { authenticateSession, requireRole, validateRequest } = require('../middleware/authMiddleware');
const { createShareSchema, createVerificationRequestSchema } = require('../validators/schemas');
const holderController = require('../controllers/holderController');
const verificationRequestController = require('../controllers/verificationRequestController');

const router = express.Router();

router.use(authenticateSession, requireRole(ROLES.HOLDER));

router.get('/credentials', holderController.listMyCredentials);
router.get('/credentials/:id', holderController.getMyCredential);
router.delete('/credentials/:id', holderController.deleteMyCredential);
router.post('/credentials/:id/share', validateRequest(createShareSchema), holderController.shareCredential);
router.get('/shares', holderController.listMyShares);
router.delete('/shares/:id', holderController.revokeShare);

// Student-to-Verifier Verification Requests
router.get('/verifiers', verificationRequestController.listVerifiers);
router.get('/verification-requests', verificationRequestController.listMyRequests);
router.post(
  '/verification-requests',
  validateRequest(createVerificationRequestSchema),
  verificationRequestController.createRequest
);
router.delete('/verification-requests/:id', verificationRequestController.deleteMyRequest);

module.exports = router;
