const { query } = require('../config/db');

async function getAdminDashboardData(rangeDays = 30) {
  const days = [7, 30, 90].includes(Number(rangeDays)) ? Number(rangeDays) : 30;

  const [statsRes, activityRes, issuanceRes, failureDistRes, recentCertsRes] = await Promise.all([
    query(`
      SELECT
        (SELECT COUNT(*)::int FROM credentials WHERE deleted_at IS NULL) AS total_certificates,
        (SELECT COUNT(*)::int FROM verification_logs WHERE verification_status = 'VALID' AND admin_deleted_at IS NULL) AS verified_certificates,
        (SELECT COUNT(*)::int FROM failed_verification_logs fvl WHERE NOT EXISTS (SELECT 1 FROM hidden_log_records hlr WHERE hlr.log_type = 'FAILED_VERIFICATION_LOG' AND hlr.record_id = fvl.id)) AS failed_verifications,
        (SELECT COUNT(*)::int FROM users WHERE archived_at IS NULL) AS total_users
    `),
    query(
      `SELECT TO_CHAR(d::date, 'YYYY-MM-DD') AS day,
              COUNT(vl.id) FILTER (WHERE vl.verification_status = 'VALID')::int AS valid_count,
              COUNT(vl.id) FILTER (WHERE vl.verification_status <> 'VALID')::int AS failed_count
       FROM generate_series(
         (NOW() AT TIME ZONE 'UTC')::date - ($1::int - 1) * INTERVAL '1 day',
         (NOW() AT TIME ZONE 'UTC')::date,
         INTERVAL '1 day'
       ) AS d
       LEFT JOIN verification_logs vl
         ON vl.verified_at::date = d::date
       GROUP BY d::date
       ORDER BY d::date ASC`,
      [days]
    ),
    query(
      `SELECT TO_CHAR(d::date, 'YYYY-MM-DD') AS day,
              COUNT(c.id)::int AS issued_count
       FROM generate_series(
         (NOW() AT TIME ZONE 'UTC')::date - ($1::int - 1) * INTERVAL '1 day',
         (NOW() AT TIME ZONE 'UTC')::date,
         INTERVAL '1 day'
       ) AS d
       LEFT JOIN credentials c
         ON c.created_at::date = d::date
       GROUP BY d::date
       ORDER BY d::date ASC`,
      [days]
    ),
    query(
      `SELECT failure_category, COUNT(*)::int AS count
       FROM failed_verification_logs
       WHERE created_at >= (NOW() AT TIME ZONE 'UTC') - ($1::int * INTERVAL '1 day')
       GROUP BY failure_category
       ORDER BY count DESC`,
      [days]
    ),
    query(
      `SELECT c.id, c.credential_identifier, c.issued_at, c.credential_status, c.delivery_status,
              c.credential_claims->>'studentName' AS student_name,
              c.credential_claims->>'degree' AS degree,
              c.credential_claims->>'branch' AS branch,
              COALESCE(u_issuer.full_name, 'Deleted User') AS issuer_name
       FROM credentials c
       LEFT JOIN users u_issuer ON u_issuer.id = c.issuer_id
       WHERE c.deleted_at IS NULL
       ORDER BY c.created_at DESC
       LIMIT 8`
    ),
  ]);

  return {
    stats: statsRes.rows[0],
    rangeDays: days,
    verificationActivity: activityRes.rows,
    issuanceTrend: issuanceRes.rows,
    failureDistribution: failureDistRes.rows,
    recentCertificates: recentCertsRes.rows,
  };
}

async function getIssuerDashboardData(issuerId) {
  const [statsRes, templatesRes, recentIssuedRes, trendRes] = await Promise.all([
    query(
      `SELECT
        COUNT(*)::int AS total_issued,
        COUNT(*) FILTER (WHERE credential_status IN ('ISSUED', 'DELIVERED'))::int AS active_credentials,
        COUNT(*) FILTER (WHERE delivery_status = 'PENDING')::int AS pending_delivery,
        COUNT(*) FILTER (WHERE credential_status IN ('EXPIRED', 'REVOKED'))::int AS expired_or_revoked
       FROM credentials
       WHERE issuer_id = $1 AND deleted_at IS NULL`,
      [issuerId]
    ),
    query(
      `SELECT id, template_name, version, status, updated_at
       FROM certificate_templates
       WHERE created_by = $1 AND status <> 'ARCHIVED' AND deleted_at IS NULL
       ORDER BY updated_at DESC
       LIMIT 5`,
      [issuerId]
    ),
    query(
      `SELECT c.id, c.credential_identifier, c.issued_at, c.expires_at, c.credential_status, c.delivery_status,
              c.credential_claims->>'studentName' AS student_name,
              c.credential_claims->>'rollNumber' AS roll_number,
              c.credential_claims->>'degree' AS degree,
              COALESCE(ct.template_name, c.template_snapshot->>'certificateTitle', 'Deleted Template') AS template_name
       FROM credentials c
       LEFT JOIN certificate_templates ct ON ct.id = c.template_id
       WHERE c.issuer_id = $1 AND c.deleted_at IS NULL
       ORDER BY c.created_at DESC
       LIMIT 8`,
      [issuerId]
    ),
    query(
      `SELECT TO_CHAR(d::date, 'YYYY-MM-DD') AS day,
              COUNT(c.id)::int AS issued_count
       FROM generate_series(
         (NOW() AT TIME ZONE 'UTC')::date - INTERVAL '13 days',
         (NOW() AT TIME ZONE 'UTC')::date,
         INTERVAL '1 day'
       ) AS d
       LEFT JOIN credentials c
         ON c.created_at::date = d::date AND c.issuer_id = $1
       GROUP BY d::date
       ORDER BY d::date ASC`,
      [issuerId]
    ),
  ]);

  return {
    stats: statsRes.rows[0],
    recentTemplates: templatesRes.rows,
    recentCertificates: recentIssuedRes.rows,
    issuanceTrend: trendRes.rows,
  };
}

