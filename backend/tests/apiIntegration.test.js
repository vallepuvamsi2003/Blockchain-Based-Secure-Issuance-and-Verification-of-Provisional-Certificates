const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const fs = require('fs/promises');
const path = require('path');

// Set test environment before loading app/env
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/certverify_test';
process.env.SESSION_SECRET = 'test_session_secret_32_characters_long_key';
process.env.CREDENTIAL_INTEGRATION_MODE = 'development_mock';
process.env.FRONTEND_URL = 'http://localhost:5173';

const db = require('../src/config/db');
const { sha256Hex, hashPassword } = require('../src/utils/crypto');
const uploadedTemplateAssets = [];
const TEST_PASSWORD = 'TestPassword123!';
const TEST_PASSWORD_HASH = hashPassword(TEST_PASSWORD);

after(async () => {
  for (const assetPath of uploadedTemplateAssets) {
    const fileName = path.basename(assetPath);
    await fs.unlink(path.resolve(__dirname, '../storage/certificate-templates', fileName));
  }
});

// Stateful in-memory PostgreSQL query stub for API, Auth, RBAC, and End-to-End Verification tests
function createMockPool() {
  const state = {
    roles: {
      ADMIN: { id: '11111111-1111-4111-8111-111111111111', role_name: 'ADMIN', description: 'Admin' },
      ISSUER: { id: '22222222-2222-4222-8222-222222222222', role_name: 'ISSUER', description: 'Issuer' },
      HOLDER: { id: '33333333-3333-4333-8333-333333333333', role_name: 'HOLDER', description: 'Holder' },
      VERIFIER: { id: '44444444-4444-4444-8444-444444444444', role_name: 'VERIFIER', description: 'Verifier' },
    },
    institution: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      institution_name: 'National Institute of Technology',
      institution_code: 'NIT-001',
      address: 'Academic Campus',
      logo_reference: '',
      issuer_did: 'did:indy:bcovrin:test:DevIssuerNIT001Did987654321',
      status: 'ACTIVE',
    },
    users: [
      {
        id: '10000000-0000-4000-8000-000000000001',
        full_name: 'Test Admin',
        email: 'admin@nit.edu',
        password_hash: TEST_PASSWORD_HASH,
        did: 'did:indy:bcovrin:test:DevAdminDid000000000001',
        role_id: '11111111-1111-4111-8111-111111111111',
        role_name: 'ADMIN',
        institution_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        account_status: 'ACTIVE',
        archived_at: null,
      },
      {
        id: '10000000-0000-4000-8000-000000000002',
        full_name: 'Test Issuer',
        email: 'issuer@nit.edu',
        password_hash: TEST_PASSWORD_HASH,
        did: 'did:indy:bcovrin:test:DevIssuerNIT001Did987654321',
        role_id: '22222222-2222-4222-8222-222222222222',
        role_name: 'ISSUER',
        institution_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        account_status: 'ACTIVE',
        archived_at: null,
      },
      {
        id: '10000000-0000-4000-8000-000000000003',
        full_name: 'Aarav Patel',
        email: 'aarav@nit.edu',
        password_hash: TEST_PASSWORD_HASH,
        did: 'did:indy:bcovrin:test:DevHolderDid000000000003',
        role_id: '33333333-3333-4333-8333-333333333333',
        role_name: 'HOLDER',
        institution_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        account_status: 'ACTIVE',
        archived_at: null,
      },
      {
        id: '10000000-0000-4000-8000-000000000004',
        full_name: 'Priya Nair',
        email: 'verifier@techcorp.example',
        password_hash: TEST_PASSWORD_HASH,
        did: 'did:indy:bcovrin:test:DevVerifierDid0000000004',
        role_id: '44444444-4444-4444-8444-444444444444',
        role_name: 'VERIFIER',
        institution_id: null,
        account_status: 'ACTIVE',
        archived_at: null,
      },
    ],
    challenges: [],
    sessions: [],
    templates: [
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        institution_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        created_by: '10000000-0000-4000-8000-000000000002',
        template_name: 'B.Tech Provisional Certificate',
        description: 'Standard template',
        template_configuration: {
          certificateTitle: 'Provisional Degree Certificate',
          institutionName: 'National Institute of Technology',
          institutionAddress: 'Academic Campus',
          issuerName: 'Test Issuer',
          issuerDesignation: 'Controller of Examinations',
          validityMonths: 12,
          description: 'Certified provisional completion of degree.',
        },
        version: 1,
        status: 'ACTIVE',
        updated_at: new Date().toISOString(),
      },
    ],
    credentials: [],
    shares: [],
    verificationLogs: [],
    failedLogs: [],
    blockchainRecords: [],
    auditLogs: [],
    notifications: [],
  };

  let seq = 1;
  const nextUuid = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;

  async function mockQuery(text, params = []) {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
    if (sql.startsWith('SELECT 1')) return { rows: [{ ok: 1 }] };
    if (sql.includes('SELECT c.id FROM credentials c') && sql.includes("credential_claims->>'rollNumber'")) {
      const [holderId, templateId, rollNumber, academicYear, degree, branch] = params;
      const found = state.credentials.find((credential) =>
        credential.holder_id === holderId &&
        credential.template_id === templateId &&
        ['ISSUANCE_PENDING', 'ISSUED', 'DELIVERY_PENDING', 'DELIVERED'].includes(credential.credential_status) &&
        String(credential.credential_claims.rollNumber || '').trim().toLowerCase() === rollNumber &&
        String(credential.credential_claims.academicYear || '').trim().toLowerCase() === academicYear &&
        String(credential.credential_claims.degree || '').trim().toLowerCase() === degree &&
        String(credential.credential_claims.branch || '').trim().toLowerCase() === branch
      );
      return { rows: found ? [{ id: found.id }] : [] };
    }

    if (sql.includes('INSERT INTO authentication_challenges')) {
      const rec = {
        id: nextUuid(),
        challenge_hash: params[0],
        request_reference: params[1],
        intended_role: params[2],
        expires_at: params[3],
        target_user_id: params[4] || null,
        mobile_token_hash: params[5] || null,
        poll_token_hash: params[6] || null,
        challenge_value: params[7] || null,
        proof_request: params[8] ? JSON.parse(params[8]) : null,
        qr_status: params[8] ? 'PENDING' : null,
        used_at: null,
        created_at: new Date(),
      };
      state.challenges.push(rec);
      return { rows: [rec] };
    }

    if (sql.includes('FROM authentication_challenges') && sql.includes('WHERE mobile_token_hash = $1')) {
      const found = state.challenges.find(
        (challenge) =>
          challenge.mobile_token_hash === params[0] &&
          ['PENDING', 'VERIFIED'].includes(challenge.qr_status) &&
          new Date(challenge.expires_at).getTime() > Date.now()
      );
      return { rows: found ? [found] : [] };
    }

    if (sql.includes('SELECT ac.id, ac.qr_status, ac.target_user_id')) {
      const found = state.challenges.find(
        (challenge) =>
          challenge.request_reference === params[0] &&
          challenge.poll_token_hash === params[1] &&
          new Date(challenge.expires_at).getTime() > Date.now()
      );
      if (!found) return { rows: [] };
      const u = state.users.find((user) => user.id === found.target_user_id);
      return {
        rows: [{
          id: found.id,
          qr_status: found.qr_status,
          target_user_id: found.target_user_id,
          full_name: u.full_name,
          email: u.email,
          did: u.did,
          institution_id: u.institution_id,
          account_status: u.account_status,
          role_name: u.role_name,
          institution_name: state.institution.institution_name,
        }],
      };
    }

    if (sql.includes("UPDATE authentication_challenges SET qr_status = 'VERIFIED'")) {
      const found = state.challenges.find(
        (challenge) =>
          challenge.mobile_token_hash === params[0] &&
          challenge.qr_status === 'PENDING' &&
          new Date(challenge.expires_at).getTime() > Date.now()
      );
      if (!found) return { rows: [] };
      found.qr_status = 'VERIFIED';
      found.verified_did = params[1];
      found.challenge_value = null;
      found.proof_request = null;
      return { rows: [{ target_user_id: found.target_user_id }] };
    }

    if (sql.includes("UPDATE authentication_challenges SET qr_status = 'APPROVED'")) {
      const found = state.challenges.find(
        (challenge) =>
          challenge.mobile_token_hash === params[0] &&
          challenge.qr_status === 'VERIFIED' &&
          new Date(challenge.expires_at).getTime() > Date.now()
      );
      if (!found) return { rows: [] };
      found.qr_status = 'APPROVED';
      return { rows: [{ target_user_id: found.target_user_id }] };
    }

    if (sql.includes("UPDATE authentication_challenges SET qr_status = 'REJECTED'")) {
      const byMobileToken = sql.includes('WHERE mobile_token_hash = $1');
      const found = state.challenges.find((challenge) =>
        byMobileToken
          ? challenge.mobile_token_hash === params[0] &&
            ['PENDING', 'VERIFIED'].includes(challenge.qr_status)
          : challenge.request_reference === params[0] &&
            challenge.poll_token_hash === params[1] &&
            ['PENDING', 'VERIFIED'].includes(challenge.qr_status)
      );
      if (!found) return { rows: [] };
      found.qr_status = 'REJECTED';
      found.mobile_token_hash = null;
      found.challenge_value = null;
      found.proof_request = null;
      return { rows: [{ id: found.id }] };
    }

    if (sql.includes("UPDATE authentication_challenges SET qr_status = 'COMPLETED'")) {
      const found = state.challenges.find((challenge) => challenge.id === params[0]);
      if (found) {
        found.qr_status = 'COMPLETED';
        found.used_at = new Date();
        found.mobile_token_hash = null;
        found.poll_token_hash = null;
      }
      return { rows: [] };
    }

    if (sql.includes('UPDATE authentication_challenges SET used_at')) {
      const [challengeHash, intendedRole] = params;
      const found = state.challenges.find(
        (c) =>
          c.challenge_hash === challengeHash &&
          c.intended_role === intendedRole &&
          c.qr_status === null &&
          !c.used_at &&
          new Date(c.expires_at).getTime() > Date.now()
      );
      if (!found) return { rows: [] };
      found.used_at = new Date();
      return { rows: [found] };
    }

    if (sql.includes('FROM users u JOIN roles r ON r.id = u.role_id') && sql.includes('WHERE u.did = $1 AND r.role_name = $2')) {
      const u = state.users.find((x) => x.did === params[0] && x.role_name === params[1]);
      return { rows: u ? [{ ...u, institution_name: state.institution.institution_name }] : [] };
    }

    if (sql.includes('FROM users u JOIN roles r ON r.id = u.role_id') && sql.includes('WHERE LOWER(u.email) = LOWER($1)')) {
      const u = state.users.find((x) => x.email.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: u ? [u] : [] };
    }

    if (sql.includes('FROM users u JOIN roles r ON r.id = u.role_id') && sql.includes('WHERE u.id = $1')) {
      const u = state.users.find((x) => x.id === params[0]);
      if (!u) return { rows: [] };
      const { password_hash: _ph, ...safeUser } = u;
      return { rows: [{ ...safeUser, institution_name: state.institution.institution_name }] };
    }

    if (sql.includes('UPDATE users SET last_login_at')) return { rows: [] };

    if (sql.includes('INSERT INTO sessions')) {
      const s = {
        id: nextUuid(),
        session_token_hash: params[0],
        user_id: params[1],
        csrf_token_hash: params[2],
        expires_at: params[3],
        created_at: new Date(),
        revoked_at: null,
      };
      state.sessions.push(s);
      return { rows: [s] };
    }

    if (sql.includes('FROM sessions s JOIN users u')) {
      const s = state.sessions.find(
        (x) =>
          x.session_token_hash === params[0] &&
          !x.revoked_at &&
          new Date(x.expires_at).getTime() > Date.now()
      );
      if (!s) return { rows: [] };
      const u = state.users.find((x) => x.id === s.user_id);
      return {
        rows: [
          {
            session_id: s.id,
            user_id: u.id,
            csrf_token_hash: s.csrf_token_hash,
            expires_at: s.expires_at,
            full_name: u.full_name,
            email: u.email,
            did: u.did,
            role_id: u.role_id,
            role_name: u.role_name,
            institution_id: u.institution_id,
            account_status: u.account_status,
          },
        ],
      };
    }

    if (sql.includes('UPDATE sessions SET revoked_at')) return { rows: [] };

    if (sql.includes('INSERT INTO audit_logs')) {
      const rec = { id: nextUuid(), user_id: params[0], action: params[1], resource_type: params[2], created_at: new Date() };
      state.auditLogs.push(rec);
      return { rows: [rec] };
    }

    if (sql.includes('INSERT INTO notifications')) {
      const rec = { id: nextUuid(), user_id: params[0], title: params[1], message: params[2], is_read: false };
      state.notifications.push(rec);
      return { rows: [rec] };
    }

    if (sql.includes('FROM certificate_templates ct') && sql.includes('WHERE ct.id = $1')) {
      const t = state.templates.find((x) => x.id === params[0]);
      return { rows: t ? [{ ...t, institution_name: state.institution.institution_name }] : [] };
    }

    if (sql.includes('SELECT * FROM institutions WHERE id = $1')) {
      return { rows: state.institution.id === params[0] ? [state.institution] : [] };
    }

    if (sql.includes('SELECT id FROM credentials WHERE idempotency_key = $1')) {
      const c = state.credentials.find((x) => x.idempotency_key === params[0]);
      return { rows: c ? [{ id: c.id }] : [] };
    }

    if (sql.includes('INSERT INTO credentials')) {
      const rec = {
        id: nextUuid(),
        credential_identifier: params[0],
        template_id: params[1],
        template_version: params[2],
        issuer_id: params[3],
        holder_id: params[4],
        institution_id: params[5],
        issuer_did: params[6],
        schema_reference: params[7],
        credential_definition_reference: params[8],
        credential_hash: params[9],
        credential_reference: params[10],
        credential_claims: JSON.parse(params[11]),
        template_snapshot: JSON.parse(params[12]),
        idempotency_key: params[13],
        issued_at: params[14],
        expires_at: params[15],
        credential_status: params[16],
        delivery_status: params[17],
        ids_credential_exchange_id: params[18] || null,
        ids_offer_short_url: params[19] || null,
        ids_offer_status: params[20] || null,
        created_at: new Date(),
      };
      state.credentials.push(rec);
      return { rows: [{ id: rec.id }] };
    }

    if (sql.includes('UPDATE credentials SET credential_reference')) {
      const c = state.credentials.find((x) => x.id === params[0]);
      if (c) {
        c.credential_reference = params[1] || c.credential_reference;
        c.schema_reference = params[2] || c.schema_reference;
        c.credential_definition_reference = params[3] || c.credential_definition_reference;
        if (params[4]) c.credential_claims = JSON.parse(params[4]);
        if (params[10]) c.template_snapshot = JSON.parse(params[10]);
        c.credential_status = params[5];
        c.delivery_status = params[6];
        c.ids_credential_exchange_id = params[7] || c.ids_credential_exchange_id;
        c.ids_offer_short_url = params[8] || c.ids_offer_short_url;
        c.ids_offer_status = params[9] || c.ids_offer_status;
      }
      return { rows: [] };
    }

    if (sql.includes('UPDATE credentials SET credential_hash = $2 WHERE id = $1')) {
      const c = state.credentials.find((x) => x.id === params[0]);
      if (c) c.credential_hash = params[1];
      return { rows: [] };
    }

    if (sql.includes('UPDATE credentials SET credential_status = \'REVOKED\'')) {
      const c = state.credentials.find((x) => x.id === params[0]);
      if (c) c.credential_status = 'REVOKED';
      return { rows: [] };
    }

    if (sql.startsWith('DELETE FROM credentials WHERE id = $1 AND holder_id = $2')) {
      const idx = state.credentials.findIndex((x) => x.id === params[0] && x.holder_id === params[1]);
      if (idx === -1) return { rows: [] };
      const [removed] = state.credentials.splice(idx, 1);
      return { rows: [removed] };
    }

    if (sql.startsWith('DELETE FROM credentials WHERE id = $1')) {
      const idx = state.credentials.findIndex((x) => x.id === params[0]);
      if (idx === -1) return { rows: [] };
      const [removed] = state.credentials.splice(idx, 1);
      return { rows: [removed] };
    }

    if (sql.startsWith('DELETE FROM certificate_templates WHERE id = $1')) {
      const idx = state.templates.findIndex((x) => x.id === params[0]);
      if (idx === -1) return { rows: [] };
      const [removed] = state.templates.splice(idx, 1);
      return { rows: [{ id: removed.id, template_name: removed.template_name }] };
    }

    if (sql.startsWith('DELETE FROM verification_logs WHERE id = $1 AND verifier_id = $2')) {
      const idx = state.verificationLogs.findIndex((x) => x.id === params[0] && x.verifier_id === params[1]);
      if (idx === -1) return { rows: [] };
      const [removed] = state.verificationLogs.splice(idx, 1);
      return { rows: [{ id: removed.id }] };
    }

    if (sql.startsWith('UPDATE credentials SET holder_deleted_at')) {
      const c = state.credentials.find((x) => x.id === params[0] && x.holder_id === params[1] && !x.holder_deleted_at);
      if (!c) return { rows: [] };
      c.holder_deleted_at = new Date().toISOString();
      return { rows: [{ id: c.id, credential_identifier: c.credential_identifier }] };
    }

    if (sql.startsWith('DELETE FROM credential_shares WHERE id = $1')) {
      const idx = state.shares.findIndex((x) => x.id === params[0] && x.holder_id === params[1]);
      if (idx === -1) return { rows: [] };
      const [removed] = state.shares.splice(idx, 1);
      return { rows: [removed] };
    }

    if (sql.startsWith('SELECT id FROM roles WHERE role_name = $1')) {
      const role = state.roles[params[0]];
      return { rows: role ? [{ id: role.id }] : [] };
    }

    if (sql.startsWith('INSERT INTO users')) {
      const roleEntry = Object.values(state.roles).find((r) => r.id === params[4]);
      const rec = {
        id: nextUuid(),
        full_name: params[0],
        email: params[1],
        password_hash: params[2],
        did: params[3],
        role_id: params[4],
        role_name: roleEntry?.role_name || 'HOLDER',
        institution_id: params[5],
        account_status: params[6] || 'ACTIVE',
        archived_at: null,
        created_at: new Date().toISOString(),
      };
      state.users.push(rec);
      return { rows: [rec] };
    }

    if (sql.startsWith('DELETE FROM users WHERE id = $1')) {
      const idx = state.users.findIndex((u) => u.id === params[0]);
      if (idx === -1) return { rows: [] };
      const [removed] = state.users.splice(idx, 1);
      return { rows: [{ id: removed.id, full_name: removed.full_name, email: removed.email }] };
    }

    if (sql.startsWith('SAVEPOINT ') || sql.startsWith('RELEASE SAVEPOINT ') || sql.startsWith('ROLLBACK TO SAVEPOINT ')) {
      return { rows: [] };
    }

    if (sql.includes('FROM credentials c LEFT JOIN users u_issuer') && sql.includes('WHERE c.credential_identifier = $1')) {
      const c = state.credentials.find((x) => x.credential_identifier === params[0]);
      if (!c) return { rows: [] };
      const holder = state.users.find((u) => u.id === c.holder_id);
      const issuer = state.users.find((u) => u.id === c.issuer_id);
      const tpl = state.templates.find((t) => t.id === c.template_id);
      return {
        rows: [
          {
            ...c,
            issuer_name: issuer?.full_name,
            holder_name: holder?.full_name,
            holder_did: holder?.did,
            institution_name: state.institution.institution_name,
            institution_address: state.institution.address,
            template_name: tpl?.template_name,
          },
        ],
      };
    }

    if (sql.includes('FROM credentials c LEFT JOIN users u_issuer') && sql.includes('WHERE c.id = $1')) {
      const c = state.credentials.find((x) => x.id === params[0]);
      if (!c) return { rows: [] };
      const holder = state.users.find((u) => u.id === c.holder_id);
      const issuer = state.users.find((u) => u.id === c.issuer_id);
      const tpl = state.templates.find((t) => t.id === c.template_id);
      return {
        rows: [
          {
            ...c,
            issuer_name: issuer?.full_name,
            holder_name: holder?.full_name,
            holder_did: holder?.did,
            institution_name: state.institution.institution_name,
            institution_address: state.institution.address,
            template_name: tpl?.template_name,
          },
        ],
      };
    }

    if (sql.includes('INSERT INTO blockchain_records')) {
      const br = {
        id: nextUuid(),
        credential_id: params[0],
        operation_type: params[1],
        network_name: params[2],
        ledger_reference: params[3],
        operation_status: params[4],
        created_at: new Date(),
      };
      state.blockchainRecords.push(br);
      return { rows: [br] };
    }

    if (sql.includes('INSERT INTO credential_shares')) {
      const s = {
        id: nextUuid(),
        credential_id: params[0],
        holder_id: params[1],
        token_hash: params[2],
        sharing_method: params[3],
        expires_at: params[4],
        is_active: true,
        created_at: new Date(),
      };
      state.shares.push(s);
      return { rows: [s] };
    }

    if (sql.includes('FROM credential_shares cs JOIN credentials c') && sql.includes('WHERE cs.token_hash = $1')) {
      const s = state.shares.find((x) => x.token_hash === params[0]);
      if (!s) return { rows: [] };
      const c = state.credentials.find((x) => x.id === s.credential_id);
      return { rows: [{ ...s, credential_identifier: c?.credential_identifier, credential_status: c?.credential_status }] };
    }

    if (sql.includes('INSERT INTO verification_logs')) {
      const vl = {
        id: nextUuid(),
        credential_id: params[0],
        verifier_id: params[1],
        verification_method: params[2],
        verification_status: params[3],
        signature_status: params[4],
        integrity_status: params[5],
        expiration_status: params[6],
        revocation_status: params[7],
        failure_reason: params[8],
        verified_at: new Date().toISOString(),
      };
      state.verificationLogs.push(vl);
      return { rows: [vl] };
    }

    if (sql.includes('INSERT INTO failed_verification_logs')) {
      const fl = {
        id: nextUuid(),
        verification_log_id: params[0],
        credential_id: params[1],
        verifier_id: params[2],
        failure_reason: params[3],
        failure_category: params[4],
        correlation_id: nextUuid(),
        created_at: new Date().toISOString(),
      };
      state.failedLogs.push(fl);
      return { rows: [fl] };
    }

    if (sql.includes('FROM failed_verification_logs fvl')) {
      if (sql.includes('COUNT(*)::int AS total')) return { rows: [{ total: state.failedLogs.length }] };
      if (sql.includes('HAVING COUNT(*) >= 2')) return { rows: [] };
      return { rows: state.failedLogs };
    }

    return { rows: [] };
  }

  return {
    state,
    query: mockQuery,
    connect: async () => ({
      query: mockQuery,
      release: () => {},
    }),
    end: async () => {},
  };
}

