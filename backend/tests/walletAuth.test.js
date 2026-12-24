const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/certverify_test';
process.env.SESSION_SECRET = 'test_session_secret_32_characters_long_key';
process.env.CREDENTIAL_INTEGRATION_MODE = 'real';
process.env.AUTH_INTEGRATION_MODE = 'real';
process.env.IDS_API_BASE_URL = 'https://mock-ids.example/api/v1';
process.env.IDS_API_KEY = 'test-key';
process.env.IDS_AUTH_SCHEMA_ID = 'did:indy:bcovrin:test:AUTH/anoncreds/v0/SCHEMA/ProCertifyIdentity/1.0.0';
process.env.IDS_AUTH_CREDENTIAL_DEFINITION_ID = 'did:indy:bcovrin:test:AUTH/anoncreds/v0/CLAIM_DEF/123/auth';
process.env.FRONTEND_URL = 'http://localhost:5173';

const db = require('../src/config/db');
const idsService = require('../src/services/blockchain/idsService');

function createWalletAuthMockPool() {
  const state = {
    users: [
      {
        id: '10000000-0000-4000-8000-000000000001',
        full_name: 'Admin User',
        email: 'admin@nec.edu',
        did: 'did:indy:bcovrin:test:AdminDid000000000001',
        role_id: '11111111-1111-4111-8111-111111111111',
        role_name: 'ADMIN',
        institution_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        institution_name: 'Narayana Engineering College',
        account_status: 'ACTIVE',
        archived_at: null,
        wallet_status: 'PENDING',
        wallet_credential_exchange_id: null,
        wallet_offer_short_url: null,
        wallet_offer_status: null,
        wallet_verified_at: null,
        wallet_identity_reference: null,
      },
      {
        id: '10000000-0000-4000-8000-000000000002',
        full_name: 'Verified Issuer',
        email: 'issuer@nec.edu',
        did: 'did:indy:bcovrin:test:IssuerDid000000000002',
        role_id: '22222222-2222-4222-8222-222222222222',
        role_name: 'ISSUER',
        institution_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        institution_name: 'Narayana Engineering College',
        account_status: 'ACTIVE',
        archived_at: null,
        wallet_status: 'VERIFIED',
        wallet_credential_exchange_id: 'exch-issuer-1',
        wallet_offer_short_url: 'https://wallet.example/offer/issuer-1',
        wallet_offer_status: 'done',
        wallet_verified_at: new Date().toISOString(),
        wallet_identity_reference: 'exch-issuer-1',
      },
    ],
    proofSessions: [],
    sessions: [],
    auditLogs: [],
  };

  let seq = 1;
  const nextUuid = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  async function mockQuery(text, params = []) {
    const sql = text.replace(/\s+/g, ' ').trim();
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };

    if (sql.includes('FROM users u JOIN roles r ON r.id = u.role_id') && sql.includes('WHERE LOWER(u.email) = LOWER($1)')) {
      const u = state.users.find((x) => x.email.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: u ? [u] : [] };
    }
    if (sql.includes('FROM users u JOIN roles r ON r.id = u.role_id') && sql.includes('WHERE u.id = $1')) {
      const u = state.users.find((x) => x.id === params[0]);
      return { rows: u ? [u] : [] };
    }
    if (sql.includes('UPDATE users SET wallet_credential_exchange_id')) {
      const u = state.users.find((x) => x.id === params[0]);
      if (u) {
        u.wallet_credential_exchange_id = params[1];
        u.wallet_offer_short_url = params[2];
        u.wallet_offer_status = params[3];
      }
      return { rows: u ? [u] : [] };
    }
    if (sql.includes("UPDATE users SET wallet_status = 'VERIFIED'")) {
      const u = state.users.find((x) => x.id === params[0]);
      if (u) {
        u.wallet_status = 'VERIFIED';
        u.wallet_identity_reference = params[1];
        u.wallet_offer_status = params[2];
        u.wallet_verified_at = new Date().toISOString();
      }
      return { rows: u ? [u] : [] };
    }
    if (sql.includes('UPDATE users SET last_login_at')) return { rows: [] };

    if (sql.includes('INSERT INTO auth_proof_sessions')) {
      const row = {
        id: nextUuid(),
        user_id: params[0],
        email: params[1],
        intended_role: params[2],
        session_type: params[3],
        external_record_id: params[4],
        short_url: params[5],
        status: 'PENDING',
        expires_at: params[6],
        consumed_at: null,
        created_at: new Date().toISOString(),
      };
      state.proofSessions.push(row);
      return { rows: [row] };
    }
    if (sql.includes('FROM auth_proof_sessions aps') && sql.includes('WHERE aps.id = $1')) {
      const row = state.proofSessions.find((s) => s.id === params[0]);
      if (!row) return { rows: [] };
      const u = state.users.find((x) => x.id === row.user_id);
      return { rows: [{ ...row, full_name: u.full_name, user_email: u.email, user_did: u.did, role_name: u.role_name, account_status: u.account_status, archived_at: u.archived_at, institution_name: u.institution_name }] };
    }
    if (sql.includes('UPDATE auth_proof_sessions SET status = $2')) {
      const row = state.proofSessions.find((s) => s.id === params[0]);
      if (row) {
        row.status = params[1];
        if (params[2]) row.failure_reason = params[2];
      }
      return { rows: row ? [row] : [] };
    }
    if (sql.includes("UPDATE auth_proof_sessions SET consumed_at = (NOW() AT TIME ZONE 'UTC'), status = 'COMPLETED'")) {
      const row = state.proofSessions.find((s) => s.id === params[0] && !s.consumed_at);
      if (!row) return { rows: [] };
      row.consumed_at = new Date().toISOString();
      row.status = 'COMPLETED';
      return { rows: [row] };
    }
    if (sql.includes("UPDATE auth_proof_sessions SET status = 'CANCELLED'")) {
      const row = state.proofSessions.find((s) => s.id === params[0] && !s.consumed_at);
      if (!row) return { rows: [] };
      row.status = 'CANCELLED';
      row.consumed_at = new Date().toISOString();
      return { rows: [row] };
    }
    if (sql.includes('INSERT INTO sessions')) {
      const s = { id: nextUuid(), session_token_hash: params[0], user_id: params[1], csrf_token_hash: params[2], expires_at: params[3], revoked_at: null };
      state.sessions.push(s);
      return { rows: [s] };
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      state.auditLogs.push({ action: params[1], result: params[4] });
      return { rows: [{ id: nextUuid() }] };
    }
    return { rows: [] };
  }

  return { state, query: mockQuery, connect: async () => ({ query: mockQuery, release: () => {} }), end: async () => {} };
}

