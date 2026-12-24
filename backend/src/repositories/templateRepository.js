const { query, withTransaction } = require('../config/db');

async function listTemplates({ institutionId = null, createdBy = null, search = '', status = '', page = 1, limit = 20 }) {
  const conditions = ['ct.deleted_at IS NULL'];
  const params = [];
  let idx = 1;

  if (institutionId) {
    conditions.push(`ct.institution_id = $${idx}`);
    params.push(institutionId);
    idx += 1;
  }
  if (createdBy) {
    conditions.push(`ct.created_by = $${idx}`);
    params.push(createdBy);
    idx += 1;
  }
  if (status) {
    conditions.push(`ct.status = $${idx}`);
    params.push(status);
    idx += 1;
  }
  if (search) {
    conditions.push(`(ct.template_name ILIKE $${idx} OR ct.description ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx += 1;
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const offset = (page - 1) * limit;

  const countRes = await query(
    `SELECT COUNT(*)::int AS total FROM certificate_templates ct ${whereClause}`,
    params
  );

  const rowsRes = await query(
    `SELECT ct.*, COALESCE(u.full_name, 'Deleted User') AS created_by_name, i.institution_name
     FROM certificate_templates ct
     LEFT JOIN users u ON u.id = ct.created_by
     JOIN institutions i ON i.id = ct.institution_id
     ${whereClause}
     ORDER BY ct.updated_at DESC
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

async function findTemplateById(id) {
  const res = await query(
    `SELECT ct.*, COALESCE(u.full_name, 'Deleted User') AS created_by_name, i.institution_name, i.institution_code
     FROM certificate_templates ct
     LEFT JOIN users u ON u.id = ct.created_by
     JOIN institutions i ON i.id = ct.institution_id
     WHERE ct.id = $1`,
    [id]
  );
  return res.rows[0] || null;
}

async function createTemplate({ institutionId, createdBy, templateName, description, templateConfiguration, status = 'ACTIVE' }) {
  const res = await query(
    `INSERT INTO certificate_templates (
      institution_id, created_by, template_name, description, template_configuration, version, status
    ) VALUES ($1, $2, $3, $4, $5, 1, $6)
    RETURNING *`,
    [institutionId, createdBy, templateName, description || '', JSON.stringify(templateConfiguration), status]
  );
  return findTemplateById(res.rows[0].id);
}

/**
 * Updating a template increments its version. Previously issued credentials retain
 * their own immutable `template_version` and `template_snapshot`.
 */
async function updateTemplate(id, { templateName, description, templateConfiguration, status }) {
  const res = await query(
    `UPDATE certificate_templates
     SET template_name = COALESCE($2, template_name),
         description = COALESCE($3, description),
         template_configuration = COALESCE($4, template_configuration),
         status = COALESCE($5, status),
         version = version + 1,
         updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING id`,
    [
      id,
      templateName || null,
      description ?? null,
      templateConfiguration ? JSON.stringify(templateConfiguration) : null,
      status || null,
    ]
  );
  if (res.rows.length === 0) return null;
  return findTemplateById(id);
}

async function duplicateTemplate(id, createdBy) {
  const source = await findTemplateById(id);
  if (!source) return null;
  return createTemplate({
    institutionId: source.institution_id,
    createdBy,
    templateName: `${source.template_name} (Copy)`,
    description: source.description,
    templateConfiguration: source.template_configuration,
    status: 'DRAFT',
  });
}

async function archiveTemplate(id) {
  const res = await query(
    `UPDATE certificate_templates
     SET status = 'ARCHIVED', updated_at = (NOW() AT TIME ZONE 'UTC')
     WHERE id = $1
     RETURNING id`,
    [id]
  );
  if (res.rows.length === 0) return null;
  return findTemplateById(id);
}

async function deleteTemplate(id) {
  const hardRes = await query(
    `DELETE FROM certificate_templates WHERE id = $1 RETURNING id, template_name`,
    [id]
  );
  if (hardRes.rows.length === 0) return null;
  return { ...hardRes.rows[0], deletedMode: 'HARD' };
}

module.exports = {
  listTemplates,
  findTemplateById,
  createTemplate,
  updateTemplate,
  duplicateTemplate,
  archiveTemplate,
  deleteTemplate,
};
