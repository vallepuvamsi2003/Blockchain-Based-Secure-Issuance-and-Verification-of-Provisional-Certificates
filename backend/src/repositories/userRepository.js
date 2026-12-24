const { query, withTransaction } = require('../config/db');

async function findUserById(id) {
  const res = await query(
    `SELECT u.id, u.full_name, u.email, u.did, u.role_id, r.role_name, u.institution_id,
            i.institution_name, i.institution_code, i.issuer_did,
            u.account_status, u.created_at, u.updated_at, u.last_login_at,
            u.wallet_status, u.wallet_credential_exchange_id, u.wallet_offer_short_url,
            u.wallet_offer_status, u.wallet_verified_at, u.wallet_identity_reference,
            sp.aadhaar_last_four
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN institutions i ON i.id = u.institution_id
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     WHERE u.id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function findUserByDidAndRole(did, roleName) {
  const res = await query(
    `SELECT u.id, u.full_name, u.email, u.did, u.role_id, r.role_name, u.institution_id,
            i.institution_name, u.account_status, u.last_login_at
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN institutions i ON i.id = u.institution_id
     WHERE u.did = $1 AND r.role_name = $2`,
    [did, roleName]
  );
  return res.rows[0] || null;
}

async function findUserByEmail(email) {
  const res = await query(
    `SELECT u.id, u.full_name, u.email, u.did, u.role_id, r.role_name, u.institution_id, u.account_status
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE LOWER(u.email) = LOWER($1) AND u.archived_at IS NULL`,
    [email]
  );
  return res.rows[0] || null;
}

async function findUserForLoginByEmail(email) {
  const res = await query(
    `SELECT u.id, u.full_name, u.email, u.did, u.password_hash, u.role_id, r.role_name, u.institution_id,
            i.institution_name, u.account_status, u.archived_at, u.last_login_at,
            u.wallet_status, u.wallet_credential_exchange_id, u.wallet_offer_short_url,
            u.wallet_offer_status, u.wallet_verified_at, u.wallet_identity_reference
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN institutions i ON i.id = u.institution_id
     WHERE LOWER(u.email) = LOWER($1) AND u.archived_at IS NULL`,
    [email]
  );
  return res.rows[0] || null;
}

async function listUsers({ search = '', role = '', status = '', page = 1, limit = 10 }) {
  const conditions = [];
  const params = [];
  let idx = 1;

  if (search) {
    conditions.push(`(u.full_name ILIKE $${idx} OR u.email ILIKE $${idx} OR COALESCE(u.did, '') ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx += 1;
  }
  if (role) {
    conditions.push(`r.role_name = $${idx}`);
    params.push(role);
    idx += 1;
  }
  if (status) {
    conditions.push(`u.account_status = $${idx}`);
    params.push(status);
    idx += 1;
  }

  conditions.push('u.archived_at IS NULL');
  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total
     FROM users u
     JOIN roles r ON r.id = u.role_id
     ${whereClause}`,
    params
  );

  const listParams = [...params, limit, offset];
  const rowsRes = await query(
    `SELECT u.id, u.full_name, u.email, u.did, r.role_name, u.institution_id,
            i.institution_name, u.account_status, u.created_at, u.updated_at, u.last_login_at,
            u.wallet_status, u.wallet_credential_exchange_id, u.wallet_offer_short_url,
            u.wallet_offer_status, u.wallet_verified_at, u.wallet_identity_reference,
            sp.roll_number, sp.registration_number, sp.aadhaar_last_four, sp.degree, sp.branch, sp.academic_year, sp.graduation_year, sp.cgpa
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN institutions i ON i.id = u.institution_id
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     ${whereClause}
     ORDER BY u.created_at DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    listParams
  );

  return {
    items: rowsRes.rows,
    total: countRes.rows[0]?.total || 0,
    page,
    limit,
  };
}

async function listHolders() {
  const res = await query(
    `SELECT u.id, u.full_name, u.email, u.did, u.account_status, u.institution_id,
            sp.roll_number, sp.registration_number, sp.aadhaar_last_four, sp.degree, sp.branch, sp.academic_year, sp.graduation_year, sp.cgpa
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     WHERE r.role_name = 'HOLDER' AND u.archived_at IS NULL
     ORDER BY CASE WHEN u.account_status = 'ACTIVE' THEN 0 ELSE 1 END, u.full_name ASC`
  );
  return res.rows;
}

