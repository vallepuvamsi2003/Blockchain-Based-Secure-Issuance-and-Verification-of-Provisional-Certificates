const { sha256Hex, hashCredentialClaims } = require('../../utils/crypto');
const { ServiceUnavailableError, BadRequestError, ForbiddenError, NotFoundError } = require('../../utils/errors');
const { env } = require('../../config/env');
const credentialRepo = require('../../repositories/credentialRepository');
const shareRepo = require('../../repositories/shareRepository');
const verificationRepo = require('../../repositories/verificationRepository');
const auditRepo = require('../../repositories/auditRepository');
const idsService = require('../blockchain/idsService');

function buildSteps(stepsState) {
  return [
    { key: 'resolving_credential', label: 'Resolving credential', status: stepsState.resolving || 'pending' },
    { key: 'checking_issuer', label: 'Checking issuer identity', status: stepsState.issuer || 'pending' },
    { key: 'validating_proof', label: 'Validating cryptographic proof', status: stepsState.proof || 'pending' },
    { key: 'checking_integrity', label: 'Checking credential integrity', status: stepsState.integrity || 'pending' },
    { key: 'checking_expiration', label: 'Checking expiration', status: stepsState.expiration || 'pending' },
    { key: 'checking_revocation', label: 'Checking revocation status', status: stepsState.revocation || 'pending' },
  ];
}

function getRevealedAttribute(attributes, name) {
  const entry = Array.isArray(attributes)
    ? attributes.find((item) => item?.name === name)
    : attributes?.[name];
  if (entry === undefined || entry === null) return null;
  const value = typeof entry === 'object'
    ? entry.raw ?? entry.value ?? entry.revealedValue
    : entry;
  return value === undefined || value === null ? null : String(value);
}

function matchesIssuedCredential(credential, revealedAttributes) {
  if (!credential || !revealedAttributes || typeof revealedAttributes !== 'object') return false;
  const claims = credential.credential_claims || {};
  const computedHash = hashCredentialClaims({
    ...claims,
    credentialIdentifier: credential.credential_identifier,
    issuerDid: credential.issuer_did,
    holderDid: credential.holder_did || claims.holderDid,
    schemaReference: credential.schema_reference,
    credentialDefinitionReference: credential.credential_definition_reference,
    issuedAt: credential.issued_at,
    expiresAt: credential.expires_at,
  });
  if (computedHash !== credential.credential_hash) return false;

  const expected = {
    credentialIdentifier: credential.credential_identifier,
    studentName: claims.studentName || credential.holder_name,
    rollNumber: claims.rollNumber,
    degree: claims.degree,
    institutionName: claims.institutionName || credential.institution_name,
  };
  return Object.entries(expected).every(([name, value]) => {
    const revealed = getRevealedAttribute(revealedAttributes, name);
    return value !== undefined && value !== null && revealed === String(value);
  });
}

