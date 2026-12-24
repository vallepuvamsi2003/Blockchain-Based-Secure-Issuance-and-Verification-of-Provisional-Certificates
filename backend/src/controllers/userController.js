const { sendSuccess } = require('../utils/response');
const { NotFoundError, BadRequestError } = require('../utils/errors');
const { createUserSchema } = require('../validators/schemas');
const { hashPassword, generateUniqueDid } = require('../utils/crypto');
const authService = require('../services/auth/authService');
const userRepo = require('../repositories/userRepository');
const sessionRepo = require('../repositories/sessionRepository');
const auditRepo = require('../repositories/auditRepository');

const AUTO_DID_ROLES = new Set(['ISSUER', 'HOLDER', 'VERIFIER']);

function resolveUserDid(did, roleName) {
  const trimmed = typeof did === 'string' ? did.trim() : '';
  if (trimmed) return trimmed;
  return AUTO_DID_ROLES.has(roleName) ? generateUniqueDid() : null;
}

async function listUsers(req, res, next) {
  try {
    const { search = '', role = '', status = '', page = 1, limit = 10 } = req.query;
    const data = await userRepo.listUsers({
      search,
      role,
      status,
      page: Math.max(1, Number(page)),
      limit: Math.min(50, Math.max(1, Number(limit))),
    });
    return sendSuccess(res, 200, 'Users retrieved successfully.', data);
  } catch (err) {
    return next(err);
  }
}

async function listHolders(req, res, next) {
  try {
    const holders = await userRepo.listHolders();
    return sendSuccess(res, 200, 'Holders retrieved successfully.', { items: holders });
  } catch (err) {
    return next(err);
  }
}

async function getUser(req, res, next) {
  try {
    const user = await userRepo.findUserById(req.params.id);
    if (!user) throw new NotFoundError('User not found.');
    return sendSuccess(res, 200, 'User retrieved successfully.', { user });
  } catch (err) {
    return next(err);
  }
}

async function createUser(req, res, next) {
  try {
    let institutionId = req.body.institutionId || null;
    if (!institutionId && req.body.roleName !== 'VERIFIER') {
      const primary = await userRepo.getPrimaryInstitution();
      institutionId = primary?.id || null;
    }

    const { password, ...rest } = req.body;
    const passwordHash = hashPassword(password);

    const user = await userRepo.createUser({
      ...rest,
      did: resolveUserDid(rest.did, rest.roleName),
      passwordHash,
      institutionId,
    });

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'USER_CREATED',
      resourceType: 'USER',
      resourceId: user.id,
      result: 'SUCCESS',
      metadata: { role: user.role_name, email: user.email },
    });

    return sendSuccess(res, 201, 'User created successfully.', { user });
  } catch (err) {
    return next(err);
  }
}

function getBulkUserPayload(row, roleName, institutionId) {
  const cleanRow = { ...row, did: row.did === '' ? null : row.did, roleName };
  if (roleName === 'HOLDER') {
    const requiredProfileFields = [
      'rollNumber',
      'registrationNumber',
      'degree',
      'branch',
      'academicYear',
      'graduationYear',
      'cgpa',
    ];
    const profile = cleanRow.studentProfile;
    const missingFields = requiredProfileFields.filter(
      (field) => profile?.[field] === undefined || profile[field] === null || profile[field] === ''
    );
    if (missingFields.length > 0) {
      return {
        error: missingFields.map((field) => ({
          path: `studentProfile.${field}`,
          message: 'This field is required for holder enrollment.',
        })),
      };
    }
  }
  const parsed = createUserSchema.safeParse(cleanRow);
  if (!parsed.success) {
    return {
      error: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    };
  }
  if (roleName === 'HOLDER' && !parsed.data.studentProfile) {
    return { error: [{ path: 'studentProfile', message: 'Student profile details are required for holders.' }] };
  }
  if (roleName === 'HOLDER' && !institutionId) {
    return { error: [{ path: 'studentProfile', message: 'An institution is required to enroll holders.' }] };
  }
  return { user: parsed.data };
}

