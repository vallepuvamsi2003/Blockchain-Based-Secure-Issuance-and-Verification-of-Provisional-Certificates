const QRCode = require('qrcode');
const { sendSuccess } = require('../utils/response');
const { NotFoundError, ForbiddenError, BadRequestError } = require('../utils/errors');
const requestRepo = require('../repositories/verificationRequestRepository');
const credentialRepo = require('../repositories/credentialRepository');
const notificationRepo = require('../repositories/notificationRepository');
const auditRepo = require('../repositories/auditRepository');
const verificationService = require('../services/verification/verificationService');

function buildQrPayloadFromDetails(requestRow, verificationResult, enteredCredentialId) {
  const cred = verificationResult?.credential || {};
  return {
    type: 'PROCERTIFY_VERIFIED_CREDENTIAL',
    credentialIdentifier: enteredCredentialId || cred.credentialIdentifier || requestRow.credential_identifier || '',
    studentName: requestRow.student_name || cred.studentName || '',
    rollNumber: requestRow.roll_number || cred.rollNumber || '',
    registrationNumber: requestRow.registration_number || cred.registrationNumber || '',
    degree: requestRow.degree || cred.degree || '',
    branch: requestRow.branch || cred.branch || '',
    academicYear: requestRow.academic_year || cred.academicYear || '',
    graduationYear: requestRow.graduation_year ?? cred.graduationYear ?? null,
    cgpa: requestRow.cgpa !== null && requestRow.cgpa !== undefined ? String(requestRow.cgpa) : (cred.cgpa ?? null),
    institutionName: requestRow.institution_name || cred.institutionName || '',
    issueDate: requestRow.issue_date
      ? new Date(requestRow.issue_date).toISOString().slice(0, 10)
      : (cred.issuedAt ? new Date(cred.issuedAt).toISOString().slice(0, 10) : ''),
    verificationStatus: verificationResult?.verificationStatus || requestRow.verification_status || 'UNVERIFIED',
    verifiedAt: verificationResult?.verifiedAt || requestRow.verified_at || new Date().toISOString(),
  };
}

async function listVerifiers(req, res, next) {
  try {
    const items = await requestRepo.listActiveVerifiers();
    return sendSuccess(res, 200, 'Active verifiers retrieved.', { items });
  } catch (err) {
    return next(err);
  }
}

async function createRequest(req, res, next) {
  try {
    const body = req.body;
    const verifiers = await requestRepo.listActiveVerifiers();
    const verifier = verifiers.find((v) => v.id === body.verifierId);
    if (!verifier) {
      throw new NotFoundError('Selected verifier not found or inactive.');
    }

    let credentialId = null;
    if (body.credentialId) {
      const cred = await credentialRepo.findCredentialById(body.credentialId);
      if (!cred || cred.holder_id !== req.user.id) {
        throw new ForbiddenError('You can only reference your own certificates.');
      }
      credentialId = cred.id;
    }

    const created = await requestRepo.createVerificationRequest({
      holderId: req.user.id,
      verifierId: verifier.id,
      credentialId,
      credentialIdentifier: body.credentialIdentifier || null,
      studentName: body.studentName,
      rollNumber: body.rollNumber,
      registrationNumber: body.registrationNumber || '',
      degree: body.degree,
      branch: body.branch,
      academicYear: body.academicYear || '',
      graduationYear: body.graduationYear ?? null,
      cgpa: body.cgpa ?? null,
      institutionName: body.institutionName || '',
      issueDate: body.issueDate || null,
      notes: body.notes || '',
    });

    await notificationRepo.createNotification({
      userId: verifier.id,
      title: 'New Verification Request',
      message: `${body.studentName} (${body.rollNumber}) requested verification for ${body.degree} (${body.branch}).`,
      notificationType: 'INFO',
    }).catch(() => {});

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'VERIFICATION_REQUEST_CREATED',
      resourceType: 'VERIFICATION_REQUEST',
      resourceId: created.id,
      result: 'SUCCESS',
      metadata: { verifierId: verifier.id, credentialIdentifier: created.credential_identifier },
    });

    return sendSuccess(res, 201, 'Verification request sent to verifier.', { request: created });
  } catch (err) {
    return next(err);
  }
}

async function listMyRequests(req, res, next) {
  try {
    const items = await requestRepo.listByHolder(req.user.id);
    return sendSuccess(res, 200, 'Verification requests retrieved.', { items });
  } catch (err) {
    return next(err);
  }
}

async function deleteMyRequest(req, res, next) {
  try {
    const existing = await requestRepo.findById(req.params.id);
    if (!existing) throw new NotFoundError('Verification request not found.');
    if (existing.holder_id !== req.user.id) {
      throw new ForbiddenError('You can only delete your own verification requests.');
    }
    const deleted = await requestRepo.deleteByHolder(existing.id, req.user.id);
    if (!deleted) throw new NotFoundError('Verification request not found.');
    return sendSuccess(res, 200, 'Verification request deleted.', { id: deleted.id });
  } catch (err) {
    return next(err);
  }
}

async function listVerifierRequests(req, res, next) {
  try {
    const items = await requestRepo.listByVerifier(req.user.id, req.query.status || '');
    return sendSuccess(res, 200, 'Verifier requests retrieved.', { items });
  } catch (err) {
    return next(err);
  }
}

