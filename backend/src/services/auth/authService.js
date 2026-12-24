const { env } = require('../../config/env');
const { generateSecureToken, generateUniqueDid, sha256Hex, verifyPassword } = require('../../utils/crypto');
const {
  UnauthorizedError,
  ForbiddenError,
  BadRequestError,
  NotFoundError,
} = require('../../utils/errors');
const sessionRepo = require('../../repositories/sessionRepository');
const authProofRepo = require('../../repositories/authProofRepository');
const userRepo = require('../../repositories/userRepository');
const auditRepo = require('../../repositories/auditRepository');
const idsService = require('../blockchain/idsService');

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

async function createAuthenticatedSession(user, metadata = {}) {
  const rawSessionToken = generateSecureToken(32);
  const rawCsrfToken = generateSecureToken(24);
  const sessionExpiresAt = new Date(Date.now() + env.sessionExpiryMinutes * 60 * 1000);

  await sessionRepo.createSession({
    sessionTokenHash: sha256Hex(rawSessionToken),
    userId: user.id,
    csrfTokenHash: sha256Hex(rawCsrfToken),
    expiresAt: sessionExpiresAt,
  });

  await userRepo.touchLastLogin(user.id);
  await auditRepo.logEvent({
    userId: user.id,
    action: 'AUTH_LOGIN_SUCCESS',
    resourceType: 'SESSION',
    resourceId: user.id,
    result: 'SUCCESS',
    metadata: { role: user.role_name, ...metadata },
  });

  return {
    sessionToken: rawSessionToken,
    csrfToken: rawCsrfToken,
    expiresAt: sessionExpiresAt.toISOString(),
    user: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      did: user.did || user.user_did || null,
      role: user.role_name,
      institutionId: user.institution_id,
      institutionName: user.institution_name,
      accountStatus: user.account_status,
      walletStatus: user.wallet_status || 'VERIFIED',
    },
  };
}

async function ensureUserDid(user) {
  if (user.did) return user.did;
  const generated = generateUniqueDid();
  await userRepo.updateUser(user.id, { did: generated, hasDid: true });
  user.did = generated;
  return generated;
}

async function issueUserWalletOffer(user, { forceNew = false } = {}) {
  if (!forceNew && user.wallet_credential_exchange_id && user.wallet_offer_short_url && user.wallet_status !== 'VERIFIED') {
    const normalizedOffer = String(user.wallet_offer_status || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!['abandoned', 'rejected', 'failed', 'error'].includes(normalizedOffer)) {
      return {
        credentialExchangeId: user.wallet_credential_exchange_id,
        shortUrl: user.wallet_offer_short_url,
        status: user.wallet_offer_status || 'OFFER_CREATED',
        reused: true,
      };
    }
  }

  const did = await ensureUserDid(user);
  const offer = await idsService.issueAuthIdentityOffer({
    userId: user.id,
    email: user.email,
    fullName: user.full_name,
    role: user.role_name,
    did,
    institutionName: user.institution_name || '',
  });

  await authProofRepo.updateUserWalletOffer(user.id, {
    credentialExchangeId: offer.credentialExchangeId,
    shortUrl: offer.shortUrl,
    status: 'OFFER_CREATED',
  });

  await auditRepo.logEvent({
    userId: user.id,
    action: 'WALLET_OFFER_CREATED',
    resourceType: 'USER',
    resourceId: user.id,
    result: 'SUCCESS',
    metadata: { email: user.email, role: user.role_name, credentialExchangeId: offer.credentialExchangeId },
  });

  return {
    credentialExchangeId: offer.credentialExchangeId,
    shortUrl: offer.shortUrl,
    status: 'OFFER_CREATED',
    reused: false,
  };
}