async function prepareBulkUsers(roleName, inputRows) {
  let institutionId = null;
  if (roleName !== 'VERIFIER') {
    const primary = await userRepo.getPrimaryInstitution();
    institutionId = primary?.id || null;
  }

  const rows = [];
  const seen = new Set();
  for (let index = 0; index < inputRows.length; index += 1) {
    const parsed = getBulkUserPayload(inputRows[index], roleName, institutionId);
    if (parsed.error) {
      rows.push({ rowNumber: index + 2, status: 'invalid', errors: parsed.error });
      continue;
    }

    const user = parsed.user;
    user.institutionId = institutionId;
    const keys = [
      `email:${user.email.toLowerCase()}`,
      ...(user.did ? [`did:${user.did}`] : []),
      ...(user.studentProfile
        ? [
            `roll:${user.studentProfile.rollNumber.toLowerCase()}`,
            `registration:${user.studentProfile.registrationNumber.toLowerCase()}`,
          ]
        : []),
    ];
    if (keys.some((key) => seen.has(key))) {
      rows.push({ rowNumber: index + 2, status: 'duplicate', errors: ['Duplicates an earlier row in this file.'] });
      continue;
    }
    keys.forEach((key) => seen.add(key));

    if (await userRepo.findBulkUserDuplicate({ ...user, institutionId })) {
      rows.push({ rowNumber: index + 2, status: 'duplicate', errors: ['Email, DID, roll number, or registration number already exists.'] });
      continue;
    }
    rows.push({ rowNumber: index + 2, status: 'valid', user });
  }

  return { institutionId, rows };
}

async function validateBulkUsers(req, res, next) {
  try {
    const { roleName, users } = req.body;
    const preview = await prepareBulkUsers(roleName, users);
    const counts = preview.rows.reduce(
      (summary, row) => {
        summary[row.status] += 1;
        return summary;
      },
      { valid: 0, duplicate: 0, invalid: 0 }
    );
    return sendSuccess(res, 200, 'Bulk enrollment data validated.', { ...preview, counts });
  } catch (err) {
    return next(err);
  }
}

async function createBulkUsers(req, res, next) {
  try {
    const { roleName, users } = req.body;
    const preview = await prepareBulkUsers(roleName, users);
    const validRows = preview.rows.filter((row) => row.status === 'valid');
    let duplicateIndexes = [];

    if (validRows.length > 0) {
      const result = await userRepo.createBulkUsers({
        users: validRows.map((row) => {
          const { password, ...rest } = row.user;
          return {
            ...rest,
            did: resolveUserDid(rest.did, rest.roleName),
            passwordHash: hashPassword(password),
          };
        }),
        institutionId: preview.institutionId,
        createdBy: req.user.id,
      });
      duplicateIndexes = result.duplicateIndexes;
    }

    duplicateIndexes.forEach((index) => {
      validRows[index].status = 'duplicate';
      validRows[index].errors = ['Email, DID, roll number, or registration number was registered concurrently.'];
    });
    const counts = preview.rows.reduce(
      (summary, row) => {
        if (row.status === 'valid') summary.registered += 1;
        else summary[row.status] += 1;
        return summary;
      },
      { registered: 0, duplicate: 0, invalid: 0 }
    );
    counts.registered = validRows.length - duplicateIndexes.length;

    return sendSuccess(res, 201, 'Bulk enrollment completed.', { rows: preview.rows, counts });
  } catch (err) {
    return next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const existing = await userRepo.findUserById(req.params.id);
    if (!existing) throw new NotFoundError('User not found.');
    const hasDid = Object.prototype.hasOwnProperty.call(req.body, 'did');
    const resolvedDid = hasDid
      ? resolveUserDid(req.body.did, existing.role_name)
      : resolveUserDid(existing.did, existing.role_name);
    const passwordHash = req.body.password ? hashPassword(req.body.password) : null;
    const updated = await userRepo.updateUser(req.params.id, {
      fullName: req.body.fullName,
      email: req.body.email,
      did: resolvedDid,
      hasDid: hasDid || !existing.did,
      passwordHash,
      institutionId: req.body.institutionId,
      aadhaarLastFour: req.body.aadhaarLastFour,
    });
    if (!updated) throw new NotFoundError('User not found.');

    if (passwordHash && req.params.id !== req.user.id) {
      await sessionRepo.revokeAllUserSessions(updated.id);
    }

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'USER_UPDATED',
      resourceType: 'USER',
      resourceId: updated.id,
      result: 'SUCCESS',
      metadata: { passwordReset: Boolean(passwordHash) },
    });

    return sendSuccess(res, 200, 'User updated successfully.', { user: updated });
  } catch (err) {
    return next(err);
  }
}

