const express = require('express');
const { ROLES, PERMISSIONS } = require('../config/permissions');
const { authenticateSession, requireRole, requirePermission, validateRequest } = require('../middleware/authMiddleware');
const {
  verifyQrSchema,
  verifyLinkSchema,
  verifyPresentationSchema,
  createWalletProofRequestSchema,
  reviewVerificationRequestSchema,
  verifyRequestCredentialSchema,
} = require('../validators/schemas');
const verificationController = require('../controllers/verificationController');
const verificationRequestController = require('../controllers/verificationRequestController');

const router = express.Router();

router.use(authenticateSession);

router.post(
  '/qr',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  validateRequest(verifyQrSchema),
  verificationController.verifyQr
);
router.post(
  '/link',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  validateRequest(verifyLinkSchema),
  verificationController.verifyLink
);
router.post(
  '/presentation',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  validateRequest(verifyPresentationSchema),
  verificationController.verifyPresentation
);
router.post(
  '/proof-requests',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  validateRequest(createWalletProofRequestSchema),
  verificationController.createWalletProofRequest
);
router.get(
  '/proof-requests/:id/status',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  verificationController.pollWalletProofRequest
);

// Student-to-Verifier Verification Requests
router.get(
  '/requests',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  verificationRequestController.listVerifierRequests
);
router.get(
  '/requests/:id',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  verificationRequestController.getVerifierRequest
);
router.patch(
  '/requests/:id/approve',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  validateRequest(reviewVerificationRequestSchema),
  verificationRequestController.approveRequest
);
router.patch(
  '/requests/:id/reject',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  validateRequest(reviewVerificationRequestSchema),
  verificationRequestController.rejectRequest
);
router.post(
  '/requests/:id/verify-and-qr',
  requirePermission(PERMISSIONS.CREDENTIALS_VERIFY),
  validateRequest(verifyRequestCredentialSchema),
  verificationRequestController.verifyRequestAndGenerateQr
);

router.get('/history', requirePermission(PERMISSIONS.CREDENTIALS_VERIFY), verificationController.getVerificationHistory);
router.delete('/history/:id', requirePermission(PERMISSIONS.CREDENTIALS_VERIFY), verificationController.deleteVerificationHistory);
router.get('/:id', requireRole(ROLES.ADMIN, ROLES.VERIFIER), verificationController.getVerificationDetail);

module.exports = router;
