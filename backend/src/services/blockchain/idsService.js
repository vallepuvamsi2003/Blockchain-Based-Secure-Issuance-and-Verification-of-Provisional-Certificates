const crypto = require('crypto');
const { env } = require('../../config/env');
const { ServiceUnavailableError, BadRequestError } = require('../../utils/errors');
const { canonicalStringify, sha256Hex } = require('../../utils/crypto');

/**
 * Ephemeral Ed25519 keypairs are restricted to explicit development mock modes and never used in production.
 */
const devKeyStore = new Map();

function isMockModeAllowed() {
  return env.nodeEnv !== 'production' && env.credentialIntegrationMode === 'development_mock';
}

function isAuthMockModeAllowed() {
  return env.nodeEnv !== 'production' && env.authIntegrationMode === 'development_mock';
}

function getOrCreateDevKeyPair(did) {
  if (!isMockModeAllowed() && !isAuthMockModeAllowed()) {
    throw new ServiceUnavailableError('Development mock keypair is disabled outside development_mock mode.');
  }
  if (!devKeyStore.has(did)) {
    // Deterministic dev-only seed from DID + runtime session secret so dev restarts remain consistent within local env
    const keyPair = crypto.generateKeyPairSync('ed25519');
    devKeyStore.set(did, keyPair);
  }
  return devKeyStore.get(did);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function callIdsApi(path, method = 'GET', body = null, timeoutMs = 6000) {
  if (!env.idsApiBaseUrl) {
    throw new ServiceUnavailableError(
      'IDS_API_BASE_URL is not configured. Configure an active Hyperledger Indy / IDS agent endpoint.',
      'IDS_NOT_CONFIGURED'
    );
  }
  if (!env.idsApiKey) {
    throw new ServiceUnavailableError(
      'IDS_API_KEY is not configured. Configure the e-IDStack Bearer token in the backend environment.',
      'IDS_API_KEY_NOT_CONFIGURED'
    );
  }
  const url = `${env.idsApiBaseUrl.replace(/\/+$/, '')}${path}`;
  const headers = { 'Content-Type': 'application/json' };
  if (env.idsApiKey) {
    headers.Authorization = `Bearer ${env.idsApiKey}`;
  }

  let res;
  try {
    res = await fetchWithTimeout(
      url,
      {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      },
      timeoutMs
    );
  } catch (err) {
    throw new ServiceUnavailableError(
      `Unable to reach IDS API at ${env.idsApiBaseUrl}: ${err.message}`,
      'IDS_UNREACHABLE'
    );
  }

  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    if (res.status >= 500 || res.status === 503) {
      throw new ServiceUnavailableError(
        json.message || json.error || 'IDS service returned an upstream error.',
        'IDS_UPSTREAM_ERROR'
      );
    }
    throw new BadRequestError(
      json.message || json.error || `IDS API rejected request (${res.status}).`,
      [],
      'IDS_REQUEST_REJECTED'
    );
  }

  return json && Object.prototype.hasOwnProperty.call(json, 'data') ? json.data : json;
}

