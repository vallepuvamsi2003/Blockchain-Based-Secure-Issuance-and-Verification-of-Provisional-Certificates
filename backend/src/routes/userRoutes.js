const express = require('express');
const { ROLES, PERMISSIONS } = require('../config/permissions');
const { authenticateSession, requireRole, requirePermission, validateRequest } = require('../middleware/authMiddleware');
const {
  createUserSchema,
  bulkUsersSchema,
  updateUserSchema,
  updateUserRoleSchema,
  updateUserStatusSchema,
  updateInstitutionSchema,
} = require('../validators/schemas');
const userController = require('../controllers/userController');

const router = express.Router();

router.use(authenticateSession);

router.get('/roles', requirePermission(PERMISSIONS.USERS_MANAGE), userController.listRoles);
router.get('/holders', requireRole(ROLES.ADMIN, ROLES.ISSUER), userController.listHolders);
router.get('/institution', requireRole(ROLES.ADMIN, ROLES.ISSUER), userController.getInstitution);
router.patch(
  '/institution',
  requirePermission(PERMISSIONS.INSTITUTION_MANAGE),
  validateRequest(updateInstitutionSchema),
  userController.updateInstitution
);

router.get('/', requirePermission(PERMISSIONS.USERS_MANAGE), userController.listUsers);
router.post(
  '/bulk/validate',
  requirePermission(PERMISSIONS.USERS_MANAGE),
  validateRequest(bulkUsersSchema),
  userController.validateBulkUsers
);
router.post(
  '/bulk',
  requirePermission(PERMISSIONS.USERS_MANAGE),
  validateRequest(bulkUsersSchema),
  userController.createBulkUsers
);
router.post('/', requirePermission(PERMISSIONS.USERS_MANAGE), validateRequest(createUserSchema), userController.createUser);
router.get('/:id', requirePermission(PERMISSIONS.USERS_MANAGE), userController.getUser);
router.post('/:id/wallet-offer', requirePermission(PERMISSIONS.USERS_MANAGE), userController.issueWalletOffer);
router.get('/:id/wallet-offer/status', requirePermission(PERMISSIONS.USERS_MANAGE), userController.getWalletOfferStatus);
router.patch('/:id', requirePermission(PERMISSIONS.USERS_MANAGE), validateRequest(updateUserSchema), userController.updateUser);
router.patch(
  '/:id/role',
  requirePermission(PERMISSIONS.ROLES_ASSIGN),
  validateRequest(updateUserRoleSchema),
  userController.updateUserRole
);
router.patch(
  '/:id/status',
  requirePermission(PERMISSIONS.USERS_MANAGE),
  validateRequest(updateUserStatusSchema),
  userController.updateUserStatus
);
router.delete('/:id', requirePermission(PERMISSIONS.USERS_MANAGE), userController.deleteUser);

module.exports = router;
