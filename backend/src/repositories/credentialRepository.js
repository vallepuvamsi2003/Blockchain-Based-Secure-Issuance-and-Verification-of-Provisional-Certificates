const { query, withTransaction } = require('../config/db');

async function findCredentialById(id) {
  const res = await query(
    `SELECT c.*,
            COALESCE(u_issuer.full_name, 'Deleted User') AS issuer_name, u_issuer.email AS issuer_email,
            COALESCE(u_holder.full_name, c.credential_claims->>'studentName', 'Deleted User') AS holder_name, u_holder.email AS holder_email, u_holder.did AS holder_did,
            i.institution_name, i.institution_code, i.address AS institution_address, i.logo_reference,
            COALESCE(ct.template_name, c.template_snapshot->>'certificateTitle', 'Deleted Template') AS template_name
     FROM credentials c
     LEFT JOIN users u_issuer ON u_issuer.id = c.issuer_id
     LEFT JOIN users u_holder ON u_holder.id = c.holder_id
     JOIN institutions i ON i.id = c.institution_id
     LEFT JOIN certificate_templates ct ON ct.id = c.template_id
     WHERE c.id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function findCredentialByIdentifier(credentialIdentifier) {
  const res = await query(
    `SELECT c.*,
            COALESCE(u_issuer.full_name, 'Deleted User') AS issuer_name,
            COALESCE(u_holder.full_name, c.credential_claims->>'studentName', 'Deleted User') AS holder_name, u_holder.did AS holder_did,
            i.institution_name, i.institution_code, i.address AS institution_address,
            COALESCE(ct.template_name, c.template_snapshot->>'certificateTitle', 'Deleted Template') AS template_name
     FROM credentials c
     LEFT JOIN users u_issuer ON u_issuer.id = c.issuer_id
     LEFT JOIN users u_holder ON u_holder.id = c.holder_id
     JOIN institutions i ON i.id = c.institution_id
     LEFT JOIN certificate_templates ct ON ct.id = c.template_id
     WHERE c.credential_identifier = $1`,
    [credentialIdentifier]
  );
  return res.rows[0] || null;
}

async function findByIdempotencyKey(idempotencyKey) {
  if (!idempotencyKey) return null;
  const res = await query(`SELECT id FROM credentials WHERE idempotency_key = $1`, [idempotencyKey]);
  if (res.rows.length === 0) return null;
  return findCredentialById(res.rows[0].id);
}

async function listCredentials({
  issuerId = null,
  holderId = null,
  institutionId = null,
  excludeHolderDeleted = false,
  status = '',
  deliveryStatus = '',
  search = '',
  page = 1,
  limit = 10,
}) {
  const conditions = ['c.deleted_at IS NULL'];
  const params = [];
  let idx = 1;

  if (issuerId) {
    conditions.push(`c.issuer_id = $${idx}`);
    params.push(issuerId);
    idx += 1;
  }
  if (holderId) {
    conditions.push(`c.holder_id = $${idx}`);
    params.push(holderId);
    idx += 1;
  }
  if (excludeHolderDeleted) {
    conditions.push('c.holder_deleted_at IS NULL');
  }
  if (institutionId) {
    conditions.push(`c.institution_id = $${idx}`);
    params.push(institutionId);
    idx += 1;
  }
  if (status) {
    conditions.push(`c.credential_status = $${idx}`);
    params.push(status);
    idx += 1;
  }
  if (deliveryStatus) {
    conditions.push(`c.delivery_status = $${idx}`);
    params.push(deliveryStatus);
    idx += 1;
  }
  if (search) {
    conditions.push(
      `(c.credential_identifier ILIKE $${idx} OR u_holder.full_name ILIKE $${idx} OR COALESCE(c.credential_claims->>'rollNumber','') ILIKE $${idx} OR COALESCE(c.credential_claims->>'degree','') ILIKE $${idx})`
    );
    params.push(`%${search}%`);
    idx += 1;
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total
     FROM credentials c
     LEFT JOIN users u_holder ON u_holder.id = c.holder_id
     ${whereClause}`,
    params
  );

  const rowsRes = await query(
    `SELECT c.*,
            COALESCE(u_issuer.full_name, 'Deleted User') AS issuer_name,
            COALESCE(u_holder.full_name, c.credential_claims->>'studentName', 'Deleted User') AS holder_name, u_holder.email AS holder_email, u_holder.did AS holder_did,
            i.institution_name,
            COALESCE(ct.template_name, c.template_snapshot->>'certificateTitle', 'Deleted Template') AS template_name
     FROM credentials c
     LEFT JOIN users u_issuer ON u_issuer.id = c.issuer_id
     LEFT JOIN users u_holder ON u_holder.id = c.holder_id
     JOIN institutions i ON i.id = c.institution_id
     LEFT JOIN certificate_templates ct ON ct.id = c.template_id
     ${whereClause}
     ORDER BY c.created_at DESC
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

async function findDuplicateCredential({ holderId, templateId, duplicateClaims }, queryFn = query) {
  const res = await queryFn(
    `SELECT c.id
     FROM credentials c
     WHERE c.holder_id = $1 AND c.template_id = $2
       AND c.credential_status IN ('ISSUANCE_PENDING', 'ISSUED', 'DELIVERY_PENDING', 'DELIVERED')
       AND LOWER(BTRIM(c.credential_claims->>'rollNumber')) = $3
       AND LOWER(BTRIM(c.credential_claims->>'academicYear')) = $4
       AND LOWER(BTRIM(c.credential_claims->>'degree')) = $5
       AND LOWER(BTRIM(c.credential_claims->>'branch')) = $6
     LIMIT 1`,
    [
      holderId,
      templateId,
      duplicateClaims.rollNumber,
      duplicateClaims.academicYear,
      duplicateClaims.degree,
      duplicateClaims.branch,
    ]
  );
  return res.rows[0] || null;
}

async function createPendingCredential(data) {
  const result = await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [data.duplicateFingerprint]);
    const duplicate = await findDuplicateCredential(data, client.query.bind(client));
    if (duplicate) return { duplicateId: duplicate.id };

    const inserted = await client.query(
      `INSERT INTO credentials (
        credential_identifier, template_id, template_version, issuer_id, holder_id, institution_id,
        issuer_did, schema_reference, credential_definition_reference, credential_hash,
        credential_reference, credential_claims, template_snapshot, idempotency_key,
        issued_at, expires_at, credential_status, delivery_status,
        ids_credential_exchange_id, ids_offer_short_url, ids_offer_status
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12, $13, $14,
        $15, $16, $17, $18, $19, $20, $21
      )
      RETURNING id`,
      [
        data.credentialIdentifier,
        data.templateId,
        data.templateVersion,
        data.issuerId,
        data.holderId,
        data.institutionId,
        data.issuerDid,
        data.schemaReference,
        data.credentialDefinitionReference,
        data.credentialHash,
        data.credentialReference,
        JSON.stringify(data.credentialClaims),
        JSON.stringify(data.templateSnapshot),
        data.idempotencyKey || null,
        data.issuedAt,
        data.expiresAt,
        data.credentialStatus || 'ISSUANCE_PENDING',
        data.deliveryStatus || 'PENDING',
        data.idsCredentialExchangeId || null,
        data.idsOfferShortUrl || null,
        data.idsOfferStatus || null,
      ]
    );
    return { id: inserted.rows[0].id };
  });

  if (result.duplicateId) return { duplicate: true, credential: await findCredentialById(result.duplicateId) };
  return findCredentialById(result.id);
}

async function finalizeCredentialIssuance(id, {
  credentialReference,
  schemaReference,
  credentialDefinitionReference,
  credentialClaims,
  templateSnapshot,
  credentialStatus,
  deliveryStatus,
  ledgerRecord,
  idsCredentialExchangeId,
  idsOfferShortUrl,
  idsOfferStatus,
}) {
  return withTransaction(async (client) => {
    await client.query(
      `UPDATE credentials
       SET credential_reference = COALESCE($2, credential_reference),
           schema_reference = COALESCE($3, schema_reference),
           credential_definition_reference = COALESCE($4, credential_definition_reference),
           credential_claims = COALESCE($5, credential_claims),
           template_snapshot = COALESCE($11, template_snapshot),
           credential_status = $6,
           delivery_status = $7,
           ids_credential_exchange_id = COALESCE($8, ids_credential_exchange_id),
           ids_offer_short_url = COALESCE($9, ids_offer_short_url),
           ids_offer_status = COALESCE($10, ids_offer_status),
           updated_at = (NOW() AT TIME ZONE 'UTC')
       WHERE id = $1`,
      [
        id,
        credentialReference || null,
        schemaReference || null,
        credentialDefinitionReference || null,
        credentialClaims ? JSON.stringify(credentialClaims) : null,
        credentialStatus,
        deliveryStatus,
        idsCredentialExchangeId || null,
        idsOfferShortUrl || null,
        idsOfferStatus || null,
        templateSnapshot ? JSON.stringify(templateSnapshot) : null,
      ]
    );

    if (ledgerRecord) {
      await client.query(
        `INSERT INTO blockchain_records (credential_id, operation_type, network_name, ledger_reference, operation_status)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          id,
          ledgerRecord.operationType,
          ledgerRecord.networkName,
          ledgerRecord.ledgerReference,
          ledgerRecord.operationStatus,
        ]
      );
    }
  });
}

