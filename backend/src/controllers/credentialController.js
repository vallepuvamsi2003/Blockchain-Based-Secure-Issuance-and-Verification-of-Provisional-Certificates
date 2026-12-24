const { env } = require('../config/env');
const { sendSuccess } = require('../utils/response');
const { NotFoundError, ForbiddenError } = require('../utils/errors');
const credentialRepo = require('../repositories/credentialRepository');
const credentialService = require('../services/credentials/credentialService');
const pdfService = require('../services/credentials/pdfService');
const auditRepo = require('../repositories/auditRepository');

async function issueCredential(req, res, next) {
  try {
    const result = await credentialService.issueCredential(req.body, req.user);
    return sendSuccess(
      res,
      result.idempotentReplay ? 200 : 201,
      result.idempotentReplay ? 'Existing issued credential returned (idempotent).' : 'Provisional certificate issued successfully.',
      result
    );
  } catch (err) {
    return next(err);
  }
}

async function validateBulkIssue(req, res, next) {
  try {
    const result = await credentialService.validateBulkIssue(req.body, req.user);
    return sendSuccess(res, 200, 'Bulk certificate records validated.', result);
  } catch (err) {
    return next(err);
  }
}

async function listCredentials(req, res, next) {
  try {
    const { status = '', deliveryStatus = '', search = '', page = 1, limit = 10 } = req.query;
    const filters = {
      status,
      deliveryStatus,
      search,
      page: Math.max(1, Number(page)),
      limit: Math.min(50, Math.max(1, Number(limit))),
    };

    if (req.user.role === 'ISSUER') {
      filters.issuerId = req.user.id;
    } else if (req.user.role === 'HOLDER') {
      filters.holderId = req.user.id;
      filters.excludeHolderDeleted = true;
    }

    const data = await credentialRepo.listCredentials(filters);
    return sendSuccess(res, 200, 'Credentials retrieved successfully.', data);
  } catch (err) {
    return next(err);
  }
}

function authorizeCredentialRead(credential, user) {
  if (!credential) {
    throw new NotFoundError('Credential not found.');
  }
  if (user.role === 'ADMIN') return;
  if (user.role === 'ISSUER' && credential.issuer_id === user.id) return;
  if (user.role === 'HOLDER' && credential.holder_id === user.id) return;
  throw new ForbiddenError('You are not authorized to access this credential.');
}

async function getCredential(req, res, next) {
  try {
    const credential = await credentialRepo.findCredentialById(req.params.id);
    authorizeCredentialRead(credential, req.user);
    return sendSuccess(res, 200, 'Credential details retrieved.', { credential });
  } catch (err) {
    return next(err);
  }
}

async function getCredentialStatus(req, res, next) {
  try {
    const credential = await credentialRepo.findCredentialById(req.params.id);
    authorizeCredentialRead(credential, req.user);
    return sendSuccess(res, 200, 'Credential status retrieved.', {
      id: credential.id,
      credentialIdentifier: credential.credential_identifier,
      credentialStatus: credential.credential_status,
      deliveryStatus: credential.delivery_status,
      issuedAt: credential.issued_at,
      expiresAt: credential.expires_at,
    });
  } catch (err) {
    return next(err);
  }
}

async function downloadCredentialPdf(req, res, next) {
  try {
    const credential = await credentialRepo.findCredentialById(req.params.id);
    authorizeCredentialRead(credential, req.user);

    const verificationUrl = `${env.frontendUrl.replace(/\/+$/, '')}/verify/deep-link?id=${encodeURIComponent(credential.credential_identifier)}`;
    const pdfBuffer = await pdfService.generateCertificatePdfBuffer(credential, verificationUrl);

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'CREDENTIAL_PDF_DOWNLOADED',
      resourceType: 'CREDENTIAL',
      resourceId: credential.id,
      result: 'SUCCESS',
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${credential.credential_identifier}.pdf"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(pdfBuffer);
  } catch (err) {
    return next(err);
  }
}

async function retryDelivery(req, res, next) {
  try {
    const credential = await credentialService.retryCredentialDelivery(req.params.id, req.user);
    return sendSuccess(res, 200, 'Credential delivery retried successfully.', { credential });
  } catch (err) {
    return next(err);
  }
}

async function getOfferStatus(req, res, next) {
  try {
    const credential = await credentialService.pollCredentialOfferStatus(req.params.id, req.user);
    return sendSuccess(res, 200, 'e-IDStack credential offer status retrieved.', { credential });
  } catch (err) {
    return next(err);
  }
}

async function revokeCredential(req, res, next) {
  try {
    const credential = await credentialService.revokeCredential(req.params.id, req.body?.reason, req.user);
    return sendSuccess(res, 200, 'Credential revoked successfully.', { credential });
  } catch (err) {
    return next(err);
  }
}

async function deleteCredential(req, res, next) {
  try {
    const existing = await credentialRepo.findCredentialById(req.params.id);
    authorizeCredentialRead(existing, req.user);

    const deleted = req.user.role === 'HOLDER'
      ? await credentialRepo.deleteCredentialForHolder(existing.id, req.user.id)
      : await credentialRepo.deleteCredential(existing.id);
    if (!deleted) throw new NotFoundError('Credential not found.');

    await auditRepo.logEvent({
      userId: req.user.id,
      action: req.user.role === 'HOLDER' ? 'CREDENTIAL_DELETED_BY_HOLDER' : 'CREDENTIAL_DELETED',
      resourceType: 'CREDENTIAL',
      resourceId: deleted.id,
      result: 'SUCCESS',
      metadata: { credentialIdentifier: deleted.credential_identifier, deletedMode: 'HARD' },
    });

    return sendSuccess(res, 200, 'Certificate permanently deleted from database.', { credential: deleted });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  issueCredential,
  validateBulkIssue,
  listCredentials,
  getCredential,
  getCredentialStatus,
  downloadCredentialPdf,
  retryDelivery,
  getOfferStatus,
  revokeCredential,
  deleteCredential,
};