async function recordAndBuildResponse({
  credential = null,
  verifierId,
  verificationMethod,
  verificationStatus,
  signatureStatus,
  integrityStatus,
  expirationStatus,
  revocationStatus,
  failureReason = null,
  failureCategory = null,
  diagnosticInfo = {},
  steps,
  simulated = false,
}) {
  const { verificationLog, failedLog } = await verificationRepo.recordVerificationAttempt({
    credentialId: credential?.id || null,
    verifierId,
    verificationMethod,
    verificationStatus,
    signatureStatus,
    integrityStatus,
    expirationStatus,
    revocationStatus,
    failureReason,
    failureCategory,
    diagnosticInfo,
  });

  await auditRepo.logEvent({
    userId: verifierId,
    action: verificationStatus === 'VALID' ? 'CREDENTIAL_VERIFIED_VALID' : 'CREDENTIAL_VERIFIED_FAILED',
    resourceType: 'VERIFICATION',
    resourceId: verificationLog.id,
    result: verificationStatus === 'VALID' ? 'SUCCESS' : 'FAILURE',
    metadata: {
      credentialIdentifier: credential?.credential_identifier || null,
      verificationStatus,
      failureCategory,
      simulated,
    },
  });

  const claims = credential?.credential_claims || {};
  return {
    verificationId: verificationLog.id,
    correlationId: failedLog?.correlation_id || null,
    verificationStatus,
    signatureStatus,
    integrityStatus,
    expirationStatus,
    revocationStatus,
    failureReason,
    failureCategory,
    verifiedAt: verificationLog.verified_at,
    simulated,
    steps,
    credential: credential
      ? {
          id: credential.id,
          credentialIdentifier: credential.credential_identifier,
          studentName: claims.studentName || credential.holder_name,
          rollNumber: claims.rollNumber,
          degree: claims.degree,
          branch: claims.branch,
          academicYear: claims.academicYear,
          graduationYear: claims.graduationYear,
          cgpa: claims.cgpa,
          institutionName: claims.institutionName || credential.institution_name,
          issuedAt: credential.issued_at,
          expiresAt: credential.expires_at,
          issuerDid: credential.issuer_did,
          schemaReference: credential.schema_reference,
          credentialDefinitionReference: credential.credential_definition_reference,
          credentialReference: credential.credential_reference,
          credentialStatus: credential.credential_status,
        }
      : null,
  };
}