async function pollUserWalletOfferStatus(userId) {
  const user = await userRepo.findUserById(userId);
  if (!user) throw new NotFoundError('User not found.');
  if (!user.wallet_credential_exchange_id) {
    return {
      user,
      walletStatus: user.wallet_status || 'PENDING',
      offerStatus: user.wallet_offer_status || 'NOT_ISSUED',
    };
  }

  const statusResult = await idsService.getCredentialOfferStatus(user.wallet_credential_exchange_id);
  const externalStatus = String(
    statusResult.status || statusResult.state || statusResult.credentialExchange?.state || 'pending'
  );
  const normalized = externalStatus.toLowerCase().replace(/[^a-z]/g, '');
  const delivered = ['done', 'completed', 'credentialissued', 'issued', 'accepted'].includes(normalized);
  const failed = ['abandoned', 'rejected', 'failed', 'error'].includes(normalized);

  if (delivered) {
    await authProofRepo.markUserWalletVerified(user.id, {
      identityReference: user.wallet_credential_exchange_id,
      offerStatus: externalStatus,
    });
  } else {
    await authProofRepo.updateUserWalletOffer(user.id, {
      credentialExchangeId: user.wallet_credential_exchange_id,
      shortUrl: user.wallet_offer_short_url,
      status: externalStatus,
    });
  }

  const updated = await userRepo.findUserById(user.id);
  return {
    user: updated,
    walletStatus: updated.wallet_status || (delivered ? 'VERIFIED' : 'PENDING'),
    offerStatus: externalStatus,
    delivered,
    failed,
  };
}

async function startWalletAuth({ email, intendedRole, forceNewOffer = false }) {
  const user = await userRepo.findUserForLoginByEmail(email);
  if (!user) {
    await auditRepo.logEvent({
      action: 'AUTH_WALLET_USER_NOT_FOUND',
      resourceType: 'SESSION',
      resourceId: email,
      result: 'FAILURE',
      metadata: { intendedRole },
    });
    throw new UnauthorizedError(
      'No registered account found for this email address. Ask an administrator to enroll you first.',
      'USER_NOT_FOUND'
    );
  }

  if (user.role_name !== intendedRole) {
    await auditRepo.logEvent({
      userId: user.id,
      action: 'AUTH_ROLE_MISMATCH',
      resourceType: 'SESSION',
      resourceId: user.id,
      result: 'DENIED',
      metadata: { intendedRole, actualRole: user.role_name },
    });
    throw new ForbiddenError('Access Denied – Unauthorized Role', 'ROLE_MISMATCH');
  }

  if (user.account_status !== 'ACTIVE') {
    await auditRepo.logEvent({
      userId: user.id,
      action: 'AUTH_ACCOUNT_INACTIVE',
      resourceType: 'USER',
      resourceId: user.id,
      result: 'DENIED',
      metadata: { accountStatus: user.account_status },
    });
    throw new ForbiddenError('This account is currently deactivated or suspended.', 'ACCOUNT_INACTIVE');
  }

  const expiresAt = new Date(Date.now() + env.challengeExpiryMinutes * 60 * 1000);

  // If the user's wallet is not yet verified, send an e-IDStack identity credential onboarding offer
  if (user.wallet_status !== 'VERIFIED') {
    const offer = await issueUserWalletOffer(user, { forceNew: forceNewOffer });
    const sessionRow = await authProofRepo.createSession({
      userId: user.id,
      email: user.email,
      intendedRole,
      sessionType: 'ISSUE_ONBOARDING',
      externalRecordId: offer.credentialExchangeId,
      shortUrl: offer.shortUrl,
      expiresAt,
    });

    return {
      sessionId: sessionRow.id,
      sessionType: 'ISSUE_ONBOARDING',
      shortUrl: sessionRow.short_url,
      expiresAt: sessionRow.expires_at,
      status: sessionRow.status,
      walletStatus: 'PENDING',
      role: user.role_name,
      email: user.email,
      fullName: user.full_name,
      message: 'First-time wallet onboarding: scan the QR code with the e-IDStack app to receive your ProCertify identity credential and sign in.',
    };
  }

  // Verified wallet: generate a fresh single-use e-IDStack proof request on every login
  const tempRef = generateSecureToken(8);
  const proofReq = await idsService.createAuthWalletProofRequest({
    email: user.email,
    role: user.role_name,
    sessionId: tempRef,
  });

  const proofExpiresAt = proofReq.expiresAt
    ? new Date(Math.min(new Date(proofReq.expiresAt).getTime(), expiresAt.getTime()))
    : expiresAt;

  const sessionRow = await authProofRepo.createSession({
    userId: user.id,
    email: user.email,
    intendedRole,
    sessionType: 'PROOF_LOGIN',
    externalRecordId: proofReq.proofRecordId,
    shortUrl: proofReq.shortUrl,
    expiresAt: proofExpiresAt,
  });

  await auditRepo.logEvent({
    userId: user.id,
    action: 'AUTH_WALLET_PROOF_CREATED',
    resourceType: 'AUTH_PROOF_SESSION',
    resourceId: sessionRow.id,
    result: 'SUCCESS',
    metadata: { intendedRole, email: user.email },
  });

  return {
    sessionId: sessionRow.id,
    sessionType: 'PROOF_LOGIN',
    shortUrl: sessionRow.short_url,
    expiresAt: sessionRow.expires_at,
    status: sessionRow.status,
    walletStatus: 'VERIFIED',
    role: user.role_name,
    email: user.email,
    fullName: user.full_name,
    message: 'Scan the QR code with your e-IDStack mobile wallet to approve credential sharing and sign in.',
  };
}