async function createUser({ fullName, email, passwordHash = null, did, roleName, institutionId, accountStatus = 'ACTIVE', studentProfile = null }) {
  return withTransaction(async (client) => {
    const roleRes = await client.query(`SELECT id FROM roles WHERE role_name = $1`, [roleName]);
    if (roleRes.rows.length === 0) {
      throw new Error(`Invalid role: ${roleName}`);
    }
    const roleId = roleRes.rows[0].id;

    const userRes = await client.query(
      `INSERT INTO users (full_name, email, password_hash, did, role_id, institution_id, account_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [fullName, email, passwordHash || null, did || null, roleId, institutionId || null, accountStatus]
    );
    const userId = userRes.rows[0].id;

    if (roleName === 'HOLDER' && studentProfile && institutionId) {
      await client.query(
        `INSERT INTO student_profiles (
          user_id, institution_id, roll_number, registration_number, aadhaar_last_four,
          degree, branch, academic_year, graduation_year, cgpa
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          userId,
          institutionId,
          studentProfile.rollNumber,
          studentProfile.registrationNumber,
          studentProfile.aadhaarLastFour || null,
          studentProfile.degree,
          studentProfile.branch,
          studentProfile.academicYear,
          studentProfile.graduationYear,
          studentProfile.cgpa,
        ]
      );
    }

    const fullUser = await client.query(
      `SELECT u.id, u.full_name, u.email, u.did, r.role_name, u.institution_id, u.account_status, u.created_at
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1`,
      [userId]
    );
    return fullUser.rows[0];
  });
}

async function findBulkUserDuplicate({ email, did, institutionId, studentProfile }) {
  const res = await query(
    `SELECT EXISTS (
       SELECT 1
       FROM users u
       WHERE u.archived_at IS NULL
         AND (
           LOWER(u.email) = LOWER($1)
           OR ($2::varchar IS NOT NULL AND u.did = $2)
         )
     ) OR EXISTS (
       SELECT 1
       FROM student_profiles sp
       JOIN users u ON u.id = sp.user_id
       WHERE u.archived_at IS NULL
         AND $3::uuid IS NOT NULL
         AND sp.institution_id = $3
         AND (
           sp.roll_number = $4
           OR sp.registration_number = $5
         )
     ) AS duplicate`,
    [
      email,
      did || null,
      institutionId || null,
      studentProfile?.rollNumber || null,
      studentProfile?.registrationNumber || null,
    ]
  );
  return res.rows[0].duplicate;
}