async function runCryptographicVerification({ credential, verifierId, verificationMethod, presentedProof = null, claimsOverride = null }) {
  if (!credential) {
    return recordAndBuildResponse({
      credential: null,
      verifierId,
      verificationMethod,
      verificationStatus: 'INVALID_NOT_FOUND',
      signatureStatus: 'UNCHECKED',
      integrityStatus: 'UNCHECKED',
      expirationStatus: 'UNCHECKED',
      revocationStatus: 'UNCHECKED',
      failureReason: 'Credential could not be located in the registry.',
      failureCategory: 'UNKNOWN_CREDENTIAL',
      steps: buildSteps({ resolving: 'failed' }),
    });
  }

  let idsResult;
  try {
    idsResult = await idsService.verifyIssuedCredential({ credential, presentedProof });
  } catch (err) {
    const isUnavailable = err instanceof ServiceUnavailableError;
    return recordAndBuildResponse({
      credential,
      verifierId,
      verificationMethod,
      verificationStatus: 'VERIFICATION_UNAVAILABLE',
      signatureStatus: 'UNAVAILABLE',
      integrityStatus: 'UNCHECKED',
      expirationStatus: 'UNCHECKED',
      revocationStatus: 'UNAVAILABLE',
      failureReason: isUnavailable ? err.message : 'Verification service encountered an infrastructure failure.',
      failureCategory: 'BLOCKCHAIN_SERVICE_UNAVAILABLE',
      diagnosticInfo: { code: err.code || 'SERVICE_UNAVAILABLE' },
      steps: buildSteps({ resolving: 'done', issuer: 'unavailable', proof: 'unavailable' }),
    });
  }

  // Record ledger verification event
  await credentialRepo.createBlockchainRecord({
    credentialId: credential.id,
    operationType: 'CREDENTIAL_VERIFY',
    networkName: idsResult.simulated ? 'BCovrin Test Network (Simulated)' : 'BCovrin Test Network',
    ledgerReference: idsResult.ledgerReference || credential.credential_reference,
    operationStatus: idsResult.simulated ? 'SIMULATED' : 'CONFIRMED',
  });

  if (!idsResult.issuerTrusted) {
    return recordAndBuildResponse({
      credential,
      verifierId,
      verificationMethod,
      verificationStatus: 'INVALID_UNTRUSTED_ISSUER',
      signatureStatus: 'INVALID',
      integrityStatus: 'UNCHECKED',
      expirationStatus: 'UNCHECKED',
      revocationStatus: idsResult.revocationStatus,
      failureReason: 'Credential issuer DID is not recognized as a trusted institution.',
      failureCategory: 'UNTRUSTED_ISSUER',
      simulated: idsResult.simulated,
      steps: buildSteps({ resolving: 'done', issuer: 'failed' }),
    });
  }

  if (!idsResult.signatureValid) {
    return recordAndBuildResponse({
      credential,
      verifierId,
      verificationMethod,
      verificationStatus: 'INVALID_INVALID_PROOF',
      signatureStatus: 'INVALID',
      integrityStatus: 'UNCHECKED',
      expirationStatus: 'UNCHECKED',
      revocationStatus: idsResult.revocationStatus,
      failureReason: idsResult.reason || 'Digital signature or cryptographic proof validation failed.',
      failureCategory: 'INVALID_DIGITAL_SIGNATURE',
      simulated: idsResult.simulated,
      steps: buildSteps({ resolving: 'done', issuer: 'done', proof: 'failed' }),
    });
  }

  // Canonical SHA-256 integrity validation
  const claimsToCheck = claimsOverride || credential.credential_claims || {};
  const computedHash = hashCredentialClaims({
    ...claimsToCheck,
    credentialIdentifier: credential.credential_identifier,
    issuerDid: credential.issuer_did,
    holderDid: credential.holder_did || claimsToCheck.holderDid,
    schemaReference: credential.schema_reference,
    credentialDefinitionReference: credential.credential_definition_reference,
    issuedAt: credential.issued_at,
    expiresAt: credential.expires_at,
  });

  if (computedHash !== credential.credential_hash) {
    return recordAndBuildResponse({
      credential,
      verifierId,
      verificationMethod,
      verificationStatus: 'INVALID_TAMPERED',
      signatureStatus: 'VALID',
      integrityStatus: 'INVALID',
      expirationStatus: 'UNCHECKED',
      revocationStatus: idsResult.revocationStatus,
      failureReason: 'Credential integrity check failed: canonical SHA-256 digest mismatch indicates tampering.',
      failureCategory: 'TAMPERED_CREDENTIAL',
      simulated: idsResult.simulated,
      steps: buildSteps({ resolving: 'done', issuer: 'done', proof: 'done', integrity: 'failed' }),
    });
  }

  // Expiration check
  const isExpired =
    credential.credential_status === 'EXPIRED' ||
    (credential.expires_at && new Date(credential.expires_at).getTime() <= Date.now());

  if (isExpired) {
    return recordAndBuildResponse({
      credential,
      verifierId,
      verificationMethod,
      verificationStatus: 'INVALID_EXPIRED',
      signatureStatus: 'VALID',
      integrityStatus: 'VALID',
      expirationStatus: 'EXPIRED',
      revocationStatus: idsResult.revocationStatus,
      failureReason: 'Credential validity period has expired.',
      failureCategory: 'EXPIRED_CREDENTIAL',
      simulated: idsResult.simulated,
      steps: buildSteps({
        resolving: 'done',
        issuer: 'done',
        proof: 'done',
        integrity: 'done',
        expiration: 'failed',
      }),
    });
  }

  // Revocation check
  const isRevoked =
    idsResult.revocationStatus === 'REVOKED' || credential.credential_status === 'REVOKED';

  if (isRevoked) {
    return recordAndBuildResponse({
      credential,
      verifierId,
      verificationMethod,
      verificationStatus: 'INVALID_REVOKED',
      signatureStatus: 'VALID',
      integrityStatus: 'VALID',
      expirationStatus: 'VALID',
      revocationStatus: 'REVOKED',
      failureReason: 'Credential has been revoked by the issuing institution.',
      failureCategory: 'REVOKED_CREDENTIAL',
      simulated: idsResult.simulated,
      steps: buildSteps({
        resolving: 'done',
        issuer: 'done',
        proof: 'done',
        integrity: 'done',
        expiration: 'done',
        revocation: 'failed',
      }),
    });
  }

  return recordAndBuildResponse({
    credential,
    verifierId,
    verificationMethod,
    verificationStatus: 'VALID',
    signatureStatus: 'VALID',
    integrityStatus: 'VALID',
    expirationStatus: 'VALID',
    revocationStatus: idsResult.revocationChecked ? 'ACTIVE' : 'UNSUPPORTED',
    simulated: idsResult.simulated,
    steps: buildSteps({
      resolving: 'done',
      issuer: 'done',
      proof: 'done',
      integrity: 'done',
      expiration: 'done',
      revocation: idsResult.revocationChecked ? 'done' : 'unsupported',
    }),
  });
}