async function updateCredentialDelivery(id, { credentialStatus, deliveryStatus }) {
  const res = await query(
    `UPDATE credentials
     SET credential_status = COALESCE($2, credential_status),
         delivery_status = $3,
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING id`,
    [id, credentialStatus || null, deliveryStatus]
  );
  if (res.rows.length === 0) return null;
  return findCredentialById(id);
}

async function updateCredentialOfferStatus(id, {
  credentialStatus,
  deliveryStatus,
  idsOfferStatus,
}) {
  const res = await query(
    `UPDATE credentials
     SET credential_status = $2,
         delivery_status = $3,
         ids_offer_status = $4,
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING id`,
    [id, credentialStatus, deliveryStatus, idsOfferStatus]
  );
  if (res.rows.length === 0) return null;
  return findCredentialById(id);
}

async function revokeCredential(id, ledgerRecord) {
  return withTransaction(async (client) => {
    await client.query(
      `UPDATE credentials
       SET credential_status = 'REVOKED',
           holder_deleted_at = NULL,
           updated_at = (NOW() AT TIME ZONE 'UTC')
       WHERE id = $1`,
      [id]
    );

    if (ledgerRecord) {
      await client.query(
        `INSERT INTO blockchain_records (credential_id, operation_type, network_name, ledger_reference, operation_status)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          id,
          ledgerRecord.operationType,
          ledgerRecord.networkName,
          ledgerRecord.ledgerReference,
          ledgerRecord.operationStatus,
        ]
      );
    }
  });
}

async function deleteCredential(id) {
  const res = await query(
    `DELETE FROM credentials
     WHERE id = $1
     RETURNING id, credential_identifier, holder_id, issuer_id`,
    [id]
  );
  if (res.rows.length === 0) return null;
  return { ...res.rows[0], deletedMode: 'HARD' };
}

async function deleteCredentialForHolder(id, holderId) {
  const res = await query(
    `DELETE FROM credentials
     WHERE id = $1 AND holder_id = $2
     RETURNING id, credential_identifier, holder_id, issuer_id`,
    [id, holderId]
  );
  if (res.rows.length === 0) return null;
  return { ...res.rows[0], deletedMode: 'HARD' };
}

async function deleteBlockchainRecord(id) {
  const res = await query(
    `DELETE FROM blockchain_records WHERE id = $1 RETURNING id`,
    [id]
  );
  return res.rows[0] || null;
}

async function hideCredentialForHolder(id, holderId) {
  return deleteCredentialForHolder(id, holderId);
}

async function createBlockchainRecord({ credentialId = null, operationType, networkName, ledgerReference, operationStatus }) {
  const res = await query(
    `INSERT INTO blockchain_records (credential_id, operation_type, network_name, ledger_reference, operation_status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [credentialId, operationType, networkName, ledgerReference, operationStatus]
  );
  return res.rows[0];
}

async function listBlockchainRecords({ operationType = '', operationStatus = '', page = 1, limit = 20 }) {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (operationType) {
    conditions.push(`br.operation_type = $${idx}`);
    params.push(operationType);
    idx += 1;
  }
  if (operationStatus) {
    conditions.push(`br.operation_status = $${idx}`);
    params.push(operationStatus);
    idx += 1;
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const countRes = await query(`SELECT COUNT(*)::int AS total FROM blockchain_records br ${whereClause}`, params);
  const rowsRes = await query(
    `SELECT br.*, c.credential_identifier
     FROM blockchain_records br
     LEFT JOIN credentials c ON c.id = br.credential_id
     ${whereClause}
     ORDER BY br.created_at DESC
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

async function findBlockchainRecordById(id) {
  const res = await query(
    `SELECT br.*, c.credential_identifier
     FROM blockchain_records br
     LEFT JOIN credentials c ON c.id = br.credential_id
     WHERE br.id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function getLatestBlockchainRecord() {
  const res = await query(
    `SELECT * FROM blockchain_records ORDER BY created_at DESC LIMIT 1`
  );
  return res.rows[0] || null;
}

module.exports = {
  findCredentialById,
  findCredentialByIdentifier,
  findByIdempotencyKey,
  listCredentials,
  findDuplicateCredential,
  createPendingCredential,
  finalizeCredentialIssuance,
  updateCredentialDelivery,
  updateCredentialOfferStatus,
  revokeCredential,
  deleteCredential,
  deleteCredentialForHolder,
  hideCredentialForHolder,
  createBlockchainRecord,
  listBlockchainRecords,
  findBlockchainRecordById,
  deleteBlockchainRecord,
  getLatestBlockchainRecord,
};