async function createBulkUsers({ users, institutionId, createdBy }) {
  return withTransaction(async (client) => {
    const roleName = users[0]?.roleName;
    const roleRes = await client.query(`SELECT id FROM roles WHERE role_name = $1`, [roleName]);
    if (roleRes.rows.length === 0) throw new Error(`Invalid role: ${roleName}`);

    const roleId = roleRes.rows[0].id;
    const duplicateIndexes = [];
    const createdUsers = [];

    for (let index = 0; index < users.length; index += 1) {
      const user = users[index];
      const savepoint = `bulk_user_${index}`;
      await client.query(`SAVEPOINT ${savepoint}`);
      try {
        const inserted = await client.query(
          `INSERT INTO users (full_name, email, password_hash, did, role_id, institution_id, account_status)
           VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
           RETURNING id, full_name, email, did, account_status, created_at`,
          [user.fullName, user.email, user.passwordHash || null, user.did || null, roleId, institutionId || null]
        );
        const created = inserted.rows[0];

        if (user.roleName === 'HOLDER') {
          await client.query(
            `INSERT INTO student_profiles (
              user_id, institution_id, roll_number, registration_number, aadhaar_last_four,
              degree, branch, academic_year, graduation_year, cgpa
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              created.id,
              institutionId,
              user.studentProfile.rollNumber,
              user.studentProfile.registrationNumber,
              user.studentProfile.aadhaarLastFour || null,
              user.studentProfile.degree,
              user.studentProfile.branch,
              user.studentProfile.academicYear,
              user.studentProfile.graduationYear,
              user.studentProfile.cgpa,
            ]
          );
        }

        await client.query(
          `INSERT INTO audit_logs (user_id, action, resource_type, resource_id, result, metadata)
           VALUES ($1, 'USER_CREATED', 'USER', $2, 'SUCCESS', $3)`,
          [createdBy, created.id, JSON.stringify({ role: user.roleName, email: user.email, source: 'bulk_upload' })]
        );
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        createdUsers.push(created);
      } catch (error) {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        if (error.code === '23505') {
          duplicateIndexes.push(index);
          continue;
        }
        throw error;
      }
    }

    return { createdUsers, duplicateIndexes };
  });
}

async function updateUser(id, { fullName, email, did, hasDid = false, passwordHash = null, institutionId, aadhaarLastFour }) {
  const sets = [`updated_at = (NOW() AT TIME ZONE 'UTC')`];
  const params = [id];
  let idx = 2;

  if (fullName !== undefined) {
    sets.push(`full_name = $${idx++}`);
    params.push(fullName);
  }
  if (email !== undefined) {
    sets.push(`email = $${idx++}`);
    params.push(email);
  }
  if (hasDid) {
    sets.push(`did = $${idx++}`);
    params.push(did || null);
  }
  if (passwordHash) {
    sets.push(`password_hash = $${idx++}`);
    params.push(passwordHash);
  }
  if (institutionId !== undefined) {
    sets.push(`institution_id = $${idx++}`);
    params.push(institutionId || null);
  }

  const res = await query(
    `UPDATE users SET ${sets.join(', ')} WHERE id = $1 AND archived_at IS NULL RETURNING id`,
    params
  );
  if (res.rows.length === 0) return null;

  if (aadhaarLastFour !== undefined) {
    await query(
      `UPDATE student_profiles
       SET aadhaar_last_four = $2,
           updated_at = (NOW() AT TIME ZONE 'UTC')
       WHERE user_id = $1`,
      [id, aadhaarLastFour ? aadhaarLastFour : null]
    );
  }

  return findUserById(id);
}

async function updateUserRole(id, roleName) {
  const roleRes = await query(`SELECT id FROM roles WHERE role_name = $1`, [roleName]);
  if (roleRes.rows.length === 0) return null;

  const res = await query(
    `UPDATE users
     SET role_id = $2, updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING id`,
    [id, roleRes.rows[0].id]
  );
  if (res.rows.length === 0) return null;
  return findUserById(id);
}

async function updateUserStatus(id, accountStatus) {
  const res = await query(
    `UPDATE users
     SET account_status = $2, updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING id`,
    [id, accountStatus]
  );
  if (res.rows.length === 0) return null;
  return findUserById(id);
}

async function deleteUser(id) {
  const hardRes = await query(
    `DELETE FROM users
     WHERE id = $1
     RETURNING id, full_name, email`,
    [id]
  );
  if (hardRes.rows.length === 0) return null;
  return { ...hardRes.rows[0], deletedMode: 'HARD' };
}

async function archiveUser(id) {
  return deleteUser(id);
}

async function touchLastLogin(id) {
  await query(
    `UPDATE users SET last_login_at = (NOW() AT TIME ZONE 'UTC'), updated_at = (NOW() AT TIME ZONE 'UTC') WHERE id = $1`,
    [id]
  );
}

async function listRoles() {
  const res = await query(
    `SELECT r.id, r.role_name, r.description, r.created_at, COUNT(u.id)::int AS user_count
     FROM roles r
     LEFT JOIN users u ON u.role_id = r.id AND u.archived_at IS NULL
     GROUP BY r.id
     ORDER BY r.role_name ASC`
  );
  return res.rows;
}

async function getPrimaryInstitution() {
  const res = await query(`SELECT * FROM institutions ORDER BY created_at ASC LIMIT 1`);
  return res.rows[0] || null;
}

async function getInstitutionById(id) {
  const res = await query(`SELECT * FROM institutions WHERE id = $1`, [id]);
  return res.rows[0] || null;
}

async function updateInstitution(id, { institutionName, address, logoReference, issuerDid, status }) {
  const res = await query(
    `UPDATE institutions
     SET institution_name = COALESCE($2, institution_name),
         address = COALESCE($3, address),
         logo_reference = COALESCE($4, logo_reference),
         issuer_did = COALESCE($5, issuer_did),
         status = COALESCE($6, status),
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING *`,
    [id, institutionName || null, address ?? null, logoReference ?? null, issuerDid ?? null, status || null]
  );
  return res.rows[0] || null;
}

module.exports = {
  findUserById,
  findUserByDidAndRole,
  findUserByEmail,
  findUserForLoginByEmail,
  listUsers,
  listHolders,
  createUser,
  findBulkUserDuplicate,
  createBulkUsers,
  updateUser,
  updateUserRole,
  updateUserStatus,
  deleteUser,
  archiveUser,
  touchLastLogin,
  listRoles,
  getPrimaryInstitution,
  getInstitutionById,
  updateInstitution,
};