async function getHolderDashboardData(holderId) {
  const [statsRes, certsRes, sharesRes] = await Promise.all([
    query(
      `SELECT
        (SELECT COUNT(*)::int FROM credentials WHERE holder_id = $1 AND deleted_at IS NULL AND holder_deleted_at IS NULL) AS total_certificates,
        (SELECT COUNT(*)::int FROM credentials WHERE holder_id = $1 AND deleted_at IS NULL AND holder_deleted_at IS NULL AND credential_status IN ('ISSUED', 'DELIVERED') AND (expires_at IS NULL OR expires_at > (NOW() AT TIME ZONE 'UTC'))) AS active_certificates,
        (SELECT COUNT(*)::int FROM credentials WHERE holder_id = $1 AND deleted_at IS NULL AND holder_deleted_at IS NULL AND (credential_status = 'EXPIRED' OR (expires_at IS NOT NULL AND expires_at <= (NOW() AT TIME ZONE 'UTC')))) AS expired_certificates,
        (SELECT COUNT(*)::int FROM verification_requests WHERE holder_id = $1) AS verification_requests,
        (SELECT COUNT(*)::int FROM verification_requests WHERE holder_id = $1 AND status = 'PENDING') AS pending_requests`,
      [holderId]
    ),
    query(
      `SELECT c.id, c.credential_identifier, c.issued_at, c.expires_at, c.credential_status, c.delivery_status,
              c.ids_offer_short_url, c.ids_offer_status,
              c.credential_claims, c.template_snapshot, i.institution_name,
              COALESCE(ct.template_name, c.template_snapshot->>'certificateTitle', 'Deleted Template') AS template_name
       FROM credentials c
       JOIN institutions i ON i.id = c.institution_id
       LEFT JOIN certificate_templates ct ON ct.id = c.template_id
       WHERE c.holder_id = $1 AND c.deleted_at IS NULL AND c.holder_deleted_at IS NULL
       ORDER BY c.created_at DESC`,
      [holderId]
    ),
    query(
      `SELECT cs.*, c.credential_identifier
       FROM credential_shares cs
       JOIN credentials c ON c.id = cs.credential_id
       WHERE cs.holder_id = $1
       ORDER BY cs.created_at DESC
       LIMIT 6`,
      [holderId]
    ),
  ]);

  return {
    stats: statsRes.rows[0],
    certificates: certsRes.rows,
    recentShares: sharesRes.rows,
  };
}

async function getVerifierDashboardData(verifierId) {
  const [statsRes, historyRes, reqStatsRes] = await Promise.all([
    query(
      `SELECT
        COUNT(*)::int AS total_verifications,
        COUNT(*) FILTER (WHERE verification_status = 'VALID')::int AS valid_certificates,
        COUNT(*) FILTER (WHERE verification_status LIKE 'INVALID_%')::int AS invalid_certificates,
        COUNT(*) FILTER (WHERE verification_status = 'VERIFICATION_UNAVAILABLE')::int AS unavailable_verifications
       FROM verification_logs
       WHERE verifier_id = $1 AND hidden_by_verifier_at IS NULL`,
      [verifierId]
    ),
    query(
      `SELECT vl.*, c.credential_identifier,
              c.credential_claims->>'studentName' AS student_name,
              c.credential_claims->>'degree' AS degree,
              i.institution_name
       FROM verification_logs vl
       LEFT JOIN credentials c ON c.id = vl.credential_id
       LEFT JOIN institutions i ON i.id = c.institution_id
       WHERE vl.verifier_id = $1 AND vl.hidden_by_verifier_at IS NULL
       ORDER BY vl.verified_at DESC
       LIMIT 10`,
      [verifierId]
    ),
    query(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending_requests,
        COUNT(*) FILTER (WHERE status = 'APPROVED')::int AS approved_requests
       FROM verification_requests
       WHERE verifier_id = $1`,
      [verifierId]
    ),
  ]);

  return {
    stats: {
      ...statsRes.rows[0],
      pending_requests: reqStatsRes.rows[0]?.pending_requests || 0,
      approved_requests: reqStatsRes.rows[0]?.approved_requests || 0,
    },
    recentVerifications: historyRes.rows,
  };
}

module.exports = {
  getAdminDashboardData,
  getIssuerDashboardData,
  getHolderDashboardData,
  getVerifierDashboardData,
};