async function verifyCredentialWithConfiguredService({ credential, verifierId, verificationMethod }) {
  if (idsService.getCapabilities().simulated) {
    return runCryptographicVerification({ credential, verifierId, verificationMethod });
  }
  const proofRequest = await createIdsWalletProofRequest({
    credentialIdentifier: credential.credential_identifier,
    verifierId,
  });
  if (proofRequest.completed) return proofRequest.result;
  return {
    verificationStatus: 'PROOF_PENDING',
    walletProofRequest: proofRequest.request,
    simulated: false,
    steps: buildSteps({ resolving: 'done', issuer: 'pending', proof: 'pending' }),
  };
}

async function verifyBySharingToken({ token, verifierId, verificationMethod }) {
  if (!token || typeof token !== 'string') {
    return recordAndBuildResponse({
      verifierId,
      verificationMethod,
      verificationStatus: 'INVALID_NOT_FOUND',
      signatureStatus: 'UNCHECKED',
      integrityStatus: 'UNCHECKED',
      expirationStatus: 'UNCHECKED',
      revocationStatus: 'UNCHECKED',
      failureReason: 'Missing or malformed verification token.',
      failureCategory: verificationMethod === 'QR_CODE' ? 'INVALID_QR_CODE' : 'EXPIRED_SHARING_LINK',
      steps: buildSteps({ resolving: 'failed' }),
    });
  }

  const share = await shareRepo.findShareByTokenHash(sha256Hex(token));
  if (!share) {
    return recordAndBuildResponse({
      verifierId,
      verificationMethod,
      verificationStatus: 'INVALID_NOT_FOUND',
      signatureStatus: 'UNCHECKED',
      integrityStatus: 'UNCHECKED',
      expirationStatus: 'UNCHECKED',
      revocationStatus: 'UNCHECKED',
      failureReason: 'Sharing token does not match any authorized credential share.',
      failureCategory: verificationMethod === 'QR_CODE' ? 'INVALID_QR_CODE' : 'UNKNOWN_CREDENTIAL',
      steps: buildSteps({ resolving: 'failed' }),
    });
  }

  if (!share.is_active || new Date(share.expires_at).getTime() <= Date.now()) {
    const credential = await credentialRepo.findCredentialById(share.credential_id);
    return recordAndBuildResponse({
      credential,
      verifierId,
      verificationMethod,
      verificationStatus: 'INVALID_EXPIRED',
      signatureStatus: 'UNCHECKED',
      integrityStatus: 'UNCHECKED',
      expirationStatus: 'EXPIRED',
      revocationStatus: 'UNCHECKED',
      failureReason: share.is_active ? 'Certificate sharing link has expired.' : 'Certificate sharing link was revoked by the student.',
      failureCategory: 'EXPIRED_SHARING_LINK',
      steps: buildSteps({ resolving: 'failed' }),
    });
  }

  const credential = await credentialRepo.findCredentialById(share.credential_id);
  return verifyCredentialWithConfiguredService({ credential, verifierId, verificationMethod });
}

