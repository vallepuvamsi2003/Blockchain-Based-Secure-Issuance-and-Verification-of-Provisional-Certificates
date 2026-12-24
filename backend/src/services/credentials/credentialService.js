const crypto = require('crypto');
const { BadRequestError, ForbiddenError, NotFoundError, ConflictError } = require('../../utils/errors');
const { hashCredentialClaims } = require('../../utils/crypto');
const credentialRepo = require('../../repositories/credentialRepository');
const templateRepo = require('../../repositories/templateRepository');
const userRepo = require('../../repositories/userRepository');
const notificationRepo = require('../../repositories/notificationRepository');
const auditRepo = require('../../repositories/auditRepository');
const idsService = require('../blockchain/idsService');

function normalizedClaim(value) {
  return String(value || '').trim().toLowerCase();
}

function getDuplicateClaims(record) {
  return {
    rollNumber: normalizedClaim(record.rollNumber),
    academicYear: normalizedClaim(record.academicYear),
    degree: normalizedClaim(record.degree),
    branch: normalizedClaim(record.branch),
  };
}

function getDuplicateFingerprint(holderId, templateId, duplicateClaims) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify([holderId, templateId, ...Object.values(duplicateClaims)]))
    .digest('hex');
}

async function validateBulkIssue({ templateId, records }, issuerUser) {
  const template = await templateRepo.findTemplateById(templateId);
  if (!template) throw new NotFoundError('Selected certificate template was not found.');
  if (template.status !== 'ACTIVE') {
    throw new BadRequestError('Only ACTIVE certificate templates can be used to issue credentials.');
  }
  if (issuerUser.institutionId && template.institution_id !== issuerUser.institutionId) {
    throw new ForbiddenError('Template belongs to a different institution.');
  }

  const seen = new Set();
  const items = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    const result = { rowNumber: index + 2, status: 'valid', errors: [] };
    const holder = await userRepo.findUserById(record.holderId);
    if (!holder || holder.role_name !== 'HOLDER' || holder.account_status !== 'ACTIVE') {
      result.status = 'invalid';
      result.errors.push('Select an active registered Holder account.');
      items.push(result);
      continue;
    }

    const duplicateClaims = getDuplicateClaims(record);
    const fingerprint = getDuplicateFingerprint(holder.id, template.id, duplicateClaims);
    if (seen.has(fingerprint)) {
      result.status = 'duplicate';
      result.errors.push('Duplicates another record in this upload.');
    } else {
      seen.add(fingerprint);
      const existing = await credentialRepo.findDuplicateCredential({
        holderId: holder.id,
        templateId: template.id,
        duplicateClaims,
      });
      if (existing) {
        result.status = 'duplicate';
        result.errors.push('A matching active certificate already exists for this Holder and academic record.');
      }
    }
    items.push(result);
  }

  const counts = items.reduce(
    (summary, item) => {
      summary[item.status] += 1;
      return summary;
    },
    { valid: 0, duplicate: 0, invalid: 0 }
  );
  return { items, counts };
}

