const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/certverify_test';
process.env.SESSION_SECRET = 'test_session_secret_32_characters_long_key';
process.env.CREDENTIAL_INTEGRATION_MODE = 'development_mock';
process.env.FRONTEND_URL = 'http://localhost:5173';

const db = require('../src/config/db');
const idsService = require('../src/services/blockchain/idsService');
const { hashPassword, hashCredentialClaims } = require('../src/utils/crypto');

const TEST_PASSWORD = 'TestPassword123!';
const TEST_PASSWORD_HASH = hashPassword(TEST_PASSWORD);

async function createVerificationRequestMockPool() {
  const issuedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
  const issuerDid = 'did:indy:bcovrin:test:DevIssuerNIT001Did987654321';
  const holderDid = 'did:indy:bcovrin:test:DevHolderDid000000000003';
  const baseClaims = {
    studentName: 'Vamsi Student',
    rollNumber: '22X51A0501',
    registrationNumber: 'REG-2022-0501',
    degree: 'B.Tech',
    branch: 'CSE-AIML',
    academicYear: '2022-2026',
    graduationYear: 2026,
    cgpa: '9.00',
    institutionName: 'Narayana Engineering College',
    holderDid,
  };
  const issuedProof = await idsService.issueCredential({
    credentialIdentifier: 'CERT-2026-4E9263E0',
    issuerDid,
    holderDid,
    claims: baseClaims,
    expiresAt,
  });
  const credentialClaims = {
    ...baseClaims,
    _digitalProof: issuedProof.digitalProof,
  };
  const credentialHash = hashCredentialClaims({
    ...credentialClaims,
    credentialIdentifier: 'CERT-2026-4E9263E0',
    issuerDid,
    holderDid,
    schemaReference: issuedProof.schemaReference,
    credentialDefinitionReference: issuedProof.credentialDefinitionReference,
    issuedAt,
    expiresAt,
  });

  const state = {
    users: [
      {
        id: '10000000-0000-4000-8000-000000000003',
        full_name: 'Vamsi Student',
        email: 'vamsi@nec.edu',
        password_hash: TEST_PASSWORD_HASH,
        did: holderDid,
        role_id: '33333333-3333-4333-8333-333333333333',
        role_name: 'HOLDER',
        institution_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        account_status: 'ACTIVE',
        archived_at: null,
      },
      {
        id: '10000000-0000-4000-8000-000000000004',
        full_name: 'Priya Verifier',
        email: 'verifier@company.example',
        password_hash: TEST_PASSWORD_HASH,
        did: 'did:indy:bcovrin:test:DevVerifierDid0000000004',
        role_id: '44444444-4444-4444-8444-444444444444',
        role_name: 'VERIFIER',
        institution_id: null,
        account_status: 'ACTIVE',
        archived_at: null,
      },
      {
        id: '10000000-0000-4000-8000-000000000005',
        full_name: 'Other Verifier',
        email: 'other@company.example',
        password_hash: TEST_PASSWORD_HASH,
        did: 'did:indy:bcovrin:test:DevVerifierDid0000000005',
        role_id: '44444444-4444-4444-8444-444444444444',
        role_name: 'VERIFIER',
        institution_id: null,
        account_status: 'ACTIVE',
        archived_at: null,
      },
    ],
    sessions: [],
    credentials: [
      {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        credential_identifier: 'CERT-2026-4E9263E0',
        issuer_did: issuerDid,
        holder_id: '10000000-0000-4000-8000-000000000003',
        holder_did: holderDid,
        holder_name: 'Vamsi Student',
        institution_name: 'Narayana Engineering College',
        schema_reference: issuedProof.schemaReference,
        credential_definition_reference: issuedProof.credentialDefinitionReference,
        credential_reference: issuedProof.credentialReference,
        credential_hash: credentialHash,
        credential_claims: credentialClaims,
        credential_status: 'DELIVERED',
        issued_at: issuedAt,
        expires_at: expiresAt,
      },
    ],
    verificationRequests: [],
    verificationLogs: [],
    notifications: [],
    auditLogs: [],
    blockchainRecords: [],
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
    if (sql.includes('UPDATE users SET last_login_at')) return { rows: [] };

    if (sql.includes('INSERT INTO sessions')) {
      const s = { id: nextUuid(), session_token_hash: params[0], user_id: params[1], csrf_token_hash: params[2], expires_at: params[3], revoked_at: null };
      state.sessions.push(s);
      return { rows: [s] };
    }
    if (sql.includes('FROM sessions s JOIN users u')) {
      const s = state.sessions.find((x) => x.session_token_hash === params[0] && !x.revoked_at);
      if (!s) return { rows: [] };
      const u = state.users.find((x) => x.id === s.user_id);
      return { rows: [{ session_id: s.id, user_id: u.id, csrf_token_hash: s.csrf_token_hash, expires_at: s.expires_at, full_name: u.full_name, email: u.email, did: u.did, role_id: u.role_id, role_name: u.role_name, institution_id: u.institution_id, account_status: u.account_status }] };
    }

    if (sql.includes("WHERE r.role_name = 'VERIFIER'")) {
      return {
        rows: state.users
          .filter((u) => u.role_name === 'VERIFIER' && u.account_status === 'ACTIVE')
          .map(({ id, full_name, email, did }) => ({ id, full_name, email, did })),
      };
    }

    if (sql.includes('INSERT INTO verification_requests')) {
      const rec = {
        id: nextUuid(),
        holder_id: params[0],
        verifier_id: params[1],
        credential_id: params[2],
        credential_identifier: params[3],
        student_name: params[4],
        roll_number: params[5],
        registration_number: params[6],
        degree: params[7],
        branch: params[8],
        academic_year: params[9],
        graduation_year: params[10],
        cgpa: params[11],
        institution_name: params[12],
        issue_date: params[13],
        notes: params[14],
        status: 'PENDING',
        reviewer_notes: '',
        reviewed_at: null,
        verified_credential_identifier: null,
        verified_at: null,
        verification_status: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      state.verificationRequests.push(rec);
      return { rows: [rec] };
    }

    if (sql.includes('FROM verification_requests vr') && sql.includes('WHERE vr.id = $1')) {
      const rec = state.verificationRequests.find((r) => r.id === params[0]);
      if (!rec) return { rows: [] };
      const h = state.users.find((u) => u.id === rec.holder_id);
      const v = state.users.find((u) => u.id === rec.verifier_id);
      return { rows: [{ ...rec, holder_full_name: h?.full_name, holder_email: h?.email, verifier_name: v?.full_name, verifier_email: v?.email }] };
    }

    if (sql.includes('FROM verification_requests vr') && sql.includes('WHERE vr.holder_id = $1')) {
      return {
        rows: state.verificationRequests
          .filter((r) => r.holder_id === params[0])
          .map((r) => {
            const v = state.users.find((u) => u.id === r.verifier_id);
            return { ...r, verifier_name: v?.full_name, verifier_email: v?.email };
          }),
      };
    }

    if (sql.includes('FROM verification_requests vr') && sql.includes('WHERE vr.verifier_id = $1')) {
      return {
        rows: state.verificationRequests
          .filter((r) => r.verifier_id === params[0] && (!params[1] || r.status === params[1]))
          .map((r) => {
            const h = state.users.find((u) => u.id === r.holder_id);
            return { ...r, holder_full_name: h?.full_name, holder_email: h?.email };
          }),
      };
    }

    if (sql.includes('UPDATE verification_requests SET status = $3')) {
      const rec = state.verificationRequests.find((r) => r.id === params[0] && r.verifier_id === params[1]);
      if (!rec) return { rows: [] };
      rec.status = params[2];
      rec.reviewer_notes = params[3];
      rec.reviewed_at = new Date().toISOString();
      return { rows: [rec] };
    }

    if (sql.includes('UPDATE verification_requests SET verified_credential_identifier = $3')) {
      const rec = state.verificationRequests.find((r) => r.id === params[0] && r.verifier_id === params[1]);
      if (!rec) return { rows: [] };
      rec.verified_credential_identifier = params[2];
      rec.verification_status = params[3];
      rec.verified_at = new Date().toISOString();
      return { rows: [rec] };
    }

    if (sql.includes('FROM credentials c') && sql.includes('WHERE c.credential_identifier = $1')) {
      const c = state.credentials.find((x) => x.credential_identifier === params[0]);
      return { rows: c ? [c] : [] };
    }

    if (sql.includes('FROM credentials c') && sql.includes('WHERE c.id = $1')) {
      const c = state.credentials.find((x) => x.id === params[0]);
      return { rows: c ? [c] : [] };
    }

    if (sql.includes('INSERT INTO notifications')) {
      const n = { id: nextUuid(), user_id: params[0], title: params[1], message: params[2], notification_type: params[3] };
      state.notifications.push(n);
      return { rows: [n] };
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      const a = { id: nextUuid(), user_id: params[0], action: params[1] };
      state.auditLogs.push(a);
      return { rows: [a] };
    }
    if (sql.includes('INSERT INTO blockchain_records')) {
      const b = { id: nextUuid(), credential_id: params[0], operation_type: params[1] };
      state.blockchainRecords.push(b);
      return { rows: [b] };
    }
    if (sql.includes('INSERT INTO verification_logs')) {
      const vl = { id: nextUuid(), credential_id: params[0], verifier_id: params[1], verification_method: params[2], verification_status: params[3], verified_at: new Date().toISOString() };
      state.verificationLogs.push(vl);
      return { rows: [vl] };
    }
    if (sql.includes('DELETE FROM verification_requests')) {
      const idx = state.verificationRequests.findIndex((r) => r.id === params[0] && r.holder_id === params[1]);
      if (idx === -1) return { rows: [] };
      const [removed] = state.verificationRequests.splice(idx, 1);
      return { rows: [{ id: removed.id }] };
    }

    return { rows: [] };
  }

  return { state, query: mockQuery, connect: async () => ({ query: mockQuery, release: () => {} }), end: async () => {} };
}

let app;
let mockPool;

async function loginAs(role, email) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: TEST_PASSWORD, intendedRole: role });
  assert.equal(res.status, 200);
  return { cookie: res.headers['set-cookie'], csrfToken: res.body.data.csrfToken, user: res.body.data.user };
}