async function pollWalletAuthStatus(sessionId) {
  const sessionRow = await authProofRepo.findById(sessionId);
  if (!sessionRow) {
    throw new NotFoundError('Authentication QR session not found.');
  }

  if (sessionRow.status === 'CANCELLED') {
    return { status: 'CANCELLED', authenticated: false };
  }
  if (sessionRow.consumed_at) {
    return { status: 'COMPLETED', authenticated: false, reason: 'This QR code has already been used. Please regenerate a new QR code.' };
  }
  if (new Date(sessionRow.expires_at).getTime() <= Date.now()) {
    await authProofRepo.updateStatus(sessionRow.id, { status: 'EXPIRED' });
    return { status: 'EXPIRED', authenticated: false };
  }

  if (sessionRow.session_type === 'ISSUE_ONBOARDING') {
    const statusResult = await idsService.getCredentialOfferStatus(sessionRow.external_record_id);
    const externalStatus = String(
      statusResult.status || statusResult.state || statusResult.credentialExchange?.state || 'pending'
    );
    const normalized = externalStatus.toLowerCase().replace(/[^a-z]/g, '');
    const delivered = ['done', 'completed', 'credentialissued', 'issued', 'accepted'].includes(normalized);
    const failed = ['abandoned', 'rejected', 'failed', 'error'].includes(normalized);

    if (failed) {
      await authProofRepo.updateStatus(sessionRow.id, {
        status: 'FAILED',
        failureReason: `Wallet declined or failed onboarding (${externalStatus}).`,
      });
      await authProofRepo.updateUserWalletOffer(sessionRow.user_id, {
        credentialExchangeId: sessionRow.external_record_id,
        shortUrl: sessionRow.short_url,
        status: externalStatus,
      });
      return { status: 'FAILED', authenticated: false, failureReason: 'Wallet onboarding was declined or failed.' };
    }

    if (!delivered) {
      await authProofRepo.updateStatus(sessionRow.id, { status: 'PENDING' });
      return { status: 'PENDING', externalStatus, authenticated: false, sessionType: 'ISSUE_ONBOARDING' };
    }

    const consumed = await authProofRepo.consumeSession(sessionRow.id);
    if (!consumed) {
      return { status: 'COMPLETED', authenticated: false, reason: 'Authentication QR already used.' };
    }

    const user = await userRepo.findUserById(sessionRow.user_id);
    if (!user || user.account_status !== 'ACTIVE') {
      throw new ForbiddenError('This account is currently deactivated or suspended.', 'ACCOUNT_INACTIVE');
    }
    if (user.role_name !== sessionRow.intended_role) {
      throw new ForbiddenError('Access Denied – Unauthorized Role', 'ROLE_MISMATCH');
    }

    await authProofRepo.markUserWalletVerified(user.id, {
      identityReference: sessionRow.external_record_id,
      offerStatus: externalStatus,
    });
    user.wallet_status = 'VERIFIED';

    const authResult = await createAuthenticatedSession(user, {
      method: 'EIDSTACK_WALLET_ONBOARDING',
      authProofSessionId: sessionRow.id,
    });
    return {
      status: 'AUTHENTICATED',
      authenticated: true,
      sessionType: 'ISSUE_ONBOARDING',
      ...authResult,
    };
  }

  // PROOF_LOGIN flow
  const statusResult = await idsService.getVerificationProofStatus(sessionRow.external_record_id);
  const externalStatus = String(
    statusResult.status || statusResult.state || statusResult.proofRecord?.state || 'pending'
  ).toLowerCase();
  const isComplete = ['done', 'completed', 'verified'].includes(externalStatus);
  const isRejected = ['abandoned', 'rejected', 'failed', 'error'].includes(externalStatus);

  if (isRejected) {
    await authProofRepo.updateStatus(sessionRow.id, {
      status: 'FAILED',
      failureReason: `Wallet proof request was ${externalStatus}.`,
    });
    return { status: 'FAILED', authenticated: false, failureReason: 'Credential proof request was declined or failed in the wallet.' };
  }

  if (!isComplete) {
    await authProofRepo.updateStatus(sessionRow.id, { status: 'PENDING' });
    return { status: 'PENDING', externalStatus: externalStatus.toUpperCase(), authenticated: false, sessionType: 'PROOF_LOGIN' };
  }

  const verified = statusResult.verified === true || statusResult.cryptographicallyValid === true;
  const issuerTrusted = statusResult.issuerTrusted === true || statusResult.trust?.issuerTrusted === true;
  const revealedAttributes =
    statusResult.revealedAttributes ||
    statusResult.proof?.revealedAttributes ||
    statusResult.presentation?.revealedAttributes ||
    {};

  const revealedEmail = (getRevealedAttribute(revealedAttributes, 'email') || '').trim().toLowerCase();
  const revealedRole = (getRevealedAttribute(revealedAttributes, 'role') || '').trim().toUpperCase();
  const revealedUserId = (getRevealedAttribute(revealedAttributes, 'userId') || '').trim();

  await authProofRepo.updateStatus(sessionRow.id, {
    status: verified && issuerTrusted ? 'VERIFIED' : 'FAILED',
    verified,
    issuerTrusted,
    revealedAttributes,
  });

  if (!verified || !issuerTrusted) {
    await authProofRepo.consumeSession(sessionRow.id);
    return {
      status: 'FAILED',
      authenticated: false,
      failureReason: !verified
        ? 'The presented credential proof could not be cryptographically verified.'
        : 'The presented credential was not issued by a trusted e-IDStack issuer.',
    };
  }

  const user = await userRepo.findUserById(sessionRow.user_id);
  if (!user || user.archived_at) {
    await authProofRepo.consumeSession(sessionRow.id);
    throw new UnauthorizedError('No registered account found for this credential.', 'USER_NOT_FOUND');
  }
  if (user.account_status !== 'ACTIVE') {
    await authProofRepo.consumeSession(sessionRow.id);
    throw new ForbiddenError('This account is currently deactivated or suspended.', 'ACCOUNT_INACTIVE');
  }

  // Strictly validate revealed identity against PostgreSQL user & selected role
  const emailMatches = revealedEmail && revealedEmail === String(user.email || '').trim().toLowerCase();
  const idMatches = !revealedUserId || revealedUserId === user.id;
  if (!emailMatches || !idMatches) {
    await authProofRepo.consumeSession(sessionRow.id);
    await auditRepo.logEvent({
      userId: user.id,
      action: 'AUTH_IDENTITY_MISMATCH',
      resourceType: 'AUTH_PROOF_SESSION',
      resourceId: sessionRow.id,
      result: 'DENIED',
      metadata: { expectedEmail: user.email, revealedEmail },
    });
    return {
      status: 'FAILED',
      authenticated: false,
      failureReason: 'The wallet credential does not match the registered user account.',
    };
  }

  if (user.role_name !== sessionRow.intended_role || (revealedRole && revealedRole !== user.role_name)) {
    await authProofRepo.consumeSession(sessionRow.id);
    await auditRepo.logEvent({
      userId: user.id,
      action: 'AUTH_ROLE_MISMATCH',
      resourceType: 'AUTH_PROOF_SESSION',
      resourceId: sessionRow.id,
      result: 'DENIED',
      metadata: { intendedRole: sessionRow.intended_role, registeredRole: user.role_name, revealedRole },
    });
    return {
      status: 'ACCESS_DENIED',
      authenticated: false,
      failureReason: 'Access Denied – Unauthorized Role',
    };
  }

  const consumed = await authProofRepo.consumeSession(sessionRow.id);
  if (!consumed) {
    return { status: 'COMPLETED', authenticated: false, reason: 'This QR code has already been used.' };
  }

  const authResult = await createAuthenticatedSession(user, {
    method: 'EIDSTACK_WALLET_PROOF',
    authProofSessionId: sessionRow.id,
  });

  return {
    status: 'AUTHENTICATED',
    authenticated: true,
    sessionType: 'PROOF_LOGIN',
    ...authResult,
  };
}

