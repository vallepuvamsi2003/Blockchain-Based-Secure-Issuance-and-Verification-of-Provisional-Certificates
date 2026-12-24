const { query, withTransaction } = require('../config/db');

async function recordVerificationAttempt({
  credentialId = null,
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
}) {
  return withTransaction(async (client) => {
    const vRes = await client.query(
      `INSERT INTO verification_logs (
        credential_id, verifier_id, verification_method, verification_status,
        signature_status, integrity_status, expiration_status, revocation_status, failure_reason
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *`,
      [
        credentialId,
        verifierId,
        verificationMethod,
        verificationStatus,
        signatureStatus,
        integrityStatus,
        expirationStatus,
        revocationStatus,
        failureReason,
      ]
    );
    const verificationLog = vRes.rows[0];

    let failedLog = null;
    if (verificationStatus !== 'VALID' && failureCategory) {
      const fRes = await client.query(
        `INSERT INTO failed_verification_logs (
          verification_log_id, credential_id, verifier_id, failure_reason, failure_category, diagnostic_info
        ) VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *`,
        [
          verificationLog.id,
          credentialId,
          verifierId,
          failureReason || verificationStatus,
          failureCategory,
          JSON.stringify(diagnosticInfo),
        ]
      );
      failedLog = fRes.rows[0];
    }

    return { verificationLog, failedLog };
  });
}

