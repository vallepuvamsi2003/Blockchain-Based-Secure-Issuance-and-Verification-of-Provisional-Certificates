const { sendSuccess } = require('../utils/response');
const { NotFoundError, BadRequestError, ForbiddenError } = require('../utils/errors');
const templateRepo = require('../repositories/templateRepository');
const userRepo = require('../repositories/userRepository');
const auditRepo = require('../repositories/auditRepository');

async function listTemplates(req, res, next) {
  try {
    const { search = '', status = '', page = 1, limit = 20 } = req.query;
    const data = await templateRepo.listTemplates({
      institutionId: req.user.institutionId,
      search,
      status,
      page: Math.max(1, Number(page)),
      limit: Math.min(50, Math.max(1, Number(limit))),
    });
    return sendSuccess(res, 200, 'Certificate templates retrieved successfully.', data);
  } catch (err) {
    return next(err);
  }
}

async function getTemplate(req, res, next) {
  try {
    const template = await templateRepo.findTemplateById(req.params.id);
    if (!template) throw new NotFoundError('Certificate template not found.');
    if (req.user.institutionId && template.institution_id !== req.user.institutionId) {
      throw new ForbiddenError('Template belongs to another institution.');
    }
    return sendSuccess(res, 200, 'Certificate template retrieved.', { template });
  } catch (err) {
    return next(err);
  }
}

async function createTemplate(req, res, next) {
  try {
    let institutionId = req.user.institutionId;
    if (!institutionId) {
      const primary = await userRepo.getPrimaryInstitution();
      institutionId = primary?.id;
    }
    if (!institutionId) {
      throw new BadRequestError('Issuer account must belong to an institution before creating templates.');
    }

    const template = await templateRepo.createTemplate({
      institutionId,
      createdBy: req.user.id,
      templateName: req.body.templateName,
      description: req.body.description,
      templateConfiguration: req.body.templateConfiguration,
      status: req.body.status || 'ACTIVE',
    });

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'TEMPLATE_CREATED',
      resourceType: 'TEMPLATE',
      resourceId: template.id,
      result: 'SUCCESS',
      metadata: { templateName: template.template_name },
    });

    return sendSuccess(res, 201, 'Certificate template created successfully.', { template });
  } catch (err) {
    return next(err);
  }
}

async function updateTemplate(req, res, next) {
  try {
    const existing = await templateRepo.findTemplateById(req.params.id);
    if (!existing) throw new NotFoundError('Certificate template not found.');
    if (req.user.institutionId && existing.institution_id !== req.user.institutionId) {
      throw new ForbiddenError('You cannot modify templates belonging to another institution.');
    }

    const updated = await templateRepo.updateTemplate(existing.id, req.body);

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'TEMPLATE_UPDATED',
      resourceType: 'TEMPLATE',
      resourceId: updated.id,
      result: 'SUCCESS',
      metadata: { newVersion: updated.version },
    });

    return sendSuccess(res, 200, 'Certificate template updated (new version created; issued credentials unchanged).', {
      template: updated,
    });
  } catch (err) {
    return next(err);
  }
}

async function duplicateTemplate(req, res, next) {
  try {
    const existing = await templateRepo.findTemplateById(req.params.id);
    if (!existing) throw new NotFoundError('Certificate template not found.');
    if (req.user.institutionId && existing.institution_id !== req.user.institutionId) {
      throw new ForbiddenError('You cannot duplicate templates from another institution.');
    }

    const duplicated = await templateRepo.duplicateTemplate(existing.id, req.user.id);
    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'TEMPLATE_DUPLICATED',
      resourceType: 'TEMPLATE',
      resourceId: duplicated.id,
      result: 'SUCCESS',
      metadata: { sourceTemplateId: existing.id },
    });

    return sendSuccess(res, 201, 'Certificate template duplicated successfully.', { template: duplicated });
  } catch (err) {
    return next(err);
  }
}

async function archiveTemplate(req, res, next) {
  try {
    const existing = await templateRepo.findTemplateById(req.params.id);
    if (!existing) throw new NotFoundError('Certificate template not found.');
    if (req.user.institutionId && existing.institution_id !== req.user.institutionId) {
      throw new ForbiddenError('You cannot archive templates from another institution.');
    }

    const archived = await templateRepo.archiveTemplate(existing.id);
    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'TEMPLATE_ARCHIVED',
      resourceType: 'TEMPLATE',
      resourceId: archived.id,
      result: 'SUCCESS',
    });

    return sendSuccess(res, 200, 'Certificate template archived successfully.', { template: archived });
  } catch (err) {
    return next(err);
  }
}

async function deleteTemplate(req, res, next) {
  try {
    const existing = await templateRepo.findTemplateById(req.params.id);
    if (!existing) throw new NotFoundError('Certificate template not found.');
    if (req.user.institutionId && existing.institution_id !== req.user.institutionId) {
      throw new ForbiddenError('You cannot delete templates from another institution.');
    }

    const deleted = await templateRepo.deleteTemplate(existing.id);
    if (!deleted) throw new NotFoundError('Certificate template not found.');

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'TEMPLATE_DELETED',
      resourceType: 'TEMPLATE',
      resourceId: deleted.id,
      result: 'SUCCESS',
      metadata: { templateName: deleted.template_name, deletedMode: 'HARD' },
    });

    return sendSuccess(res, 200, 'Certificate template permanently deleted from database.', { template: deleted });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listTemplates,
  getTemplate,
  createTemplate,
  updateTemplate,
  duplicateTemplate,
  archiveTemplate,
  deleteTemplate,
};