async function verifyByQr({ qrPayload, verifierId }) {
  let token = null;
  let credentialIdentifier = null;

  if (typeof qrPayload === 'string') {
    const trimmed = qrPayload.trim();
    try {
      const parsed = JSON.parse(trimmed);
      token = parsed.shareToken || parsed.token || null;
      credentialIdentifier = parsed.credentialIdentifier || null;
      if (!token && parsed.verificationUrl) {
        const u = new URL(parsed.verificationUrl);
        token = u.searchParams.get('token');
      }
    } catch {
      if (trimmed.includes('token=')) {
        try {
          const u = new URL(trimmed);
          token = u.searchParams.get('token');
        } catch {
          const match = trimmed.match(/token=([^&\s]+)/);
          token = match ? match[1] : null;
        }
      } else if (trimmed.startsWith('CERT-')) {
        credentialIdentifier = trimmed;
      } else if (trimmed.length >= 20) {
        token = trimmed;
      }
    }
  } else if (qrPayload && typeof qrPayload === 'object') {
    token = qrPayload.shareToken || qrPayload.token || null;
    credentialIdentifier = qrPayload.credentialIdentifier || null;
  }

  if (token) {
    return verifyBySharingToken({ token, verifierId, verificationMethod: 'QR_CODE' });
  }

  if (credentialIdentifier) {
    const credential = await credentialRepo.findCredentialByIdentifier(credentialIdentifier);
    if (!credential) {
      return runCryptographicVerification({ credential, verifierId, verificationMethod: 'QR_CODE' });
    }
    return verifyCredentialWithConfiguredService({
      credential,
      verifierId,
      verificationMethod: 'QR_CODE',
    });
  }

  return recordAndBuildResponse({
    verifierId,
    verificationMethod: 'QR_CODE',
    verificationStatus: 'INVALID_NOT_FOUND',
    signatureStatus: 'UNCHECKED',
    integrityStatus: 'UNCHECKED',
    expirationStatus: 'UNCHECKED',
    revocationStatus: 'UNCHECKED',
    failureReason: 'QR code payload is invalid or does not reference a CertVerify credential.',
    failureCategory: 'INVALID_QR_CODE',
    steps: buildSteps({ resolving: 'failed' }),
  });
}

async function verifyByPresentation({ credentialIdentifier, presentedProof = null, claimsOverride = null, verifierId }) {
  const credential = await credentialRepo.findCredentialByIdentifier(credentialIdentifier);
  if (credential && !idsService.getCapabilities().simulated) {
    return verifyCredentialWithConfiguredService({
      credential,
      verifierId,
      verificationMethod: 'PRESENTATION',
    });
  }
  return runCryptographicVerification({
    credential,
    verifierId,
    verificationMethod: 'PRESENTATION',
    presentedProof,
    claimsOverride,
  });
}

async function createIdsWalletProofRequest({ credentialIdentifier, verifierId }) {
  const credential = await credentialRepo.findCredentialByIdentifier(credentialIdentifier);
  if (!credential) {
    throw new NotFoundError('Credential could not be located in the registry.');
  }

  if (idsService.getCapabilities().simulated) {
    const result = await runCryptographicVerification({
      credential,
      verifierId,
      verificationMethod: 'PRESENTATION',
    });
    return { completed: true, result };
  }

  const credentialDefinitionId =
    credential.credential_definition_reference || env.idsCredentialDefinitionId;
  if (!credentialDefinitionId || credentialDefinitionId === 'pending') {
    throw new BadRequestError(
      'This credential has no e-IDStack credential definition. Configure IDS_CREDENTIAL_DEFINITION_ID and issue it again.',
      [],
      'IDS_CREDENTIAL_PROFILE_NOT_CONFIGURED'
    );
  }

  const proofRequest = await idsService.createVerificationProofRequest({
    credentialDefinitionId,
    attributes: [
      { name: 'credentialIdentifier' },
      { name: 'studentName' },
      { name: 'rollNumber' },
      { name: 'degree' },
      { name: 'institutionName' },
    ],
    comment: `Verify provisional certificate ${credentialIdentifier}`,
  });
  const proofRecordId = proofRequest.proofRecordId || proofRequest.id;
  const shortUrl = proofRequest.shortUrl;
  if (!proofRecordId || !shortUrl) {
    throw new ServiceUnavailableError(
      'e-IDStack did not return a proof record ID and wallet URL.',
      'IDS_INVALID_PROOF_REQUEST_RESPONSE'
    );
  }

  const expiresAt = proofRequest.expiresAt
    ? new Date(proofRequest.expiresAt)
    : new Date(Date.now() + env.challengeExpiryMinutes * 60 * 1000);
  const request = await verificationRepo.createIdsVerificationRequest({
    credentialId: credential.id,
    verifierId,
    proofRecordId,
    shortUrl,
    expiresAt,
  });

  return {
    completed: false,
    request: {
      id: request.id,
      shortUrl: request.short_url,
      expiresAt: request.expires_at,
      status: request.request_status,
    },
  };
}