async function cancelWalletAuth(sessionId) {
  await authProofRepo.cancelSession(sessionId);
  return { status: 'CANCELLED' };
}

async function createLoginChallenge(intendedRole) {
  const challenge = generateSecureToken(32);
  const challengeHash = sha256Hex(challenge);
  const requestReference = `auth-req-${generateSecureToken(12)}`;
  const expiresAt = new Date(Date.now() + env.challengeExpiryMinutes * 60 * 1000);

  await sessionRepo.createAuthChallenge({
    challengeHash,
    requestReference,
    intendedRole,
    expiresAt,
  });

  const proofRequest = await idsService.createAuthProofRequest({
    challenge,
    requestReference,
    intendedRole,
    expiresAt: expiresAt.toISOString(),
  });

  return {
    challenge,
    requestReference,
    intendedRole,
    expiresAt: expiresAt.toISOString(),
    proofRequest,
  };
}

async function verifyLoginProof({ challenge, requestReference, intendedRole, presentation }) {
  const challengeHash = sha256Hex(challenge);
  const consumed = await sessionRepo.consumeAuthChallenge(challengeHash, intendedRole);

  if (!consumed) {
    await auditRepo.logEvent({
      action: 'AUTH_CHALLENGE_FAILED',
      resourceType: 'AUTH_CHALLENGE',
      resourceId: requestReference,
      result: 'FAILURE',
      metadata: { intendedRole, reason: 'Invalid, expired, or already used challenge' },
    });
    throw new UnauthorizedError('Authentication challenge is invalid, expired, or has already been used.', 'CHALLENGE_INVALID');
  }

  if (consumed.request_reference !== requestReference) {
    throw new UnauthorizedError('Authentication request reference mismatch.', 'REQUEST_REFERENCE_MISMATCH');
  }

  const verification = await idsService.verifyAuthPresentation({
    presentation,
    expectedChallenge: challenge,
    expectedRequestReference: requestReference,
    expectedRole: intendedRole,
  });

  if (!verification.valid) {
    await auditRepo.logEvent({
      action: 'AUTH_PROOF_REJECTED',
      resourceType: 'AUTH_PRESENTATION',
      resourceId: requestReference,
      result: 'FAILURE',
      metadata: { intendedRole, reason: verification.reason },
    });
    throw new UnauthorizedError(verification.reason || 'Cryptographic credential proof verification failed.', 'PROOF_INVALID');
  }

  const user = await userRepo.findUserByDidAndRole(verification.did, intendedRole);
  if (!user) {
    await auditRepo.logEvent({
      action: 'AUTH_USER_NOT_AUTHORIZED',
      resourceType: 'USER',
      resourceId: verification.did,
      result: 'DENIED',
      metadata: { intendedRole },
    });
    throw new ForbiddenError(
      'No authorized account with the selected role matches the presented DID.',
      'DID_NOT_AUTHORIZED'
    );
  }

  if (user.account_status !== 'ACTIVE') {
    await auditRepo.logEvent({
      userId: user.id,
      action: 'AUTH_ACCOUNT_INACTIVE',
      resourceType: 'USER',
      resourceId: user.id,
      result: 'DENIED',
      metadata: { accountStatus: user.account_status },
    });
    throw new ForbiddenError('This account is currently deactivated or suspended.', 'ACCOUNT_INACTIVE');
  }

  // Rotate / issue a fresh session token and CSRF token
  const rawSessionToken = generateSecureToken(32);
  const rawCsrfToken = generateSecureToken(24);
  const sessionExpiresAt = new Date(Date.now() + env.sessionExpiryMinutes * 60 * 1000);

  await sessionRepo.createSession({
    sessionTokenHash: sha256Hex(rawSessionToken),
    userId: user.id,
    csrfTokenHash: sha256Hex(rawCsrfToken),
    expiresAt: sessionExpiresAt,
  });

  await userRepo.touchLastLogin(user.id);
  await auditRepo.logEvent({
    userId: user.id,
    action: 'AUTH_LOGIN_SUCCESS',
    resourceType: 'SESSION',
    resourceId: user.id,
    result: 'SUCCESS',
    metadata: { role: user.role_name, simulated: verification.simulated },
  });

  return {
    sessionToken: rawSessionToken,
    csrfToken: rawCsrfToken,
    expiresAt: sessionExpiresAt.toISOString(),
    simulated: verification.simulated,
    user: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      did: user.did,
      role: user.role_name,
      institutionId: user.institution_id,
      institutionName: user.institution_name,
      accountStatus: user.account_status,
    },
  };
}