async function getVerifierRequest(req, res, next) {
  try {
    const item = await requestRepo.findById(req.params.id);
    if (!item) throw new NotFoundError('Verification request not found.');
    if (item.verifier_id !== req.user.id && req.user.role !== 'ADMIN') {
      throw new ForbiddenError('You can only view verification requests assigned to you.');
    }
    return sendSuccess(res, 200, 'Verification request retrieved.', { request: item });
  } catch (err) {
    return next(err);
  }
}

async function approveRequest(req, res, next) {
  try {
    const existing = await requestRepo.findById(req.params.id);
    if (!existing) throw new NotFoundError('Verification request not found.');
    if (existing.verifier_id !== req.user.id) {
      throw new ForbiddenError('You can only approve verification requests assigned to you.');
    }
    if (existing.status !== 'PENDING') {
      throw new BadRequestError(`Request is already ${existing.status.toLowerCase()}.`);
    }

    const updated = await requestRepo.updateStatus(
      existing.id,
      req.user.id,
      'APPROVED',
      req.body.reviewerNotes || ''
    );

    await notificationRepo.createNotification({
      userId: existing.holder_id,
      title: 'Verification Request Approved',
      message: `${req.user.fullName} approved your verification request for ${existing.degree} (${existing.roll_number}).`,
      notificationType: 'SUCCESS',
    }).catch(() => {});

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'VERIFICATION_REQUEST_APPROVED',
      resourceType: 'VERIFICATION_REQUEST',
      resourceId: existing.id,
      result: 'SUCCESS',
      metadata: { holderId: existing.holder_id },
    });

    return sendSuccess(res, 200, 'Verification request approved. Enter the Credential ID to verify and generate QR.', {
      request: { ...existing, ...updated },
    });
  } catch (err) {
    return next(err);
  }
}

async function rejectRequest(req, res, next) {
  try {
    const existing = await requestRepo.findById(req.params.id);
    if (!existing) throw new NotFoundError('Verification request not found.');
    if (existing.verifier_id !== req.user.id) {
      throw new ForbiddenError('You can only reject verification requests assigned to you.');
    }
    if (existing.status !== 'PENDING') {
      throw new BadRequestError(`Request is already ${existing.status.toLowerCase()}.`);
    }

    const updated = await requestRepo.updateStatus(
      existing.id,
      req.user.id,
      'REJECTED',
      req.body.reviewerNotes || ''
    );

    await notificationRepo.createNotification({
      userId: existing.holder_id,
      title: 'Verification Request Rejected',
      message: `${req.user.fullName} rejected your verification request for ${existing.degree} (${existing.roll_number}).`,
      notificationType: 'WARNING',
    }).catch(() => {});

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'VERIFICATION_REQUEST_REJECTED',
      resourceType: 'VERIFICATION_REQUEST',
      resourceId: existing.id,
      result: 'SUCCESS',
      metadata: { holderId: existing.holder_id },
    });

    return sendSuccess(res, 200, 'Verification request rejected.', {
      request: { ...existing, ...updated },
    });
  } catch (err) {
    return next(err);
  }
}

async function verifyRequestAndGenerateQr(req, res, next) {
  try {
    const existing = await requestRepo.findById(req.params.id);
    if (!existing) throw new NotFoundError('Verification request not found.');
    if (existing.verifier_id !== req.user.id) {
      throw new ForbiddenError('You can only verify requests assigned to you.');
    }
    if (existing.status !== 'APPROVED') {
      throw new BadRequestError('Approve the verification request before verifying with Credential ID.');
    }

    const enteredCredentialId = String(req.body.credentialIdentifier || '').trim();
    if (!enteredCredentialId) {
      throw new BadRequestError('Credential ID is required.');
    }

    const verification = await verificationService.verifyByPresentation({
      credentialIdentifier: enteredCredentialId,
      verifierId: req.user.id,
    });

    const updated = await requestRepo.recordVerificationResult(existing.id, req.user.id, {
      verifiedCredentialIdentifier: enteredCredentialId,
      verificationStatus: verification.verificationStatus,
    });

    const qrPayloadObj = buildQrPayloadFromDetails(existing, verification, enteredCredentialId);
    const qrPayloadString = JSON.stringify(qrPayloadObj);
    const qrDataUrl = await QRCode.toDataURL(qrPayloadString, {
      errorCorrectionLevel: 'M',
      scale: 6,
      margin: 4,
    });

    await notificationRepo.createNotification({
      userId: existing.holder_id,
      title: 'Certificate Verified',
      message: `${req.user.fullName} verified your request using ${enteredCredentialId} (Result: ${verification.verificationStatus}).`,
      notificationType: verification.verificationStatus === 'VALID' ? 'SUCCESS' : 'WARNING',
    }).catch(() => {});

    return sendSuccess(res, 200, 'Verification completed and QR code generated from student details.', {
      request: { ...existing, ...updated },
      verification,
      qrPayload: qrPayloadObj,
      qrDataUrl,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listVerifiers,
  createRequest,
  listMyRequests,
  deleteMyRequest,
  listVerifierRequests,
  getVerifierRequest,
  approveRequest,
  rejectRequest,
  verifyRequestAndGenerateQr,
};