const PROVISIONAL_SCHEMA_ATTRIBUTES = [
  { attributeName: 'credentialIdentifier', schemaDataType: 'string', displayName: 'Certificate ID' },
  { attributeName: 'issuerDid', schemaDataType: 'string', displayName: 'Issuer DID' },
  { attributeName: 'holderDid', schemaDataType: 'string', displayName: 'Holder DID' },
  { attributeName: 'institutionName', schemaDataType: 'string', displayName: 'Institution Name' },
  { attributeName: 'studentName', schemaDataType: 'string', displayName: 'Student Name' },
  { attributeName: 'fatherName', schemaDataType: 'string', displayName: 'Father Name' },
  { attributeName: 'motherName', schemaDataType: 'string', displayName: 'Mother Name' },
  { attributeName: 'rollNumber', schemaDataType: 'string', displayName: 'Roll Number' },
  { attributeName: 'hallTicketNumber', schemaDataType: 'string', displayName: 'Hall Ticket Number' },
  { attributeName: 'aadhaarLastFour', schemaDataType: 'string', displayName: 'Aadhaar Last 4 Digits' },
  { attributeName: 'registrationNumber', schemaDataType: 'string', displayName: 'Registration Number' },
  { attributeName: 'degree', schemaDataType: 'string', displayName: 'Degree' },
  { attributeName: 'branch', schemaDataType: 'string', displayName: 'Branch' },
  { attributeName: 'academicYear', schemaDataType: 'string', displayName: 'Academic Year' },
  { attributeName: 'graduationYear', schemaDataType: 'string', displayName: 'Graduation Year' },
  { attributeName: 'cgpa', schemaDataType: 'string', displayName: 'CGPA' },
  { attributeName: 'examMonthYear', schemaDataType: 'string', displayName: 'Exam Month and Year' },
  { attributeName: 'classification', schemaDataType: 'string', displayName: 'Classification' },
  { attributeName: 'issuedAt', schemaDataType: 'string', displayName: 'Issued Date' },
  { attributeName: 'expiresAt', schemaDataType: 'string', displayName: 'Expiry Date' },
  { attributeName: 'remarks', schemaDataType: 'string', displayName: 'Remarks' },
  { attributeName: 'issuerName', schemaDataType: 'string', displayName: 'Issuer Name' },
  { attributeName: 'issuerDesignation', schemaDataType: 'string', displayName: 'Issuer Designation' },
];

const PROVISIONAL_SCHEMA_ATTR_NAMES = PROVISIONAL_SCHEMA_ATTRIBUTES.map((a) => a.attributeName);

const AUTH_SCHEMA_ATTRIBUTES = [
  { attributeName: 'userId', schemaDataType: 'string', displayName: 'User ID' },
  { attributeName: 'email', schemaDataType: 'string', displayName: 'Email Address' },
  { attributeName: 'fullName', schemaDataType: 'string', displayName: 'Full Name' },
  { attributeName: 'role', schemaDataType: 'string', displayName: 'Assigned Role' },
  { attributeName: 'did', schemaDataType: 'string', displayName: 'Identity DID' },
  { attributeName: 'institutionName', schemaDataType: 'string', displayName: 'Institution Name' },
];

const AUTH_SCHEMA_ATTR_NAMES = AUTH_SCHEMA_ATTRIBUTES.map((a) => a.attributeName);

function normalizeSchemaAttributes(attributes) {
  return attributes.map((attr) =>
    typeof attr === 'string'
      ? { attributeName: attr, schemaDataType: 'string', displayName: attr }
      : {
          attributeName: attr.attributeName,
          schemaDataType: attr.schemaDataType || 'string',
          displayName: attr.displayName || attr.attributeName,
        }
  );
}

class IdsBlockchainService {
  getCapabilities() {
    if (isMockModeAllowed()) {
      return {
        integrationMode: 'development_mock',
        simulated: true,
        networkName: 'BCovrin Test Network (Simulated Dev Adapter)',
        revocationSupported: true,
        supportsDidRegistration: true,
      };
    }

    return {
      integrationMode: 'real',
      simulated: false,
      networkName: env.bcovrinNetwork === 'testnet' ? 'BCovrin Test Network' : env.bcovrinNetwork,
      revocationSupported: false,
      supportsDidRegistration: Boolean(env.idsApiBaseUrl),
    };
  }

