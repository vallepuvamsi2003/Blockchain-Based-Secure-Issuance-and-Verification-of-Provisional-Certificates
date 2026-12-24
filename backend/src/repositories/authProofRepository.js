const { query } = require('../config/db');

async function createSession({
  userId,
  email,
  intendedRole,
  sessionType,
  externalRecordId,
  shortUrl,
  expiresAt,
}) {
  const res = await query(
    `INSERT INTO auth_proof_sessions (
      user_id, email, intended_role, session_type,
      external_record_id, short_url, status, expires_at
    ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7)
    RETURNING *`,
    [
      userId,
      String(email || '').trim().toLowerCase(),
      intendedRole,
      sessionType,
      externalRecordId,
      shortUrl,
      expiresAt,
    ]
  );
  return res.rows[0];
}

async function findById(id) {
  const res = await query(
    `SELECT aps.*,
            u.full_name, u.email AS user_email, u.did AS user_did,
            u.role_id, r.role_name, u.institution_id,
            i.institution_name, u.account_status, u.archived_at,
            u.wallet_status, u.wallet_identity_reference
     FROM auth_proof_sessions aps
     JOIN users u ON u.id = aps.user_id
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN institutions i ON i.id = u.institution_id
     WHERE aps.id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function updateStatus(id, { status, failureReason = null, verified = null, issuerTrusted = null, revealedAttributes = null }) {
  const res = await query(
    `UPDATE auth_proof_sessions
     SET status = $2,
         failure_reason = COALESCE($3, failure_reason),
         verified = COALESCE($4, verified),
         issuer_trusted = COALESCE($5, issuer_trusted),
         revealed_attributes = COALESCE($6, revealed_attributes),
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING *`,
    [
      id,
      status,
      failureReason,
      verified,
      issuerTrusted,
      revealedAttributes ? JSON.stringify(revealedAttributes) : null,
    ]
  );
  return res.rows[0] || null;
}

async function consumeSession(id) {
  const res = await query(
    `UPDATE auth_proof_sessions
     SET consumed_at = (NOW() AT TIME ZONE 'UTC'),
         status = 'COMPLETED',
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
       AND consumed_at IS NULL
     RETURNING *`,
    [id]
  );
  return res.rows[0] || null;
}

async function cancelSession(id) {
  const res = await query(
    `UPDATE auth_proof_sessions
     SET status = 'CANCELLED',
         consumed_at = (NOW() AT TIME ZONE 'UTC'),
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
       AND consumed_at IS NULL
     RETURNING *`,
    [id]
  );
  return res.rows[0] || null;
}

async function updateUserWalletOffer(userId, { credentialExchangeId, shortUrl, status }) {
  const res = await query(
    `UPDATE users
     SET wallet_credential_exchange_id = $2,
         wallet_offer_short_url = $3,
         wallet_offer_status = $4,
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING id, wallet_status, wallet_credential_exchange_id, wallet_offer_short_url, wallet_offer_status, wallet_verified_at, wallet_identity_reference`,
    [userId, credentialExchangeId, shortUrl, status]
  );
  return res.rows[0] || null;
}

async function markUserWalletVerified(userId, { identityReference, offerStatus = 'CREDENTIAL_ISSUED' }) {
  const res = await query(
    `UPDATE users
     SET wallet_status = 'VERIFIED',
         wallet_verified_at = COALESCE(wallet_verified_at, (NOW() AT TIME ZONE 'UTC')),
         wallet_identity_reference = COALESCE($2, wallet_identity_reference),
         wallet_offer_status = $3,
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING id, wallet_status, wallet_credential_exchange_id, wallet_offer_short_url, wallet_offer_status, wallet_verified_at, wallet_identity_reference`,
    [userId, identityReference || null, offerStatus]
  );
  return res.rows[0] || null;
}

module.exports = {
  createSession,
  findById,
  updateStatus,
  consumeSession,
  cancelSession,
  updateUserWalletOffer,
  markUserWalletVerified,
};