describe('e-IDStack Passwordless Wallet Authentication Flow', () => {
  let app;
  let mockPool;
  let originalIssueOffer;
  let originalGetOfferStatus;
  let originalCreateProof;
  let originalGetProofStatus;
  let proofCounter = 0;

  before(() => {
    mockPool = createWalletAuthMockPool();
    db.setPool(mockPool);
    originalIssueOffer = idsService.issueAuthIdentityOffer;
    originalGetOfferStatus = idsService.getCredentialOfferStatus;
    originalCreateProof = idsService.createAuthWalletProofRequest;
    originalGetProofStatus = idsService.getVerificationProofStatus;

    idsService.issueAuthIdentityOffer = async ({ email }) => ({
      credentialExchangeId: `exch-${email}`,
      shortUrl: `https://wallet.example/oob/offer-${email}`,
    });
    idsService.getCredentialOfferStatus = async () => ({ status: 'done' });
    idsService.createAuthWalletProofRequest = async () => {
      proofCounter += 1;
      return {
        proofRecordId: `proof-${proofCounter}`,
        shortUrl: `https://wallet.example/oob/proof-${proofCounter}`,
      };
    };
    idsService.getVerificationProofStatus = async () => ({
      status: 'done',
      verified: true,
      issuerTrusted: true,
      revealedAttributes: [
        { name: 'userId', raw: '10000000-0000-4000-8000-000000000002' },
        { name: 'email', raw: 'issuer@nec.edu' },
        { name: 'role', raw: 'ISSUER' },
      ],
    });

    app = require('../src/app');
  });

  after(() => {
    idsService.issueAuthIdentityOffer = originalIssueOffer;
    idsService.getCredentialOfferStatus = originalGetOfferStatus;
    idsService.createAuthWalletProofRequest = originalCreateProof;
    idsService.getVerificationProofStatus = originalGetProofStatus;
  });

  it('rejects role mismatch with Access Denied – Unauthorized Role', async () => {
    const res = await request(app).post('/api/v1/auth/wallet/start').send({
      email: 'issuer@nec.edu',
      intendedRole: 'ADMIN',
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.message, 'Access Denied – Unauthorized Role');
  });

  it('onboards a PENDING user via e-IDStack credential offer, verifies wallet status, and signs in', async () => {
    const startRes = await request(app).post('/api/v1/auth/wallet/start').send({
      email: 'admin@nec.edu',
      intendedRole: 'ADMIN',
    });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.body.data.sessionType, 'ISSUE_ONBOARDING');
    assert.equal(startRes.body.data.walletStatus, 'PENDING');
    assert.ok(startRes.body.data.shortUrl.includes('offer-admin@nec.edu'));

    const sessionId = startRes.body.data.sessionId;
    const statusRes = await request(app).get(`/api/v1/auth/wallet/${sessionId}/status`);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data.authenticated, true);
    assert.equal(statusRes.body.data.user.role, 'ADMIN');
    assert.ok(statusRes.headers['set-cookie']);

    const updatedAdmin = mockPool.state.users.find((u) => u.email === 'admin@nec.edu');
    assert.equal(updatedAdmin.wallet_status, 'VERIFIED');
    assert.equal(updatedAdmin.wallet_identity_reference, 'exch-admin@nec.edu');

    // Replay protection
    const replayRes = await request(app).get(`/api/v1/auth/wallet/${sessionId}/status`);
    assert.equal(replayRes.body.data.authenticated, false);
    assert.equal(replayRes.body.data.status, 'COMPLETED');
  });

  it('generates a fresh single-use proof request QR on every subsequent login for a VERIFIED wallet', async () => {
    const first = await request(app).post('/api/v1/auth/wallet/start').send({
      email: 'issuer@nec.edu',
      intendedRole: 'ISSUER',
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.data.sessionType, 'PROOF_LOGIN');
    assert.equal(first.body.data.shortUrl, 'https://wallet.example/oob/proof-1');

    const second = await request(app).post('/api/v1/auth/wallet/start').send({
      email: 'issuer@nec.edu',
      intendedRole: 'ISSUER',
    });
    assert.equal(second.status, 200);
    assert.equal(second.body.data.shortUrl, 'https://wallet.example/oob/proof-2');

    // Authenticate using the second proof request
    const statusRes = await request(app).get(`/api/v1/auth/wallet/${second.body.data.sessionId}/status`);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.data.authenticated, true);
    assert.equal(statusRes.body.data.user.role, 'ISSUER');
    assert.ok(statusRes.headers['set-cookie']);
  });

  it('blocks login when revealed wallet role does not match selected role', async () => {
    const startRes = await request(app).post('/api/v1/auth/wallet/start').send({
      email: 'issuer@nec.edu',
      intendedRole: 'ISSUER',
    });
    const orig = idsService.getVerificationProofStatus;
    idsService.getVerificationProofStatus = async () => ({
      status: 'done',
      verified: true,
      issuerTrusted: true,
      revealedAttributes: [
        { name: 'userId', raw: '10000000-0000-4000-8000-000000000002' },
        { name: 'email', raw: 'issuer@nec.edu' },
        { name: 'role', raw: 'HOLDER' },
      ],
    });
    const statusRes = await request(app).get(`/api/v1/auth/wallet/${startRes.body.data.sessionId}/status`);
    idsService.getVerificationProofStatus = orig;

    assert.equal(statusRes.body.data.authenticated, false);
    assert.equal(statusRes.body.data.status, 'ACCESS_DENIED');
    assert.equal(statusRes.body.data.failureReason, 'Access Denied – Unauthorized Role');
  });

  it('supports cancelling an active authentication QR session', async () => {
    const startRes = await request(app).post('/api/v1/auth/wallet/start').send({
      email: 'issuer@nec.edu',
      intendedRole: 'ISSUER',
    });
    const cancelRes = await request(app).post(`/api/v1/auth/wallet/${startRes.body.data.sessionId}/cancel`).send({});
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.status, 'CANCELLED');

    const statusRes = await request(app).get(`/api/v1/auth/wallet/${startRes.body.data.sessionId}/status`);
    assert.equal(statusRes.body.data.status, 'CANCELLED');
    assert.equal(statusRes.body.data.authenticated, false);
  });
});