describe('Student-to-Verifier Verification Request & QR Generation Flow', () => {
  before(async () => {
    mockPool = await createVerificationRequestMockPool();
    db.setPool(mockPool);
    app = require('../src/app');
  });

  it('student sends details -> verifier approves -> verifier verifies with credential ID -> QR generated from student details', async () => {
    const student = await loginAs('HOLDER', 'vamsi@nec.edu');
    const verifier = await loginAs('VERIFIER', 'verifier@company.example');
    const otherVerifier = await loginAs('VERIFIER', 'other@company.example');

    // 1. Student lists active verifiers
    const verifiersRes = await request(app).get('/api/v1/holder/verifiers').set('Cookie', student.cookie);
    assert.equal(verifiersRes.status, 200);
    assert.equal(verifiersRes.body.data.items.length, 2);

    // 2. Student submits verification request with certificate details
    const createRes = await request(app)
      .post('/api/v1/holder/verification-requests')
      .set('Cookie', student.cookie)
      .set('X-CSRF-Token', student.csrfToken)
      .send({
        verifierId: verifier.user.id,
        studentName: 'Vamsi Student',
        rollNumber: '22X51A0501',
        registrationNumber: 'REG-2022-0501',
        degree: 'B.Tech',
        branch: 'CSE-AIML',
        academicYear: '2022-2026',
        graduationYear: 2026,
        cgpa: 9.0,
        institutionName: 'Narayana Engineering College',
        notes: 'Please verify my provisional certificate.',
      });
    assert.equal(createRes.status, 201);
    const reqId = createRes.body.data.request.id;
    assert.equal(createRes.body.data.request.status, 'PENDING');

    // 3. Another verifier cannot approve or verify someone else's request
    const forbiddenApprove = await request(app)
      .patch(`/api/v1/verification/requests/${reqId}/approve`)
      .set('Cookie', otherVerifier.cookie)
      .set('X-CSRF-Token', otherVerifier.csrfToken)
      .send({});
    assert.equal(forbiddenApprove.status, 403);

    // 4. Cannot verify & generate QR before approval
    const beforeApproveVerify = await request(app)
      .post(`/api/v1/verification/requests/${reqId}/verify-and-qr`)
      .set('Cookie', verifier.cookie)
      .set('X-CSRF-Token', verifier.csrfToken)
      .send({ credentialIdentifier: 'CERT-2026-4E9263E0' });
    assert.equal(beforeApproveVerify.status, 400);

    // 5. Verifier lists requests and approves it
    const listRes = await request(app).get('/api/v1/verification/requests').set('Cookie', verifier.cookie);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.items.length, 1);

    const approveRes = await request(app)
      .patch(`/api/v1/verification/requests/${reqId}/approve`)
      .set('Cookie', verifier.cookie)
      .set('X-CSRF-Token', verifier.csrfToken)
      .send({ reviewerNotes: 'Approved for verification' });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.data.request.status, 'APPROVED');

    // 6. Verifier enters credential ID -> verified & QR generated from student details
    const verifyRes = await request(app)
      .post(`/api/v1/verification/requests/${reqId}/verify-and-qr`)
      .set('Cookie', verifier.cookie)
      .set('X-CSRF-Token', verifier.csrfToken)
      .send({ credentialIdentifier: 'CERT-2026-4E9263E0' });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.verification.verificationStatus, 'VALID');
    assert.ok(verifyRes.body.data.qrDataUrl.startsWith('data:image/png;base64,'));
    assert.equal(verifyRes.body.data.qrPayload.studentName, 'Vamsi Student');
    assert.equal(verifyRes.body.data.qrPayload.rollNumber, '22X51A0501');
    assert.equal(verifyRes.body.data.qrPayload.credentialIdentifier, 'CERT-2026-4E9263E0');
    assert.equal(verifyRes.body.data.request.verified_credential_identifier, 'CERT-2026-4E9263E0');

    // 7. Student sees approved & verified status in their history
    const studentReqs = await request(app).get('/api/v1/holder/verification-requests').set('Cookie', student.cookie);
    assert.equal(studentReqs.status, 200);
    assert.equal(studentReqs.body.data.items[0].status, 'APPROVED');
    assert.equal(studentReqs.body.data.items[0].verification_status, 'VALID');
  });
});