async function updateUserRole(req, res, next) {
  try {
    if (req.params.id === req.user.id && req.body.roleName !== req.user.role) {
      throw new BadRequestError('Administrators cannot downgrade or reassign their own active role.');
    }
    const updated = await userRepo.updateUserRole(req.params.id, req.body.roleName);
    if (!updated) throw new NotFoundError('User or role not found.');

    await sessionRepo.revokeAllUserSessions(updated.id);
    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'USER_ROLE_UPDATED',
      resourceType: 'USER',
      resourceId: updated.id,
      result: 'SUCCESS',
      metadata: { newRole: req.body.roleName },
    });

    return sendSuccess(res, 200, 'User role updated successfully.', { user: updated });
  } catch (err) {
    return next(err);
  }
}

async function updateUserStatus(req, res, next) {
  try {
    if (req.params.id === req.user.id && req.body.accountStatus !== 'ACTIVE') {
      throw new BadRequestError('Administrators cannot deactivate their own active account.');
    }
    const updated = await userRepo.updateUserStatus(req.params.id, req.body.accountStatus);
    if (!updated) throw new NotFoundError('User not found.');

    if (req.body.accountStatus !== 'ACTIVE') {
      await sessionRepo.revokeAllUserSessions(updated.id);
    }

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'USER_STATUS_UPDATED',
      resourceType: 'USER',
      resourceId: updated.id,
      result: 'SUCCESS',
      metadata: { accountStatus: req.body.accountStatus },
    });

    return sendSuccess(res, 200, 'User status updated successfully.', { user: updated });
  } catch (err) {
    return next(err);
  }
}

async function deleteUser(req, res, next) {
  try {
    if (req.params.id === req.user.id) {
      throw new BadRequestError('Administrators cannot delete their own active account.');
    }
    const deleted = await userRepo.deleteUser(req.params.id);
    if (!deleted) throw new NotFoundError('User not found.');

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'USER_DELETED',
      resourceType: 'USER',
      resourceId: deleted.id,
      result: 'SUCCESS',
      metadata: { email: deleted.email, deletedMode: 'HARD' },
    });

    return sendSuccess(res, 200, 'User permanently deleted from database.', { user: deleted });
  } catch (err) {
    return next(err);
  }
}

async function listRoles(req, res, next) {
  try {
    const roles = await userRepo.listRoles();
    return sendSuccess(res, 200, 'Roles retrieved successfully.', { items: roles });
  } catch (err) {
    return next(err);
  }
}

async function getInstitution(req, res, next) {
  try {
    const inst = req.user.institutionId
      ? await userRepo.getInstitutionById(req.user.institutionId)
      : await userRepo.getPrimaryInstitution();
    return sendSuccess(res, 200, 'Institution settings retrieved.', { institution: inst });
  } catch (err) {
    return next(err);
  }
}

async function updateInstitution(req, res, next) {
  try {
    const current = req.user.institutionId
      ? await userRepo.getInstitutionById(req.user.institutionId)
      : await userRepo.getPrimaryInstitution();
    if (!current) throw new NotFoundError('Institution record not found.');

    const updated = await userRepo.updateInstitution(current.id, req.body);
    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'INSTITUTION_UPDATED',
      resourceType: 'INSTITUTION',
      resourceId: current.id,
      result: 'SUCCESS',
    });

    return sendSuccess(res, 200, 'Institution settings updated successfully.', { institution: updated });
  } catch (err) {
    return next(err);
  }
}

async function issueWalletOffer(req, res, next) {
  try {
    const user = await userRepo.findUserById(req.params.id);
    if (!user) throw new NotFoundError('User not found.');
    const forceNew = Boolean(req.body?.forceNew);
    const offer = await authService.issueUserWalletOffer(user, { forceNew });
    const updatedUser = await userRepo.findUserById(user.id);
    return sendSuccess(res, 200, 'e-IDStack wallet onboarding QR created.', {
      user: updatedUser,
      offer,
    });
  } catch (err) {
    return next(err);
  }
}

async function getWalletOfferStatus(req, res, next) {
  try {
    const result = await authService.pollUserWalletOfferStatus(req.params.id);
    return sendSuccess(res, 200, 'Wallet onboarding status retrieved.', result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listUsers,
  listHolders,
  getUser,
  createUser,
  issueWalletOffer,
  getWalletOfferStatus,
  getBulkUserPayload,
  validateBulkUsers,
  createBulkUsers,
  updateUser,
  updateUserRole,
  updateUserStatus,
  deleteUser,
  archiveUser: deleteUser,
  listRoles,
  getInstitution,
  updateInstitution,
};