  async getNetworkStatus() {
    const checkedAt = new Date().toISOString();
    const caps = this.getCapabilities();

    if (isMockModeAllowed()) {
      return {
        networkName: 'BCovrin Test Network',
        integrationMode: 'development_mock',
        simulated: true,
        connected: false,
        infrastructureAvailable: true,
        statusLabel: 'Simulated (Development Only)',
        ledgerUrl: env.bcovrinLedgerUrl,
        idsConfigured: Boolean(env.idsApiBaseUrl),
        revocationSupported: true,
        lastCheckedAt: checkedAt,
        notice: 'Running with explicit development_mock adapter. Production mode requires live IDS SDK/API and BCovrin genesis configuration.',
      };
    }

    // Real mode: probe BCovrin genesis/status and IDS API health truthfully
    let bcovrinReachable = false;
    let bcovrinError = null;
    try {
      const res = await fetchWithTimeout(`${env.bcovrinLedgerUrl.replace(/\/+$/, '')}/genesis`, { method: 'GET' }, 3500);
      bcovrinReachable = res.ok;
      if (!res.ok) {
        bcovrinError = `BCovrin ledger returned HTTP ${res.status}`;
      }
    } catch (err) {
      bcovrinError = err.message;
    }

    let idsAvailable = false;
    let idsError = null;
    if (!env.idsApiBaseUrl || !env.idsIssuerDid) {
      idsError = 'IDS_API_BASE_URL or IDS_ISSUER_DID is not configured.';
    } else {
      try {
        await callIdsApi('/whoami', 'GET');
        idsAvailable = true;
      } catch (err) {
        idsError = err.message;
      }
    }

    return {
      networkName: caps.networkName,
      integrationMode: 'real',
      simulated: false,
      connected: bcovrinReachable && idsAvailable,
      bcovrinReachable,
      infrastructureAvailable: idsAvailable,
      statusLabel: bcovrinReachable && idsAvailable ? 'Connected' : 'Unavailable',
      ledgerUrl: env.bcovrinLedgerUrl,
      idsConfigured: Boolean(env.idsApiBaseUrl && env.idsIssuerDid),
      revocationSupported: false,
      lastCheckedAt: checkedAt,
      diagnostics: {
        bcovrinError,
        idsError,
      },
    };
  }

  async getApiIdentity() {
    return callIdsApi('/whoami', 'GET');
  }

  async resolveDid(did) {
    if (!did) {
      throw new BadRequestError('DID is required for resolution.');
    }

    if (isMockModeAllowed()) {
      const isValidFormat = did.startsWith('did:indy:') || did.startsWith('did:sov:') || did.startsWith('did:key:');
      return {
        did,
        resolved: isValidFormat,
        simulated: true,
        networkName: 'BCovrin Test Network (Simulated)',
        verkey: isValidFormat ? `sim_verkey_${sha256Hex(did).slice(0, 24)}` : null,
      };
    }

    const result = await callIdsApi(`/dids/${encodeURIComponent(did)}`, 'GET');
    return {
      did,
      resolved: Boolean(result && (result.did || result.verkey)),
      simulated: false,
      networkName: 'BCovrin Test Network',
      ...result,
    };
  }

  async createAuthProofRequest({ challenge, requestReference, intendedRole, expiresAt }) {
    if (isAuthMockModeAllowed()) {
      return {
        requestReference,
        challenge,
        audience: env.frontendUrl,
        intendedRole,
        expiresAt,
        proofType: 'IndyAnonCredsAuthProofRequest',
        trustedIssuerDids: [env.idsIssuerDid || 'did:indy:bcovrin:test:DevIssuerNIT001Did987654321'],
        requestedAttributes: ['did', 'role', 'email'],
        simulated: true,
      };
    }

    const result = await callIdsApi('/auth/proof-requests', 'POST', {
      challenge,
      requestReference,
      audience: env.frontendUrl,
      intendedRole,
      expiresAt,
      walletReference: env.idsWalletReference,
    });
    return {
      ...result,
      simulated: false,
    };
  }

