const QRCode = require('qrcode');
const { env } = require('../config/env');
const { sendSuccess } = require('../utils/response');
const { generateSecureToken, sha256Hex } = require('../utils/crypto');
const { NotFoundError, ForbiddenError, BadRequestError } = require('../utils/errors');
const credentialRepo = require('../repositories/credentialRepository');
const shareRepo = require('../repositories/shareRepository');
const auditRepo = require('../repositories/auditRepository');

async function listMyCredentials(req, res, next) {
  try {
    const { status = '', search = '', page = 1, limit = 20 } = req.query;
    const data = await credentialRepo.listCredentials({
      holderId: req.user.id,
      excludeHolderDeleted: true,
      status,
      search,
      page: Math.max(1, Number(page)),
      limit: Math.min(50, Math.max(1, Number(limit))),
    });
    return sendSuccess(res, 200, 'Student credentials retrieved.', data);
  } catch (err) {
    return next(err);
  }
}

async function getMyCredential(req, res, next) {
  try {
    const credential = await credentialRepo.findCredentialById(req.params.id);
    if (!credential || credential.holder_deleted_at) throw new NotFoundError('Credential not found.');
    if (credential.holder_id !== req.user.id) {
      throw new ForbiddenError('You can only access your own certificates.');
    }
    return sendSuccess(res, 200, 'Credential details retrieved.', { credential });
  } catch (err) {
    return next(err);
  }
}

async function deleteMyCredential(req, res, next) {
  try {
    const credential = await credentialRepo.findCredentialById(req.params.id);
    if (!credential) throw new NotFoundError('Credential not found.');
    if (credential.holder_id !== req.user.id) {
      throw new ForbiddenError('You can only delete your own certificates.');
    }
    const deleted = await credentialRepo.deleteCredentialForHolder(credential.id, req.user.id);
    if (!deleted) throw new NotFoundError('Credential not found.');

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'CREDENTIAL_DELETED_BY_HOLDER',
      resourceType: 'CREDENTIAL',
      resourceId: deleted.id,
      result: 'SUCCESS',
      metadata: { credentialIdentifier: deleted.credential_identifier, deletedMode: 'HARD' },
    });

    return sendSuccess(res, 200, 'Certificate permanently deleted from database.', { id: deleted.id });
  } catch (err) {
    return next(err);
  }
}

async function shareCredential(req, res, next) {
  try {
    const credential = await credentialRepo.findCredentialById(req.params.id);
    if (!credential) throw new NotFoundError('Credential not found.');
    if (credential.holder_id !== req.user.id) {
      throw new ForbiddenError('You can only share your own certificates.');
    }
    if (!['ISSUED', 'DELIVERED'].includes(credential.credential_status)) {
      throw new BadRequestError(`Cannot share certificate in status ${credential.credential_status}.`);
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = sha256Hex(rawToken);
    const minutes = req.body.expiresInMinutes || env.sharingLinkExpiryMinutes;
    const expiresAt = new Date(Date.now() + minutes * 60 * 1000);

    const share = await shareRepo.createShare({
      credentialId: credential.id,
      holderId: req.user.id,
      tokenHash,
      sharingMethod: req.body.sharingMethod,
      expiresAt,
    });

    // Deep link contains ONLY high-entropy opaque token (zero PII in URL/QR!)
    const deepLink = `${env.frontendUrl.replace(/\/+$/, '')}/verify/deep-link?token=${encodeURIComponent(rawToken)}`;
    const qrDataUrl = await QRCode.toDataURL(deepLink, { width: 280, margin: 2 });

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'CREDENTIAL_SHARED',
      resourceType: 'CREDENTIAL_SHARE',
      resourceId: share.id,
      result: 'SUCCESS',
      metadata: { sharingMethod: req.body.sharingMethod, credentialId: credential.id },
    });

    return sendSuccess(res, 201, 'Secure certificate sharing token generated.', {
      share: {
        id: share.id,
        credentialId: share.credential_id,
        sharingMethod: share.sharing_method,
        expiresAt: share.expires_at,
        isActive: share.is_active,
      },
      shareToken: rawToken,
      deepLink,
      qrDataUrl,
    });
  } catch (err) {
    return next(err);
  }
}

async function listMyShares(req, res, next) {
  try {
    const shares = await shareRepo.listSharesByHolder(req.user.id, req.query.credentialId || null);
    return sendSuccess(res, 200, 'Sharing history retrieved.', { items: shares });
  } catch (err) {
    return next(err);
  }
}

async function revokeShare(req, res, next) {
  try {
    const existing = await shareRepo.findShareById(req.params.id);
    if (!existing) throw new NotFoundError('Sharing link not found.');
    if (existing.holder_id !== req.user.id) {
      throw new ForbiddenError('You can only delete your own sharing links.');
    }
    const deleted = await shareRepo.deleteShare(existing.id, req.user.id);
    if (!deleted) throw new NotFoundError('Sharing link not found.');

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'CREDENTIAL_SHARE_DELETED',
      resourceType: 'CREDENTIAL_SHARE',
      resourceId: existing.id,
      result: 'SUCCESS',
    });

    return sendSuccess(res, 200, 'Sharing link deleted successfully.', { share: deleted });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listMyCredentials,
  getMyCredential,
  deleteMyCredential,
  shareCredential,
  listMyShares,
  revokeShare,
};