async function pollIdsWalletProofRequest({ requestId, verifierId, isAdmin = false }) {
  const request = await verificationRepo.findIdsVerificationRequest(requestId);
  if (!request) {
    throw new NotFoundError('Wallet proof request not found.');
  }
  if (!isAdmin && request.verifier_id !== verifierId) {
    throw new ForbiddenError('You can only check proof requests created by your account.');
  }
  if (request.verification_log_id) {
    const existingCred =
      request.request_status === 'VALID' && request.credential_id
        ? await credentialRepo.findCredentialById(request.credential_id)
        : null;
    const existingClaims = existingCred?.credential_claims || {};
    return {
      status: request.request_status,
      verified: request.verified,
      issuerTrusted: request.issuer_trusted,
      verificationStatus: request.verification_status,
      failureReason: request.failure_reason,
      integrityStatus: request.integrity_status,
      expirationStatus: request.expiration_status,
      revocationStatus: request.revocation_status,
      verificationId: request.verification_log_id,
      credentialIdentifier: request.credential_identifier,
      credential: existingCred
        ? {
            credentialIdentifier: existingCred.credential_identifier,
            studentName: existingClaims.studentName || existingCred.holder_name,
            institutionName: existingClaims.institutionName || existingCred.institution_name,
            degree: existingClaims.degree,
            branch: existingClaims.branch,
            issuedAt: existingCred.issued_at,
            expiresAt: existingCred.expires_at,
            issuerDid: existingCred.issuer_did,
            schemaReference: existingCred.schema_reference,
          }
        : null,
    };
  }
  if (new Date(request.expires_at).getTime() <= Date.now()) {
    return { status: 'EXPIRED', verified: false, issuerTrusted: false };
  }

  const statusResult = await idsService.getVerificationProofStatus(request.proof_record_id);
  const externalStatus = String(
    statusResult.status || statusResult.state || statusResult.proofRecord?.state || 'pending'
  ).toLowerCase();
  const isComplete = ['done', 'completed', 'verified'].includes(externalStatus);
  const isRejected = ['abandoned', 'rejected', 'failed', 'error'].includes(externalStatus);

  if (!isComplete && !isRejected) {
    await verificationRepo.updateIdsVerificationRequestStatus(request.id, externalStatus.toUpperCase().slice(0, 32));
    return { status: externalStatus.toUpperCase(), verified: false, issuerTrusted: false };
  }

  const verified =
    isComplete &&
    (statusResult.verified === true || statusResult.cryptographicallyValid === true);
  const issuerTrusted =
    isComplete &&
    (statusResult.issuerTrusted === true || statusResult.trust?.issuerTrusted === true);
  const credential = request.credential_id
    ? await credentialRepo.findCredentialById(request.credential_id)
    : null;
  const revealedAttributes =
    statusResult.revealedAttributes ||
    statusResult.proof?.revealedAttributes ||
    statusResult.presentation?.revealedAttributes;
  const claimsMatch = verified && matchesIssuedCredential(credential, revealedAttributes);
  const isExpired = Boolean(
    credential &&
      (credential.credential_status === 'EXPIRED' ||
        (credential.expires_at && new Date(credential.expires_at).getTime() <= Date.now()))
  );
  const isRevoked = credential?.credential_status === 'REVOKED';
  const isValid =
    verified && issuerTrusted && claimsMatch && !isExpired && !isRevoked;
  let verificationStatus = 'VALID';
  let failureReason = null;
  let failureCategory = null;
  if (!verified) {
    verificationStatus = 'INVALID_INVALID_PROOF';
    failureReason = 'The presented credential proof did not verify.';
    failureCategory = 'INVALID_PROOF';
  } else if (!issuerTrusted) {
    verificationStatus = 'INVALID_UNTRUSTED_ISSUER';
    failureReason = 'The presented credential was not issued by a trusted issuer.';
    failureCategory = 'UNTRUSTED_ISSUER';
  } else if (!claimsMatch) {
    verificationStatus = 'INVALID_TAMPERED';
    failureReason = 'The presented credential claims do not match the issued registry record.';
    failureCategory = 'TAMPERED_CREDENTIAL';
  } else if (isExpired) {
    verificationStatus = 'INVALID_EXPIRED';
    failureReason = 'Credential validity period has expired.';
    failureCategory = 'EXPIRED_CREDENTIAL';
  } else if (isRevoked) {
    verificationStatus = 'INVALID_REVOKED';
    failureReason = 'Credential has been revoked by the issuing institution.';
    failureCategory = 'REVOKED_CREDENTIAL';
  }
  const finalized = await verificationRepo.finalizeIdsVerificationRequest({
    id: request.id,
    requestStatus: isValid ? 'VALID' : 'INVALID',
    verified,
    issuerTrusted,
    verificationStatus,
    signatureStatus: verified ? 'VALID' : 'INVALID',
    integrityStatus: claimsMatch ? 'VALID' : 'INVALID',
    expirationStatus: isExpired ? 'EXPIRED' : 'VALID',
    revocationStatus: isRevoked ? 'REVOKED' : 'UNSUPPORTED',
    failureReason,
    failureCategory,
  });
  if (finalized.alreadyFinalized) {
    return {
      status: finalized.request.request_status,
      verified: finalized.request.verified,
      issuerTrusted: finalized.request.issuer_trusted,
      verificationStatus: finalized.request.verification_status,
      failureReason: finalized.request.failure_reason,
      integrityStatus: finalized.request.integrity_status,
      expirationStatus: finalized.request.expiration_status,
      revocationStatus: finalized.request.revocation_status,
      verificationId: finalized.verificationId,
      credentialIdentifier: finalized.request.credential_identifier,
    };
  }

  await auditRepo.logEvent({
    userId: verifierId,
    action: isValid ? 'CREDENTIAL_VERIFIED_VALID' : 'CREDENTIAL_VERIFIED_FAILED',
    resourceType: 'VERIFICATION',
    resourceId: finalized.verificationId,
    result: isValid ? 'SUCCESS' : 'FAILURE',
    metadata: {
      credentialIdentifier: request.credential_identifier,
      verificationStatus,
      source: 'e-IDStack proofStatus',
    },
  });

  const claims = credential?.credential_claims || {};
  return {
    status: isValid ? 'VALID' : 'INVALID',
    verificationStatus,
    verified,
    issuerTrusted,
    failureReason,
    integrityStatus: claimsMatch ? 'VALID' : 'INVALID',
    expirationStatus: isExpired ? 'EXPIRED' : 'VALID',
    revocationStatus: isRevoked ? 'REVOKED' : 'UNSUPPORTED',
    verificationId: finalized.verificationId,
    credentialIdentifier: request.credential_identifier,
    credential:
      isValid && credential
        ? {
            credentialIdentifier: credential.credential_identifier,
            studentName: claims.studentName || credential.holder_name,
            institutionName: claims.institutionName || credential.institution_name,
            degree: claims.degree,
            branch: claims.branch,
            issuedAt: credential.issued_at,
            expiresAt: credential.expires_at,
            issuerDid: credential.issuer_did,
            schemaReference: credential.schema_reference,
          }
        : null,
  };
}

module.exports = {
  verifyByQr,
  verifyBySharingToken,
  verifyByPresentation,
  createIdsWalletProofRequest,
  pollIdsWalletProofRequest,
};