async function signDevWalletPresentation({ email, did, intendedRole, challenge, requestReference }) {
  if (env.nodeEnv === 'production' || env.authIntegrationMode !== 'development_mock') {
    throw new NotFoundError('Development wallet helper is disabled.');
  }

  let user = null;
  if (did) {
    user = await userRepo.findUserByDidAndRole(did, intendedRole);
  } else if (email) {
    const byEmail = await userRepo.findUserByEmail(email);
    if (byEmail && byEmail.role_name === intendedRole) {
      user = byEmail;
    }
  }

  if (!user || !user.did) {
    throw new BadRequestError(
      `No active ${intendedRole} account with an enrolled DID found for the provided identifier.`,
      [],
      'DEV_USER_NOT_FOUND'
    );
  }

  return idsService.signDevAuthPresentation({
    did: user.did,
    role: user.role_name,
    email: user.email,
    challenge,
    requestReference,
    audience: env.frontendUrl,
  });
}

async function logout(rawSessionToken, userId) {
  if (rawSessionToken) {
    await sessionRepo.revokeSessionByTokenHash(sha256Hex(rawSessionToken));
  }
  if (userId) {
    await auditRepo.logEvent({
      userId,
      action: 'AUTH_LOGOUT',
      resourceType: 'SESSION',
      resourceId: userId,
      result: 'SUCCESS',
    });
  }
}