async function issueCredential(payload, issuerUser) {
  // Prevent duplicate issuance from retries
  if (payload.idempotencyKey) {
    const existing = await credentialRepo.findByIdempotencyKey(payload.idempotencyKey);
    if (existing) {
      const sameRequest =
        existing.template_id === payload.templateId &&
        existing.holder_id === payload.holderId &&
        ['rollNumber', 'academicYear', 'degree', 'branch'].every(
          (key) => normalizedClaim(existing.credential_claims?.[key]) === normalizedClaim(payload[key])
        );
      if (!sameRequest) {
        throw new ConflictError('This idempotency key was already used for a different certificate request.');
      }
      return { credential: existing, idempotentReplay: true };
    }
  }

  const template = await templateRepo.findTemplateById(payload.templateId);
  if (!template) {
    throw new NotFoundError('Selected certificate template was not found.');
  }
  if (template.status !== 'ACTIVE') {
    throw new BadRequestError('Only ACTIVE certificate templates can be used to issue credentials.');
  }
  if (issuerUser.institutionId && template.institution_id !== issuerUser.institutionId) {
    throw new ForbiddenError('Template belongs to a different institution.');
  }

  const holder = await userRepo.findUserById(payload.holderId);
  if (!holder || holder.role_name !== 'HOLDER') {
    throw new BadRequestError('Selected recipient must be an enrolled Holder account.');
  }
  if (holder.account_status !== 'ACTIVE') {
    throw new BadRequestError('Cannot issue a credential to an inactive Holder account.');
  }
  const holderDid = holder.did || `holder:${holder.id}`;

  const institution = await userRepo.getInstitutionById(template.institution_id);
  const issuerDid = institution?.issuer_did || issuerUser.did;
  if (!issuerDid) {
    throw new BadRequestError('Institution or Issuer DID is not configured.');
  }

  const issueDate = payload.issueDate ? new Date(payload.issueDate) : new Date();
  const validityMonths = Number(payload.validityMonths ?? template.template_configuration?.validityMonths ?? 12);
  const expiresAt = validityMonths > 0
    ? new Date(issueDate.getTime() + validityMonths * 30 * 24 * 60 * 60 * 1000)
    : null;

  const year = issueDate.getUTCFullYear();
  const credentialIdentifier = `CERT-${year}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const academicClaims = {
    credentialIdentifier,
    issuerDid,
    holderDid,
    institutionName: institution?.institution_name || template.institution_name,
    studentName: payload.studentName,
    fatherName: payload.fatherName || '',
    motherName: payload.motherName || '',
    rollNumber: payload.rollNumber,
    hallTicketNumber: payload.hallTicketNumber || payload.rollNumber,
    aadhaarLastFour: payload.aadhaarLastFour || '',
    registrationNumber: payload.registrationNumber,
    degree: payload.degree,
    branch: payload.branch,
    academicYear: payload.academicYear,
    graduationYear: Number(payload.graduationYear),
    cgpa: Number(payload.cgpa).toFixed(2),
    examMonthYear: payload.examMonthYear ||
      `${new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(issueDate)}, ${issueDate.getUTCFullYear()}`,
    classification: payload.classification || payload.remarks || '',
    issuedAt: issueDate.toISOString(),
    expiresAt: expiresAt ? expiresAt.toISOString() : '',
    remarks: payload.remarks || '',
    issuerName: payload.issuerName || issuerUser.fullName,
    issuerDesignation: payload.issuerDesignation || template.template_configuration?.issuerDesignation || 'Controller of Examinations',
  };
  const duplicateClaims = getDuplicateClaims(academicClaims);
  const duplicateFingerprint = getDuplicateFingerprint(holder.id, template.id, duplicateClaims);
  const templateSnapshot = { ...template.template_configuration };

  // Create initial pending record before calling blockchain/IDS so partial failures are auditable
  const pending = await credentialRepo.createPendingCredential({
    credentialIdentifier,
    templateId: template.id,
    templateVersion: template.version,
    issuerId: issuerUser.id,
    holderId: holder.id,
    institutionId: template.institution_id,
    issuerDid,
    schemaReference: 'pending',
    credentialDefinitionReference: 'pending',
    credentialHash: hashCredentialClaims({
      ...academicClaims,
      schemaReference: 'pending',
      credentialDefinitionReference: 'pending',
    }),
    credentialReference: 'pending',
    credentialClaims: academicClaims,
    templateSnapshot,
    duplicateFingerprint,
    duplicateClaims,
    idempotencyKey: payload.idempotencyKey || null,
    issuedAt: issueDate,
    expiresAt,
    credentialStatus: 'ISSUANCE_PENDING',
    deliveryStatus: 'PENDING',
  });
  if (pending.duplicate) {
    throw new ConflictError('A matching certificate is already active for this Holder, template, and academic record.');
  }

  try {
    const idsResult = await idsService.issueCredential({
      credentialIdentifier,
      issuerDid,
      holderDid,
      schemaName: 'ProvisionalAcademicCertificate',
      schemaVersion: `${template.version}.0`,
      claims: academicClaims,
      expiresAt,
    });

    const finalClaims = {
      ...academicClaims,
      ...(idsResult.digitalProof ? { _digitalProof: idsResult.digitalProof } : {}),
    };

    const finalCredentialHash = hashCredentialClaims({
      ...academicClaims,
      schemaReference: idsResult.schemaReference,
      credentialDefinitionReference: idsResult.credentialDefinitionReference,
    });
    const credentialStatus = idsResult.simulated
      ? (idsResult.delivered ? 'DELIVERED' : 'ISSUED')
      : 'ISSUANCE_PENDING';
    const deliveryStatus = idsResult.delivered ? 'DELIVERED' : 'PENDING';

    // Update hash + claims + ledger references atomically
    await credentialRepo.finalizeCredentialIssuance(pending.id, {
      credentialReference: idsResult.credentialReference,
      schemaReference: idsResult.schemaReference,
      credentialDefinitionReference: idsResult.credentialDefinitionReference,
      credentialClaims: finalClaims,
      templateSnapshot: {
        ...templateSnapshot,
        _developmentSample: idsResult.simulated,
      },
      credentialStatus,
      deliveryStatus,
      idsCredentialExchangeId: idsResult.credentialExchangeId,
      idsOfferShortUrl: idsResult.offerShortUrl,
      idsOfferStatus: idsResult.simulated ? 'SIMULATED' : 'OFFER_CREATED',
      ledgerRecord: {
        operationType: 'CREDENTIAL_ISSUE',
        networkName: idsResult.networkName,
        ledgerReference:
          idsResult.ledgerReference ||
          idsResult.credentialExchangeId ||
          idsResult.offerShortUrl ||
          `issue:${credentialIdentifier}`,
        operationStatus: idsResult.operationStatus,
      },
    });

    // Ensure canonical credential_hash matches final schemaReference & credDefReference
    const { query } = require('../../config/db');
    await query(`UPDATE credentials SET credential_hash = $2 WHERE id = $1`, [pending.id, finalCredentialHash]);

    if (idsResult.simulated) {
      await notificationRepo.createNotification({
        userId: holder.id,
        title: 'New Provisional Certificate Issued',
        message: `Your ${payload.degree} (${payload.branch}) provisional certificate ${credentialIdentifier} has been issued.`,
        notificationType: 'SUCCESS',
      });
    } else {
      await notificationRepo.createNotification({
        userId: holder.id,
        title: 'Provisional Certificate Offer Ready',
        message: `A wallet offer for certificate ${credentialIdentifier} is ready. Scan its QR code to accept.`,
        notificationType: 'INFO',
      });
    }

    await auditRepo.logEvent({
      userId: issuerUser.id,
      action: 'CREDENTIAL_ISSUED',
      resourceType: 'CREDENTIAL',
      resourceId: pending.id,
      result: 'SUCCESS',
      metadata: {
        credentialIdentifier,
        holderId: holder.id,
        templateId: template.id,
        templateVersion: template.version,
        simulated: idsResult.simulated,
      },
    });

    const updated = await credentialRepo.findCredentialById(pending.id);
    return { credential: updated, simulated: idsResult.simulated, idempotentReplay: false };
  } catch (err) {
    await credentialRepo.finalizeCredentialIssuance(pending.id, {
      credentialStatus: 'FAILED',
      deliveryStatus: 'FAILED',
      ledgerRecord: {
        operationType: 'CREDENTIAL_ISSUE',
        networkName: 'BCovrin Test Network',
        ledgerReference: `failed:${credentialIdentifier}`,
        operationStatus: 'FAILED',
      },
    }).catch(() => {});

    await auditRepo.logEvent({
      userId: issuerUser.id,
      action: 'CREDENTIAL_ISSUE_FAILED',
      resourceType: 'CREDENTIAL',
      resourceId: pending.id,
      result: 'FAILURE',
      metadata: { error: err.message },
    }).catch(() => {});

    throw err;
  }
}

async function retryCredentialDelivery(credentialId, issuerUser) {
  const credential = await credentialRepo.findCredentialById(credentialId);
  if (!credential) {
    throw new NotFoundError('Credential not found.');
  }
  if (credential.issuer_id !== issuerUser.id) {
    throw new ForbiddenError('You can only manage delivery for credentials you issued.');
  }
  if (['REVOKED', 'EXPIRED', 'FAILED'].includes(credential.credential_status)) {
    throw new BadRequestError(`Cannot retry delivery for credential in status ${credential.credential_status}.`);
  }

  if (!idsService.getCapabilities().simulated) {
    if (!credential.ids_credential_exchange_id) {
      throw new BadRequestError(
        'This record has no e-IDStack offer to check. It cannot be marked delivered locally.',
        [],
        'IDS_OFFER_NOT_FOUND'
      );
    }
    return pollCredentialOfferStatus(credentialId, issuerUser);
  }

  const updated = await credentialRepo.updateCredentialDelivery(credential.id, {
    credentialStatus: 'DELIVERED',
    deliveryStatus: 'DELIVERED',
  });

  if (credential.holder_id) {
    await notificationRepo.createNotification({
      userId: credential.holder_id,
      title: 'Provisional Certificate Delivered',
      message: `Certificate ${credential.credential_identifier} has been delivered to your holder wallet.`,
      notificationType: 'INFO',
    });
  }

  await auditRepo.logEvent({
    userId: issuerUser.id,
    action: 'CREDENTIAL_DELIVERY_RETRIED',
    resourceType: 'CREDENTIAL',
    resourceId: credential.id,
    result: 'SUCCESS',
  });

  return updated;
}

async function pollCredentialOfferStatus(credentialId, issuerUser) {
  const credential = await credentialRepo.findCredentialById(credentialId);
  if (!credential) {
    throw new NotFoundError('Credential not found.');
  }
  if (issuerUser.role !== 'ADMIN' && credential.issuer_id !== issuerUser.id) {
    throw new ForbiddenError('You can only check offers for credentials you issued.');
  }
  if (!credential.ids_credential_exchange_id) {
    throw new BadRequestError('No e-IDStack offer is attached to this credential.', [], 'IDS_OFFER_NOT_FOUND');
  }

  const response = await idsService.getCredentialOfferStatus(credential.ids_credential_exchange_id);
  const externalStatus = String(
    response.status ||
      response.state ||
      response.credentialExchange?.state ||
      response.credentialExchange?.status ||
      'pending'
  );
  const normalized = externalStatus.toLowerCase().replace(/[\s_-]+/g, '');
  const delivered = ['done', 'completed', 'credentialissued', 'issued', 'accepted'].includes(normalized);
  const failed = ['abandoned', 'rejected', 'failed', 'error'].includes(normalized);
  const updated = await credentialRepo.updateCredentialOfferStatus(credential.id, {
    credentialStatus: delivered ? 'DELIVERED' : failed ? 'FAILED' : 'ISSUANCE_PENDING',
    deliveryStatus: delivered ? 'DELIVERED' : failed ? 'FAILED' : 'PENDING',
    idsOfferStatus: externalStatus,
  });

  if (delivered && credential.delivery_status !== 'DELIVERED' && credential.holder_id) {
    await notificationRepo.createNotification({
      userId: credential.holder_id,
      title: 'Provisional Certificate Delivered',
      message: `Certificate ${credential.credential_identifier} was accepted into your wallet.`,
      notificationType: 'SUCCESS',
    });
  }
  return updated;
}

async function revokeCredential(credentialId, reason, issuerUser) {
  const credential = await credentialRepo.findCredentialById(credentialId);
  if (!credential) {
    throw new NotFoundError('Credential not found.');
  }
  if (issuerUser.role !== 'ADMIN' && credential.issuer_id !== issuerUser.id) {
    throw new ForbiddenError('You can only revoke credentials you issued.');
  }
  if (credential.credential_status === 'REVOKED') {
    throw new BadRequestError('Credential is already revoked.');
  }

  const revResult = await idsService.revokeIssuedCredential(credential);

  await credentialRepo.revokeCredential(credential.id, {
    operationType: 'CREDENTIAL_REVOKE',
    networkName: revResult.networkName,
    ledgerReference: revResult.ledgerReference,
    operationStatus: revResult.operationStatus,
  });

  if (credential.holder_id) {
    await notificationRepo.createNotification({
      userId: credential.holder_id,
      title: 'Provisional Certificate Revoked',
      message: `Certificate ${credential.credential_identifier} was revoked. Reason: ${reason || 'Administrative revocation'}.`,
      notificationType: 'WARNING',
    });
  }

  await auditRepo.logEvent({
    userId: issuerUser.id,
    action: 'CREDENTIAL_REVOKED',
    resourceType: 'CREDENTIAL',
    resourceId: credential.id,
    result: 'SUCCESS',
    metadata: { reason: reason || 'Not specified', simulated: revResult.simulated },
  });

  return credentialRepo.findCredentialById(credential.id);
}

module.exports = {
  validateBulkIssue,
  issueCredential,
  retryCredentialDelivery,
  pollCredentialOfferStatus,
  revokeCredential,
};