let app;
let mockPool;

async function loginAs(role, email) {
  const loginRes = await request(app).post('/api/v1/auth/login').send({
    email,
    password: TEST_PASSWORD,
    intendedRole: role,
  });
  assert.equal(loginRes.status, 200);

  return {
    cookie: loginRes.headers['set-cookie'],
    csrfToken: loginRes.body.data.csrfToken,
    user: loginRes.body.data.user,
  };
}

describe('End-to-End API, Auth, RBAC & Verification Workflow (Mocked DB)', () => {
  before(() => {
    mockPool = createMockPool();
    db.setPool(mockPool);
    app = require('../src/app');
  });

  it('GET /api/v1/health returns healthy response', async () => {
    const res = await request(app).get('/api/v1/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
  });

  it('returns a signed-out state instead of 401 when no session exists', async () => {
    const res = await request(app).get('/api/v1/auth/session');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.authenticated, false);
    assert.equal(res.body.data.user, null);
  });

  it('rejects unauthenticated access to protected routes with 401', async () => {
    const res = await request(app).get('/api/v1/users');
    assert.equal(res.status, 401);
  });

  it('authenticates all roles with email/password, optional DID, and deletes users cleanly', async () => {
    const adminAuth = await loginAs('ADMIN', 'admin@nit.edu');

    // Wrong password rejected
    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'admin@nit.edu',
      password: 'WrongPassword!',
      intendedRole: 'ADMIN',
    });
    assert.equal(badLogin.status, 401);

    // Role mismatch rejected
    const mismatchLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'issuer@nit.edu',
      password: TEST_PASSWORD,
      intendedRole: 'ADMIN',
    });
    assert.equal(mismatchLogin.status, 403);

    // Admin enrolls new user with NO DID and a password
    const createRes = await request(app)
      .post('/api/v1/users')
      .set('Cookie', adminAuth.cookie)
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        fullName: 'Vamsi Issuer',
        email: 'vamsi.test@nit.edu',
        password: 'NewUserPass!23',
        did: '',
        roleName: 'ISSUER',
      });
    assert.equal(createRes.status, 201);
    const createdUser = createRes.body.data.user;
    assert.ok(createdUser.did && createdUser.did.startsWith('did:indy:bcovrin:test:'));
    assert.equal(createdUser.password_hash, undefined);

    // New user can log in with email & password
    const newUserLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'vamsi.test@nit.edu',
      password: 'NewUserPass!23',
      intendedRole: 'ISSUER',
    });
    assert.equal(newUserLogin.status, 200);

    // Admin deletes the user and it is removed
    const deleteRes = await request(app)
      .delete(`/api/v1/users/${createdUser.id}`)
      .set('Cookie', adminAuth.cookie)
      .set('X-CSRF-Token', adminAuth.csrfToken);
    assert.equal(deleteRes.status, 200);

    const deletedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'vamsi.test@nit.edu',
      password: 'NewUserPass!23',
      intendedRole: 'ISSUER',
    });
    assert.equal(deletedLogin.status, 401);

    // Same email can be re-enrolled cleanly with updated details
    const reCreateRes = await request(app)
      .post('/api/v1/users')
      .set('Cookie', adminAuth.cookie)
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        fullName: 'Vamsi Issuer Re-Added',
        email: 'vamsi.test@nit.edu',
        password: 'UpdatedUserPass!23',
        did: '',
        roleName: 'ISSUER',
      });
    assert.equal(reCreateRes.status, 201);
    assert.equal(reCreateRes.body.data.user.full_name, 'Vamsi Issuer Re-Added');
    assert.equal(reCreateRes.body.data.user.email, 'vamsi.test@nit.edu');

    const reAddedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'vamsi.test@nit.edu',
      password: 'UpdatedUserPass!23',
      intendedRole: 'ISSUER',
    });
    assert.equal(reAddedLogin.status, 200);
    assert.equal(reAddedLogin.body.data.user.fullName, 'Vamsi Issuer Re-Added');
  });

  it('prevents challenge replay attacks on passwordless login', async () => {
    const ch = await request(app).post('/api/v1/auth/challenge').send({ intendedRole: 'ADMIN' });
    const { challenge, requestReference } = ch.body.data;

    const sign = await request(app).post('/api/v1/auth/dev-wallet-sign').send({
      email: 'admin@nit.edu',
      intendedRole: 'ADMIN',
      challenge,
      requestReference,
    });

    const first = await request(app).post('/api/v1/auth/verify-proof').send({
      challenge,
      requestReference,
      intendedRole: 'ADMIN',
      presentation: sign.body.data.presentation,
    });
    assert.equal(first.status, 200);

    const replay = await request(app).post('/api/v1/auth/verify-proof').send({
      challenge,
      requestReference,
      intendedRole: 'ADMIN',
      presentation: sign.body.data.presentation,
    });
    assert.equal(replay.status, 401);
  });

  it('does not expose the removed mobile-approval authentication endpoints', async () => {
    const res = await request(app)
      .post('/api/v1/auth/qr/challenge')
      .send({ intendedRole: 'ADMIN', email: 'admin@nit.edu' });
    assert.equal(res.status, 404);
  });

  it('enforces RBAC: Admin cannot issue credentials, Holder cannot view Admin logs, CSRF is enforced', async () => {
    const adminAuth = await loginAs('ADMIN', 'admin@nit.edu');
    const holderAuth = await loginAs('HOLDER', 'aarav@nit.edu');

    // CSRF check
    const missingCsrf = await request(app)
      .post('/api/v1/credentials/issue')
      .set('Cookie', adminAuth.cookie)
      .send({});
    assert.equal(missingCsrf.status, 403);

    // Admin blocked from issuing credentials
    const adminIssue = await request(app)
      .post('/api/v1/credentials/issue')
      .set('Cookie', adminAuth.cookie)
      .set('X-CSRF-Token', adminAuth.csrfToken)
      .send({
        templateId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        holderId: '10000000-0000-4000-8000-000000000003',
        studentName: 'Aarav Patel',
        rollNumber: '2022CS1042',
        registrationNumber: 'REG-2022-88410',
        degree: 'B.Tech',
        branch: 'CSE',
        academicYear: '2022-2026',
        graduationYear: 2026,
        cgpa: 9.18,
      });
    assert.equal(adminIssue.status, 403);

    // Holder blocked from failed verification logs
    const holderLogs = await request(app)
      .get('/api/v1/logs/failed-verifications')
      .set('Cookie', holderAuth.cookie);
    assert.equal(holderLogs.status, 403);

    const holderBulkEnrollment = await request(app)
      .post('/api/v1/users/bulk/validate')
      .set('Cookie', holderAuth.cookie)
      .set('X-CSRF-Token', holderAuth.csrfToken)
      .send({ roleName: 'VERIFIER', users: [{ fullName: 'Unauthorized User' }] });
    assert.equal(holderBulkEnrollment.status, 403);

    const holderArchiveUser = await request(app)
      .delete('/api/v1/users/10000000-0000-4000-8000-000000000001')
      .set('Cookie', holderAuth.cookie)
      .set('X-CSRF-Token', holderAuth.csrfToken);
    assert.equal(holderArchiveUser.status, 403);
  });

  it('executes full Issuance -> Holder Share -> Verifier Deep Link Valid -> Revocation -> Failed Verification Flow', async () => {
    const issuerAuth = await loginAs('ISSUER', 'issuer@nit.edu');
    const holderAuth = await loginAs('HOLDER', 'aarav@nit.edu');
    const verifierAuth = await loginAs('VERIFIER', 'verifier@techcorp.example');
    const adminAuth = await loginAs('ADMIN', 'admin@nit.edu');

    const sourceTemplate = await fs.readFile(
      path.resolve(__dirname, '../storage/certificate-templates/narayana-provisional-certificate.png')
    );
    const uploadedTemplate = await request(app)
      .post('/api/v1/templates/assets')
      .set('Cookie', issuerAuth.cookie)
      .set('X-CSRF-Token', issuerAuth.csrfToken)
      .set('Content-Type', 'image/png')
      .send(sourceTemplate);
    assert.equal(uploadedTemplate.status, 201);
    uploadedTemplateAssets.push(uploadedTemplate.body.data.assetPath);
    assert.equal(uploadedTemplate.body.data.sha256.length, 64);

    const servedTemplate = await request(app).get(uploadedTemplate.body.data.assetPath);
    assert.equal(servedTemplate.status, 200);
    assert.equal(servedTemplate.body.length, sourceTemplate.length);

    // 1. Issuer issues certificate
    const issueRes = await request(app)
      .post('/api/v1/credentials/issue')
      .set('Cookie', issuerAuth.cookie)
      .set('X-CSRF-Token', issuerAuth.csrfToken)
      .send({
        templateId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        holderId: '10000000-0000-4000-8000-000000000003',
        studentName: 'Aarav Patel',
        fatherName: 'Rohan Patel',
        motherName: 'Mira Patel',
        rollNumber: '2022CS1042',
        hallTicketNumber: 'HT-2022-1042',
        aadhaarLastFour: '1234',
        registrationNumber: 'REG-2022-88410',
        degree: 'Bachelor of Technology',
        branch: 'Computer Science & Engineering',
        academicYear: '2022-2026',
        graduationYear: 2026,
        cgpa: 9.18,
        examMonthYear: 'May, 2026',
        classification: 'First Class with Distinction',
      });
    assert.equal(issueRes.status, 201);
    const cred = issueRes.body.data.credential;
    assert.ok(cred.credential_identifier.startsWith('CERT-'));
    assert.equal(cred.template_snapshot._developmentSample, true);
    assert.equal(cred.credential_claims.hallTicketNumber, 'HT-2022-1042');
    assert.equal(cred.credential_claims.aadhaarLastFour, '1234');

    const duplicateIssue = await request(app)
      .post('/api/v1/credentials/issue')
      .set('Cookie', issuerAuth.cookie)
      .set('X-CSRF-Token', issuerAuth.csrfToken)
      .send({
        templateId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        holderId: '10000000-0000-4000-8000-000000000003',
        studentName: 'Aarav Patel',
        rollNumber: '2022CS1042',
        registrationNumber: 'REG-2022-88410',
        degree: 'Bachelor of Technology',
        branch: 'Computer Science & Engineering',
        academicYear: '2022-2026',
        graduationYear: 2026,
        cgpa: 9.18,
      });
    assert.equal(duplicateIssue.status, 409);

    const duplicateValidation = await request(app)
      .post('/api/v1/credentials/bulk/validate')
      .set('Cookie', issuerAuth.cookie)
      .set('X-CSRF-Token', issuerAuth.csrfToken)
      .send({
        templateId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        records: [{
          holderId: '10000000-0000-4000-8000-000000000003',
          studentName: 'Aarav Patel',
          rollNumber: '2022CS1042',
          registrationNumber: 'REG-2022-88410',
          degree: 'Bachelor of Technology',
          branch: 'Computer Science & Engineering',
          academicYear: '2022-2026',
          graduationYear: 2026,
          cgpa: 9.18,
        }],
      });
    assert.equal(duplicateValidation.status, 200);
    assert.equal(duplicateValidation.body.data.counts.duplicate, 1);

    // 2. Holder generates deep link share
    const shareRes = await request(app)
      .post(`/api/v1/holder/credentials/${cred.id}/share`)
      .set('Cookie', holderAuth.cookie)
      .set('X-CSRF-Token', holderAuth.csrfToken)
      .send({ sharingMethod: 'DEEP_LINK', expiresInMinutes: 60 });
    assert.equal(shareRes.status, 201);
    const shareToken = shareRes.body.data.shareToken;

    // 3. Verifier verifies via deep link -> VALID
    const verifyValid = await request(app)
      .post('/api/v1/verification/link')
      .set('Cookie', verifierAuth.cookie)
      .set('X-CSRF-Token', verifierAuth.csrfToken)
      .send({ token: shareToken });
    assert.equal(verifyValid.status, 200);
    assert.equal(verifyValid.body.data.verificationStatus, 'VALID');
    assert.equal(verifyValid.body.data.signatureStatus, 'VALID');
    assert.equal(verifyValid.body.data.integrityStatus, 'VALID');

    // 4. Issuer revokes credential
    const revokeRes = await request(app)
      .post(`/api/v1/credentials/${cred.id}/revoke`)
      .set('Cookie', issuerAuth.cookie)
      .set('X-CSRF-Token', issuerAuth.csrfToken)
      .send({ reason: 'Test revocation' });
    assert.equal(revokeRes.status, 200);

    // 5. Verifier re-verifies -> INVALID_REVOKED + automatically logged in failed_verification_logs
    const verifyRevoked = await request(app)
      .post('/api/v1/verification/link')
      .set('Cookie', verifierAuth.cookie)
      .set('X-CSRF-Token', verifierAuth.csrfToken)
      .send({ token: shareToken });
    assert.equal(verifyRevoked.status, 200);
    assert.equal(verifyRevoked.body.data.verificationStatus, 'INVALID_REVOKED');
    assert.equal(verifyRevoked.body.data.revocationStatus, 'REVOKED');

    // 6. Admin checks failed verification logs
    const failedLogsRes = await request(app)
      .get('/api/v1/logs/failed-verifications')
      .set('Cookie', adminAuth.cookie);
    assert.equal(failedLogsRes.status, 200);
    assert.ok(failedLogsRes.body.data.total >= 1);

    // 7. Holder downloads PDF certificate, Verifier is blocked (403)
    const pdfRes = await request(app)
      .get(`/api/v1/credentials/${cred.id}/download`)
      .set('Cookie', holderAuth.cookie);
    assert.equal(pdfRes.status, 200);
    assert.ok(pdfRes.headers['content-type'].includes('application/pdf'));
    assert.equal(pdfRes.body.subarray(0, 4).toString(), '%PDF');

    const verifierPdfBlocked = await request(app)
      .get(`/api/v1/credentials/${cred.id}/download`)
      .set('Cookie', verifierAuth.cookie);
    assert.equal(verifierPdfBlocked.status, 403);

    // 8. Tampered claims trigger INVALID_TAMPERED
    const tamperedVerify = await request(app)
      .post('/api/v1/verification/presentation')
      .set('Cookie', verifierAuth.cookie)
      .set('X-CSRF-Token', verifierAuth.csrfToken)
      .send({
        credentialIdentifier: cred.credential_identifier,
        claimsOverride: { ...cred.credential_claims, cgpa: '10.00' },
      });
    assert.equal(tamperedVerify.status, 200);
    assert.equal(tamperedVerify.body.data.verificationStatus, 'INVALID_TAMPERED');
    assert.equal(tamperedVerify.body.data.integrityStatus, 'INVALID');

    // 9. Verifier permanently deletes their verification history entry
    const verLogId = mockPool.state.verificationLogs.find((v) => v.verifier_id === verifierAuth.user.id).id;
    const delVerRes = await request(app)
      .delete(`/api/v1/verification/history/${verLogId}`)
      .set('Cookie', verifierAuth.cookie)
      .set('X-CSRF-Token', verifierAuth.csrfToken);
    assert.equal(delVerRes.status, 200);
    assert.equal(mockPool.state.verificationLogs.some((v) => v.id === verLogId), false);

    // 10. Holder permanently deletes their credential
    const delCredHolderRes = await request(app)
      .delete(`/api/v1/holder/credentials/${cred.id}`)
      .set('Cookie', holderAuth.cookie)
      .set('X-CSRF-Token', holderAuth.csrfToken);
    assert.equal(delCredHolderRes.status, 200);
    assert.equal(mockPool.state.credentials.some((c) => c.id === cred.id), false);

    // 11. Issuer can re-issue same credential after permanent deletion and then permanently delete template
    const reIssueRes = await request(app)
      .post('/api/v1/credentials/issue')
      .set('Cookie', issuerAuth.cookie)
      .set('X-CSRF-Token', issuerAuth.csrfToken)
      .send({
        templateId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        holderId: '10000000-0000-4000-8000-000000000003',
        studentName: 'Aarav Patel',
        rollNumber: '2022CS1042',
        registrationNumber: 'REG-2022-88410',
        degree: 'Bachelor of Technology',
        branch: 'Computer Science & Engineering',
        academicYear: '2022-2026',
        graduationYear: 2026,
        cgpa: 9.25,
      });
    assert.equal(reIssueRes.status, 201);

    const delTplRes = await request(app)
      .delete('/api/v1/templates/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')
      .set('Cookie', issuerAuth.cookie)
      .set('X-CSRF-Token', issuerAuth.csrfToken);
    assert.equal(delTplRes.status, 200);
    assert.equal(mockPool.state.templates.length, 0);
  });
});