async function loginWithPassword({ email, password, intendedRole }) {
  const user = await userRepo.findUserForLoginByEmail(email);
  if (!user) {
    await auditRepo.logEvent({
      action: 'AUTH_LOGIN_FAILED',
      resourceType: 'SESSION',
      resourceId: email,
      result: 'FAILURE',
      metadata: { reason: 'User not found', intendedRole: intendedRole || null },
    });
    throw new UnauthorizedError('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  if (intendedRole && user.role_name !== intendedRole) {
    await auditRepo.logEvent({
      userId: user.id,
      action: 'AUTH_ROLE_MISMATCH',
      resourceType: 'SESSION',
      resourceId: user.id,
      result: 'DENIED',
      metadata: { intendedRole, actualRole: user.role_name },
    });
    throw new ForbiddenError(
      `This account is registered as ${user.role_name}, not ${intendedRole}. Please select the correct portal role.`,
      'ROLE_MISMATCH'
    );
  }

  if (user.account_status !== 'ACTIVE') {
    await auditRepo.logEvent({
      userId: user.id,
      action: 'AUTH_ACCOUNT_INACTIVE',
      resourceType: 'USER',
      resourceId: user.id,
      result: 'DENIED',
      metadata: { accountStatus: user.account_status },
    });
    throw new ForbiddenError('This account is currently deactivated or suspended.', 'ACCOUNT_INACTIVE');
  }

  if (!user.password_hash) {
    throw new UnauthorizedError(
      'No password is set for this account. Please ask an administrator to set a password.',
      'PASSWORD_NOT_SET'
    );
  }

  if (!verifyPassword(password, user.password_hash)) {
    await auditRepo.logEvent({
      userId: user.id,
      action: 'AUTH_LOGIN_FAILED',
      resourceType: 'SESSION',
      resourceId: user.id,
      result: 'FAILURE',
      metadata: { reason: 'Invalid password' },
    });
    throw new UnauthorizedError('Invalid email or password.', 'INVALID_CREDENTIALS');
  }

  const rawSessionToken = generateSecureToken(32);
  const rawCsrfToken = generateSecureToken(24);
  const sessionExpiresAt = new Date(Date.now() + env.sessionExpiryMinutes * 60 * 1000);

  await sessionRepo.createSession({
    sessionTokenHash: sha256Hex(rawSessionToken),
    userId: user.id,
    csrfTokenHash: sha256Hex(rawCsrfToken),
    expiresAt: sessionExpiresAt,
  });

  await userRepo.touchLastLogin(user.id);
  await auditRepo.logEvent({
    userId: user.id,
    action: 'AUTH_LOGIN_SUCCESS',
    resourceType: 'SESSION',
    resourceId: user.id,
    result: 'SUCCESS',
    metadata: { role: user.role_name, method: 'PASSWORD' },
  });

  return {
    sessionToken: rawSessionToken,
    csrfToken: rawCsrfToken,
    expiresAt: sessionExpiresAt.toISOString(),
    user: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      did: user.did,
      role: user.role_name,
      institutionId: user.institution_id,
      institutionName: user.institution_name,
      accountStatus: user.account_status,
    },
  };
}

module.exports = {
  loginWithPassword,
  startWalletAuth,
  pollWalletAuthStatus,
  cancelWalletAuth,
  issueUserWalletOffer,
  pollUserWalletOfferStatus,
  createLoginChallenge,
  verifyLoginProof,
  signDevWalletPresentation,
  logout,
};