async function listVerificationLogs({ verifierId = null, isAdminView = false, status = '', method = '', search = '', page = 1, limit = 15 }) {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (verifierId) {
    conditions.push(`vl.verifier_id = $${idx}`);
    conditions.push('vl.hidden_by_verifier_at IS NULL');
    params.push(verifierId);
    idx += 1;
  }
  if (isAdminView) {
    conditions.push('vl.admin_deleted_at IS NULL');
  }
  if (status) {
    conditions.push(`vl.verification_status = $${idx}`);
    params.push(status);
    idx += 1;
  }
  if (method) {
    conditions.push(`vl.verification_method = $${idx}`);
    params.push(method);
    idx += 1;
  }
  if (search) {
    conditions.push(`(COALESCE(c.credential_identifier, '') ILIKE $${idx} OR COALESCE(u.full_name, '') ILIKE $${idx} OR COALESCE(vl.failure_reason, '') ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx += 1;
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total
     FROM verification_logs vl
     LEFT JOIN credentials c ON c.id = vl.credential_id
     LEFT JOIN users u ON u.id = vl.verifier_id
     ${whereClause}`,
    params
  );

  const rowsRes = await query(
    `SELECT vl.*, c.credential_identifier,
            c.credential_claims->>'studentName' AS student_name,
            c.credential_claims->>'degree' AS degree,
            u.full_name AS verifier_name, u.email AS verifier_email
     FROM verification_logs vl
     LEFT JOIN credentials c ON c.id = vl.credential_id
     LEFT JOIN users u ON u.id = vl.verifier_id
     ${whereClause}
     ORDER BY vl.verified_at DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, limit, offset]
  );

  return {
    items: rowsRes.rows,
    total: countRes.rows[0]?.total || 0,
    page,
    limit,
  };
}

async function findVerificationById(id) {
  const res = await query(
    `SELECT vl.*, c.credential_identifier, c.issuer_did, c.schema_reference, c.credential_definition_reference,
            c.issued_at, c.expires_at, c.credential_claims, c.credential_status,
            i.institution_name,
            u.full_name AS verifier_name, u.email AS verifier_email
     FROM verification_logs vl
     LEFT JOIN credentials c ON c.id = vl.credential_id
     LEFT JOIN institutions i ON i.id = c.institution_id
     LEFT JOIN users u ON u.id = vl.verifier_id
     WHERE vl.id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function deleteVerificationForAdmin(id) {
  const hardRes = await query(
    `DELETE FROM verification_logs WHERE id = $1 RETURNING id`,
    [id]
  );
  if (hardRes.rows.length === 0) return null;
  return { ...hardRes.rows[0], deletedMode: 'HARD' };
}

async function hideFailedVerificationLog(id, userId) {
  const existsRes = await query(`SELECT id FROM failed_verification_logs WHERE id = $1`, [id]);
  if (existsRes.rows.length === 0) return null;
  await query(
    `INSERT INTO hidden_log_records (log_type, record_id, hidden_by)
     VALUES ('FAILED_VERIFICATION_LOG', $1, $2)
     ON CONFLICT (log_type, record_id) DO NOTHING`,
    [id, userId || null]
  );
  return { id };
}

async function listFailedVerifications({
  search = '',
  failureCategory = '',
  verificationMethod = '',
  fromDate = '',
  toDate = '',
  page = 1,
  limit = 15,
}) {
  const conditions = [
    `NOT EXISTS (SELECT 1 FROM hidden_log_records hlr WHERE hlr.log_type = 'FAILED_VERIFICATION_LOG' AND hlr.record_id = fvl.id)`,
  ];
  const params = [];
  let idx = 1;

  if (search) {
    conditions.push(
      `(COALESCE(c.credential_identifier, '') ILIKE $${idx} OR fvl.failure_reason ILIKE $${idx} OR fvl.correlation_id::text ILIKE $${idx} OR COALESCE(u.full_name, '') ILIKE $${idx})`
    );
    params.push(`%${search}%`);
    idx += 1;
  }
  if (failureCategory) {
    conditions.push(`fvl.failure_category = $${idx}`);
    params.push(failureCategory);
    idx += 1;
  }
  if (verificationMethod) {
    conditions.push(`vl.verification_method = $${idx}`);
    params.push(verificationMethod);
    idx += 1;
  }
  if (fromDate) {
    conditions.push(`fvl.created_at >= $${idx}::timestamptz`);
    params.push(fromDate);
    idx += 1;
  }
  if (toDate) {
    conditions.push(`fvl.created_at <= $${idx}::timestamptz`);
    params.push(toDate);
    idx += 1;
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total
     FROM failed_verification_logs fvl
     LEFT JOIN verification_logs vl ON vl.id = fvl.verification_log_id
     LEFT JOIN credentials c ON c.id = fvl.credential_id
     LEFT JOIN users u ON u.id = fvl.verifier_id
     ${whereClause}`,
    params
  );

  const rowsRes = await query(
    `SELECT fvl.*, vl.verification_method, vl.verification_status,
            c.credential_identifier,
            u.full_name AS verifier_name, u.email AS verifier_email
     FROM failed_verification_logs fvl
     LEFT JOIN verification_logs vl ON vl.id = fvl.verification_log_id
     LEFT JOIN credentials c ON c.id = fvl.credential_id
     LEFT JOIN users u ON u.id = fvl.verifier_id
     ${whereClause}
     ORDER BY fvl.created_at DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, limit, offset]
  );

  const repeatedRes = await query(
    `SELECT COALESCE(c.credential_identifier, 'UNRESOLVED') AS credential_identifier,
            COUNT(*)::int AS attempt_count
     FROM failed_verification_logs fvl
     LEFT JOIN credentials c ON c.id = fvl.credential_id
     WHERE fvl.created_at >= (NOW() AT TIME ZONE 'UTC') - INTERVAL '7 days'
       AND NOT EXISTS (
         SELECT 1 FROM hidden_log_records hlr
         WHERE hlr.log_type = 'FAILED_VERIFICATION_LOG' AND hlr.record_id = fvl.id
       )
     GROUP BY COALESCE(c.credential_identifier, 'UNRESOLVED')
     HAVING COUNT(*) >= 2
     ORDER BY attempt_count DESC
     LIMIT 5`
  );

  return {
    items: rowsRes.rows,
    total: countRes.rows[0]?.total || 0,
    repeatedFailures: repeatedRes.rows,
    page,
    limit,
  };
}

async function findFailedVerificationById(id) {
  const res = await query(
    `SELECT fvl.*, vl.verification_method, vl.verification_status,
            vl.signature_status, vl.integrity_status, vl.expiration_status, vl.revocation_status,
            c.credential_identifier,
            u.full_name AS verifier_name, u.email AS verifier_email
     FROM failed_verification_logs fvl
     LEFT JOIN verification_logs vl ON vl.id = fvl.verification_log_id
     LEFT JOIN credentials c ON c.id = fvl.credential_id
     LEFT JOIN users u ON u.id = fvl.verifier_id
     WHERE fvl.id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function createIdsVerificationRequest({
  credentialId,
  verifierId,
  proofRecordId,
  shortUrl,
  expiresAt,
}) {
  const res = await query(
    `INSERT INTO ids_verification_requests (
       credential_id, verifier_id, proof_record_id, short_url, expires_at
     ) VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [credentialId || null, verifierId, proofRecordId, shortUrl, expiresAt]
  );
  return res.rows[0];
}

async function findIdsVerificationRequest(id) {
  const res = await query(
    `SELECT r.*, c.credential_identifier
     FROM ids_verification_requests r
     LEFT JOIN credentials c ON c.id = r.credential_id
     WHERE r.id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function updateIdsVerificationRequestStatus(id, requestStatus) {
  const res = await query(
    `UPDATE ids_verification_requests
     SET request_status = $2, updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1 AND verification_log_id IS NULL
     RETURNING *`,
    [id, requestStatus]
  );
  return res.rows[0] || null;
}

async function finalizeIdsVerificationRequest({
  id,
  requestStatus,
  verified,
  issuerTrusted,
  verificationStatus,
  signatureStatus,
  integrityStatus,
  expirationStatus,
  revocationStatus,
  failureReason,
  failureCategory,
}) {
  return withTransaction(async (client) => {
    const requestRes = await client.query(
      `SELECT r.*, c.credential_identifier
       FROM ids_verification_requests r
       LEFT JOIN credentials c ON c.id = r.credential_id
       WHERE r.id = $1
       FOR UPDATE OF r`,
      [id]
    );
    const request = requestRes.rows[0];
    if (!request) return null;
    if (request.verification_log_id) {
      return { request, verificationId: request.verification_log_id, alreadyFinalized: true };
    }

    await client.query(
      `UPDATE ids_verification_requests
       SET request_status = $2, verified = $3, issuer_trusted = $4,
           verification_status = $5, integrity_status = $6, expiration_status = $7,
           revocation_status = $8, failure_reason = $9,
           updated_at = (NOW() AT TIME ZONE 'UTC')
       WHERE id = $1`,
      [
        id,
        requestStatus,
        verified,
        issuerTrusted,
        verificationStatus,
        integrityStatus,
        expirationStatus,
        revocationStatus,
        failureReason,
      ]
    );

    const logRes = await client.query(
      `INSERT INTO verification_logs (
        credential_id, verifier_id, verification_method, verification_status,
        signature_status, integrity_status, expiration_status, revocation_status, failure_reason
      ) VALUES ($1, $2, 'PRESENTATION', $3, $4, $5, $6, $7, $8)
      RETURNING id`,
      [
        request.credential_id,
        request.verifier_id,
        verificationStatus,
        signatureStatus,
        integrityStatus,
        expirationStatus,
        revocationStatus,
        failureReason,
      ]
    );
    const verificationId = logRes.rows[0].id;

    if (failureCategory) {
      await client.query(
        `INSERT INTO failed_verification_logs (
          verification_log_id, credential_id, verifier_id, failure_reason, failure_category, diagnostic_info
        ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          verificationId,
          request.credential_id,
          request.verifier_id,
          failureReason,
          failureCategory,
          JSON.stringify({ externalProofRecordId: request.proof_record_id }),
        ]
      );
    }

    await client.query(
      `UPDATE ids_verification_requests
       SET verification_log_id = $2
       WHERE id = $1`,
      [id, verificationId]
    );
    return {
      request: {
        ...request,
        request_status: requestStatus,
        verified,
        issuer_trusted: issuerTrusted,
        verification_status: verificationStatus,
        integrity_status: integrityStatus,
        expiration_status: expirationStatus,
        revocation_status: revocationStatus,
        failure_reason: failureReason,
      },
      verificationId,
      verificationStatus,
      alreadyFinalized: false,
    };
  });
}

async function deleteVerificationForVerifier(id, verifierId) {
  const hardRes = await query(
    `DELETE FROM verification_logs
     WHERE id = $1 AND verifier_id = $2
     RETURNING id`,
    [id, verifierId]
  );
  if (hardRes.rows.length === 0) return null;
  return { ...hardRes.rows[0], deletedMode: 'HARD' };
}

module.exports = {
  recordVerificationAttempt,
  listVerificationLogs,
  findVerificationById,
  deleteVerificationForVerifier,
  deleteVerificationForAdmin,
  hideFailedVerificationLog,
  listFailedVerifications,
  findFailedVerificationById,
  createIdsVerificationRequest,
  findIdsVerificationRequest,
  updateIdsVerificationRequestStatus,
  finalizeIdsVerificationRequest,
};