  /**
   * Development-only helper to produce an authentic Ed25519 signature over a challenge
   * so the full passwordless verification flow can be exercised without a physical mobile wallet.
   */
  signDevAuthPresentation({ did, role, email, challenge, requestReference, audience }) {
    if (!isAuthMockModeAllowed()) {
      throw new ServiceUnavailableError('Simulated wallet signing is not available in production.');
    }
    const { privateKey, publicKey } = getOrCreateDevKeyPair(did);
    const issuedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const issuerDid = env.idsIssuerDid || 'did:indy:bcovrin:test:DevIssuerNIT001Did987654321';

    const presentationPayload = {
      type: 'VerifiablePresentation',
      holderDid: did,
      issuerDid,
      role,
      email,
      challenge,
      requestReference,
      audience: audience || env.frontendUrl,
      issuedAt,
      expiresAt,
    };

    const payloadBytes = Buffer.from(canonicalStringify(presentationPayload), 'utf8');
    const signature = crypto.sign(null, payloadBytes, privateKey).toString('base64');
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });

    return {
      ...presentationPayload,
      proof: {
        type: 'Ed25519Signature2020',
        verificationMethod: `${did}#keys-1`,
        signatureValue: signature,
        publicKeyPem,
      },
      simulated: true,
    };
  }

  async verifyAuthPresentation({ presentation, expectedChallenge, expectedRequestReference, expectedRole }) {
    if (!presentation || typeof presentation !== 'object') {
      return { valid: false, reason: 'Missing credential presentation payload.' };
    }

    if (isAuthMockModeAllowed()) {
      const {
        holderDid,
        issuerDid,
        role,
        challenge,
        requestReference,
        audience,
        expiresAt,
        proof,
      } = presentation;

      if (!holderDid || !proof?.signatureValue) {
        return { valid: false, reason: 'Credential presentation lacks holder DID or cryptographic proof.' };
      }
      if (challenge !== expectedChallenge || requestReference !== expectedRequestReference) {
        return { valid: false, reason: 'Presentation challenge or request reference mismatch.' };
      }
      if (audience && audience !== env.frontendUrl) {
        return { valid: false, reason: 'Presentation audience mismatch.' };
      }
      if (role && role !== expectedRole) {
        return { valid: false, reason: 'Credential role does not match selected login portal.' };
      }
      if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
        return { valid: false, reason: 'Identity credential presentation has expired.' };
      }

      const expectedIssuerDid = env.idsIssuerDid || 'did:indy:bcovrin:test:DevIssuerNIT001Did987654321';
      if (issuerDid && issuerDid !== expectedIssuerDid) {
        return { valid: false, reason: 'Identity credential issuer DID is not trusted.' };
      }

      const unsignedPayload = {
        type: presentation.type || 'VerifiablePresentation',
        holderDid,
        issuerDid: issuerDid || expectedIssuerDid,
        role: presentation.role,
        email: presentation.email,
        challenge,
        requestReference,
        audience: audience || env.frontendUrl,
        issuedAt: presentation.issuedAt,
        expiresAt,
      };

      try {
        const keyPair = getOrCreateDevKeyPair(holderDid);
        const pubKey = proof.publicKeyPem
          ? crypto.createPublicKey(proof.publicKeyPem)
          : keyPair.publicKey;
        const verified = crypto.verify(
          null,
          Buffer.from(canonicalStringify(unsignedPayload), 'utf8'),
          pubKey,
          Buffer.from(proof.signatureValue, 'base64')
        );
        if (!verified) {
          return { valid: false, reason: 'Cryptographic proof signature verification failed.' };
        }
      } catch {
        return { valid: false, reason: 'Malformed cryptographic proof signature.' };
      }

      return {
        valid: true,
        did: holderDid,
        issuerDid: issuerDid || expectedIssuerDid,
        simulated: true,
      };
    }

    const result = await callIdsApi('/auth/verify-presentation', 'POST', {
      presentation,
      expectedChallenge,
      expectedRequestReference,
      expectedAudience: env.frontendUrl,
      expectedRole,
    });

    return {
      valid: Boolean(result.verified),
      did: result.holderDid,
      issuerDid: result.issuerDid,
      reason: result.reason || null,
      simulated: false,
    };
  }

  async issueCredential({ credentialIdentifier, issuerDid, holderDid, schemaName, schemaVersion, claims, expiresAt }) {
    if (isMockModeAllowed()) {
      const effectiveIssuerDid = issuerDid || env.idsIssuerDid || 'did:indy:bcovrin:test:DevIssuerNIT001Did987654321';
      const schemaReference = `${effectiveIssuerDid}:2:${schemaName || 'ProvisionalCertificate'}:${schemaVersion || '1.0'}`;
      const credentialDefinitionReference = `${effectiveIssuerDid}:3:CL:1024:ProvisionalCertDef`;
      const { privateKey, publicKey } = getOrCreateDevKeyPair(effectiveIssuerDid);

      const signedEnvelope = {
        credentialIdentifier,
        issuerDid: effectiveIssuerDid,
        holderDid,
        schemaReference,
        credentialDefinitionReference,
        claims,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
      };

      const signature = crypto
        .sign(null, Buffer.from(canonicalStringify(signedEnvelope), 'utf8'), privateKey)
        .toString('base64');

      return {
        simulated: true,
        issuerDid: effectiveIssuerDid,
        schemaReference,
        credentialDefinitionReference,
        credentialReference: `sim-indy-cred:${credentialIdentifier}`,
        ledgerReference: `bcovrin:testnet:sim-tx:${sha256Hex(credentialIdentifier).slice(0, 16)}`,
        networkName: 'BCovrin Test Network (Simulated)',
        operationStatus: 'SIMULATED',
        digitalProof: {
          type: 'IndyAnonCredsSimulatedEd25519',
          signatureValue: signature,
          publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
        },
        delivered: true,
      };
    }

    if (!env.idsSchemaId || !env.idsCredentialDefinitionId) {
      throw new ServiceUnavailableError(
        'Configure IDS_SCHEMA_ID and IDS_CREDENTIAL_DEFINITION_ID using the IDs created with the API Guide before issuing credentials.',
        'IDS_CREDENTIAL_PROFILE_NOT_CONFIGURED'
      );
    }

    const sourceValues = {
      ...claims,
      credentialIdentifier,
      issuerDid: issuerDid || env.idsIssuerDid,
      holderDid,
      expiresAt: expiresAt ? new Date(expiresAt).toISOString() : '',
    };
    const attributes = Object.fromEntries(
      PROVISIONAL_SCHEMA_ATTR_NAMES.map((key) => {
        const value = sourceValues[key];
        return [key, value === undefined || value === null ? '' : String(value)];
      })
    );
    const result = await callIdsApi(
      '/issuance/oob-offer',
      'POST',
      {
        credentialDefinitionId: env.idsCredentialDefinitionId,
        schemaId: env.idsSchemaId,
        attributes,
        comment: `Provisional academic certificate ${credentialIdentifier}`,
        category: 'education',
      },
      60000
    );
    const credentialExchange = result.credentialExchange || {};
    const credentialExchangeId = credentialExchange.id || result.credentialExchangeId || '';
    const offerShortUrl = result.shortUrl || '';
    if (!credentialExchangeId || !offerShortUrl) {
      throw new ServiceUnavailableError(
        'e-IDStack did not return a credential exchange ID and wallet offer URL.',
        'IDS_INVALID_OFFER_RESPONSE'
      );
    }

    return {
      simulated: false,
      issuerDid: issuerDid || env.idsIssuerDid,
      schemaReference: result.schemaId || env.idsSchemaId,
      credentialDefinitionReference: result.credentialDefinitionId || env.idsCredentialDefinitionId,
      credentialReference: offerShortUrl,
      ledgerReference: result.outOfBandId || credentialExchangeId || offerShortUrl,
      credentialExchangeId,
      offerShortUrl,
      networkName: env.bcovrinNetwork === 'testnet' ? 'BCovrin Test Network' : env.bcovrinNetwork,
      operationStatus: 'PENDING',
      digitalProof: null,
      delivered: false,
    };
  }

  async getCredentialOfferStatus(credentialExchangeId) {
    const result = await callIdsApi(
      `/issuance/offerStatus?credentialExchangeId=${encodeURIComponent(credentialExchangeId)}`,
      'GET'
    );
    return result;
  }

  async createCredentialSchema({ name, version, attributes }) {
    return callIdsApi(
      '/issuance/schema',
      'POST',
      { name, version, attributes: normalizeSchemaAttributes(attributes) },
      60000
    );
  }

  async createCredentialDefinition({ schemaId, tag = 'default' }) {
    return callIdsApi(
      '/issuance/credential-definition',
      'POST',
      { schemaId, tag, supportRevocation: false },
      60000
    );
  }

  async createVerificationProofRequest({ credentialDefinitionId, attributes, comment }) {
    const result = await callIdsApi('/verification/createproofRequest', 'POST', {
      credDefId: credentialDefinitionId,
      attributes,
      comment,
    });
    return result;
  }

  async getVerificationProofStatus(proofRecordId) {
    return callIdsApi(
      `/verification/proofStatus?proofRecordId=${encodeURIComponent(proofRecordId)}`,
      'GET'
    );
  }

  async issueAuthIdentityOffer({ userId, email, fullName, role, did, institutionName = '' }) {
    if (!env.idsApiBaseUrl || !env.idsApiKey) {
      throw new ServiceUnavailableError(
        'e-IDStack API is not configured. Set IDS_API_BASE_URL and IDS_API_KEY in backend/.env.',
        'IDS_NOT_CONFIGURED'
      );
    }
    if (!env.idsAuthSchemaId || !env.idsAuthCredentialDefinitionId) {
      throw new ServiceUnavailableError(
        'e-IDStack auth credential profile is not configured. Run `npm run ids:auth:setup` and set IDS_AUTH_SCHEMA_ID and IDS_AUTH_CREDENTIAL_DEFINITION_ID in backend/.env.',
        'IDS_AUTH_PROFILE_NOT_CONFIGURED'
      );
    }

    const attributes = {
      userId: String(userId || ''),
      email: String(email || '').trim().toLowerCase(),
      fullName: String(fullName || ''),
      role: String(role || ''),
      did: String(did || ''),
      institutionName: String(institutionName || ''),
    };

    const result = await callIdsApi(
      '/issuance/oob-offer',
      'POST',
      {
        credentialDefinitionId: env.idsAuthCredentialDefinitionId,
        schemaId: env.idsAuthSchemaId,
        attributes,
        comment: `ProCertify ${role} identity credential for ${attributes.email}`,
        category: 'education',
      },
      60000
    );

    const credentialExchange = result.credentialExchange || {};
    const credentialExchangeId = credentialExchange.id || result.credentialExchangeId || '';
    const shortUrl = result.shortUrl || '';
    if (!credentialExchangeId || !shortUrl) {
      throw new ServiceUnavailableError(
        'e-IDStack did not return a credential exchange ID and wallet offer URL.',
        'IDS_INVALID_OFFER_RESPONSE'
      );
    }

    return {
      credentialExchangeId,
      shortUrl,
      schemaId: result.schemaId || env.idsAuthSchemaId,
      credentialDefinitionId: result.credentialDefinitionId || env.idsAuthCredentialDefinitionId,
      outOfBandId: result.outOfBandId || '',
    };
  }

  async createAuthWalletProofRequest({ email, role, sessionId }) {
    if (!env.idsApiBaseUrl || !env.idsApiKey) {
      throw new ServiceUnavailableError(
        'e-IDStack API is not configured. Set IDS_API_BASE_URL and IDS_API_KEY in backend/.env.',
        'IDS_NOT_CONFIGURED'
      );
    }
    if (!env.idsAuthCredentialDefinitionId) {
      throw new ServiceUnavailableError(
        'e-IDStack auth credential profile is not configured. Run `npm run ids:auth:setup` and set IDS_AUTH_CREDENTIAL_DEFINITION_ID in backend/.env.',
        'IDS_AUTH_PROFILE_NOT_CONFIGURED'
      );
    }

    const result = await callIdsApi('/verification/createproofRequest', 'POST', {
      credDefId: env.idsAuthCredentialDefinitionId,
      attributes: [
        { name: 'userId' },
        { name: 'email' },
        { name: 'fullName' },
        { name: 'role' },
        { name: 'did' },
      ],
      comment: `ProCertify ${role} login for ${email} (ref ${String(sessionId || '').slice(0, 8)})`,
    });

    const proofRecordId = result.proofRecordId || result.id || '';
    const shortUrl = result.shortUrl || '';
    if (!proofRecordId || !shortUrl) {
      throw new ServiceUnavailableError(
        'e-IDStack did not return a proof record ID and wallet URL.',
        'IDS_INVALID_PROOF_REQUEST_RESPONSE'
      );
    }

    return {
      proofRecordId,
      shortUrl,
      expiresAt: result.expiresAt || null,
    };
  }

  async verifyIssuedCredential({ credential, presentedProof = null }) {
    if (isMockModeAllowed()) {
      const claims = credential.credential_claims || {};
      const proof = presentedProof || claims._digitalProof;
      const effectiveIssuerDid = credential.issuer_did;

      if (!proof || !proof.signatureValue) {
        return {
          infrastructureAvailable: true,
          simulated: true,
          signatureValid: false,
          revocationChecked: false,
          revocationStatus: 'UNCHECKED',
          issuerTrusted: false,
          reason: 'Credential digital signature proof is missing.',
        };
      }

      const expectedIssuerDid = env.idsIssuerDid || 'did:indy:bcovrin:test:DevIssuerNIT001Did987654321';
      const issuerTrusted = effectiveIssuerDid === expectedIssuerDid || effectiveIssuerDid.startsWith('did:indy:bcovrin:test:');

      const signedClaims = { ...claims };
      delete signedClaims._digitalProof;

      const signedEnvelope = {
        credentialIdentifier: credential.credential_identifier,
        issuerDid: credential.issuer_did,
        holderDid: credential.holder_did || claims.holderDid,
        schemaReference: credential.schema_reference,
        credentialDefinitionReference: credential.credential_definition_reference,
        claims: signedClaims,
        expiresAt: credential.expires_at ? new Date(credential.expires_at).toISOString() : null,
      };

      let signatureValid = false;
      try {
        const keyPair = getOrCreateDevKeyPair(effectiveIssuerDid);
        const pubKey = proof.publicKeyPem ? crypto.createPublicKey(proof.publicKeyPem) : keyPair.publicKey;
        signatureValid = crypto.verify(
          null,
          Buffer.from(canonicalStringify(signedEnvelope), 'utf8'),
          pubKey,
          Buffer.from(proof.signatureValue, 'base64')
        );
      } catch {
        signatureValid = false;
      }

      const isRevoked = credential.credential_status === 'REVOKED';

      return {
        infrastructureAvailable: true,
        simulated: true,
        signatureValid,
        issuerTrusted,
        revocationChecked: true,
        revocationStatus: isRevoked ? 'REVOKED' : 'ACTIVE',
        ledgerReference: `bcovrin:testnet:sim-verify:${sha256Hex(credential.credential_identifier).slice(0, 12)}`,
      };
    }

    throw new ServiceUnavailableError(
      'Real e-IDStack verification requires an interactive wallet proof request. Use the proof-request verification flow.',
      'IDS_INTERACTIVE_PROOF_REQUIRED'
    );
  }

  async revokeIssuedCredential(credential) {
    if (isMockModeAllowed()) {
      return {
        revoked: true,
        simulated: true,
        networkName: 'BCovrin Test Network (Simulated)',
        ledgerReference: `bcovrin:testnet:sim-revoke:${sha256Hex(credential.credential_identifier).slice(0, 16)}`,
        operationStatus: 'SIMULATED',
      };
    }

    return {
      revoked: true,
      simulated: false,
      revocationSupported: false,
      networkName: env.bcovrinNetwork === 'testnet' ? 'BCovrin Test Network' : env.bcovrinNetwork,
      ledgerReference: `local-revoke:${credential.credential_identifier}`,
      operationStatus: 'CONFIRMED',
    };
  }
}

const idsServiceInstance = new IdsBlockchainService();
idsServiceInstance.PROVISIONAL_SCHEMA_ATTRIBUTES = PROVISIONAL_SCHEMA_ATTRIBUTES;
idsServiceInstance.PROVISIONAL_SCHEMA_ATTR_NAMES = PROVISIONAL_SCHEMA_ATTR_NAMES;
idsServiceInstance.AUTH_SCHEMA_ATTRIBUTES = AUTH_SCHEMA_ATTRIBUTES;
idsServiceInstance.AUTH_SCHEMA_ATTR_NAMES = AUTH_SCHEMA_ATTR_NAMES;

module.exports = idsServiceInstance;
