const { query } = require('../config/db');

async function createVerificationRequest({
  holderId,
  verifierId,
  credentialId = null,
  credentialIdentifier = null,
  studentName,
  rollNumber,
  registrationNumber = '',
  degree,
  branch,
  academicYear = '',
  graduationYear = null,
  cgpa = null,
  institutionName = '',
  issueDate = null,
  notes = '',
}) {
  const res = await query(
    `INSERT INTO verification_requests (
      holder_id, verifier_id, credential_id, credential_identifier,
      student_name, roll_number, registration_number, degree, branch,
      academic_year, graduation_year, cgpa, institution_name, issue_date, notes
    ) VALUES (
      $1, $2, $3, $4,
      $5, $6, $7, $8, $9,
      $10, $11, $12, $13, $14, $15
    )
    RETURNING *`,
    [
      holderId,
      verifierId,
      credentialId || null,
      credentialIdentifier || null,
      studentName,
      rollNumber,
      registrationNumber || '',
      degree,
      branch,
      academicYear || '',
      graduationYear ?? null,
      cgpa ?? null,
      institutionName || '',
      issueDate || null,
      notes || '',
    ]
  );
  return res.rows[0];
}

async function findById(id) {
  const res = await query(
    `SELECT vr.*,
            u_h.full_name AS holder_full_name, u_h.email AS holder_email, u_h.did AS holder_did,
            u_v.full_name AS verifier_name, u_v.email AS verifier_email, u_v.did AS verifier_did
     FROM verification_requests vr
     JOIN users u_h ON u_h.id = vr.holder_id
     JOIN users u_v ON u_v.id = vr.verifier_id
     WHERE vr.id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function listByHolder(holderId) {
  const res = await query(
    `SELECT vr.*,
            u_v.full_name AS verifier_name, u_v.email AS verifier_email
     FROM verification_requests vr
     JOIN users u_v ON u_v.id = vr.verifier_id
     WHERE vr.holder_id = $1
     ORDER BY vr.created_at DESC`,
    [holderId]
  );
  return res.rows;
}

async function listByVerifier(verifierId, status = '') {
  const conditions = ['vr.verifier_id = $1'];
  const params = [verifierId];
  if (status && ['PENDING', 'APPROVED', 'REJECTED'].includes(status.toUpperCase())) {
    conditions.push(`vr.status = $2`);
    params.push(status.toUpperCase());
  }
  const res = await query(
    `SELECT vr.*,
            u_h.full_name AS holder_full_name, u_h.email AS holder_email, u_h.did AS holder_did
     FROM verification_requests vr
     JOIN users u_h ON u_h.id = vr.holder_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY CASE WHEN vr.status = 'PENDING' THEN 0 WHEN vr.status = 'APPROVED' THEN 1 ELSE 2 END,
              vr.created_at DESC`,
    params
  );
  return res.rows;
}

async function updateStatus(id, verifierId, status, reviewerNotes = '') {
  const res = await query(
    `UPDATE verification_requests
     SET status = $3,
         reviewer_notes = COALESCE($4, reviewer_notes),
         reviewed_at = (NOW() AT TIME ZONE 'UTC'),
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1 AND verifier_id = $2
     RETURNING *`,
    [id, verifierId, status, reviewerNotes || '']
  );
  return res.rows[0] || null;
}

async function recordVerificationResult(id, verifierId, { verifiedCredentialIdentifier, verificationStatus }) {
  const res = await query(
    `UPDATE verification_requests
     SET verified_credential_identifier = $3,
         verification_status = $4,
         verified_at = (NOW() AT TIME ZONE 'UTC'),
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1 AND verifier_id = $2
     RETURNING *`,
    [id, verifierId, verifiedCredentialIdentifier, verificationStatus]
  );
  return res.rows[0] || null;
}

async function deleteByHolder(id, holderId) {
  const res = await query(
    `DELETE FROM verification_requests
     WHERE id = $1 AND holder_id = $2
     RETURNING id`,
    [id, holderId]
  );
  return res.rows[0] || null;
}

async function listActiveVerifiers() {
  const res = await query(
    `SELECT u.id, u.full_name, u.email, u.did
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE r.role_name = 'VERIFIER'
       AND u.account_status = 'ACTIVE'
       AND u.archived_at IS NULL
     ORDER BY u.full_name ASC`
  );
  return res.rows;
}

module.exports = {
  createVerificationRequest,
  findById,
  listByHolder,
  listByVerifier,
  updateStatus,
  recordVerificationResult,
  deleteByHolder,
  listActiveVerifiers,
};
