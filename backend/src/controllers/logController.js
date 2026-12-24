const { sendSuccess } = require('../utils/response');
const { NotFoundError } = require('../utils/errors');
const verificationRepo = require('../repositories/verificationRepository');
const auditRepo = require('../repositories/auditRepository');

function escapeCsvCell(val) {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function listVerificationLogs(req, res, next) {
  try {
    const { status = '', method = '', search = '', page = 1, limit = 15 } = req.query;
    const data = await verificationRepo.listVerificationLogs({
      isAdminView: true,
      status,
      method,
      search,
      page: Math.max(1, Number(page)),
      limit: Math.min(50, Math.max(1, Number(limit))),
    });
    return sendSuccess(res, 200, 'Verification logs retrieved.', data);
  } catch (err) {
    return next(err);
  }
}

async function deleteVerificationLog(req, res, next) {
  try {
    const deleted = await verificationRepo.deleteVerificationForAdmin(req.params.id);
    if (!deleted) throw new NotFoundError('Verification log not found.');
    return sendSuccess(res, 200, 'Verification log permanently deleted from database.', { id: deleted.id });
  } catch (err) {
    return next(err);
  }
}

async function deleteFailedVerification(req, res, next) {
  try {
    const hidden = await verificationRepo.hideFailedVerificationLog(req.params.id, req.user.id);
    if (!hidden) throw new NotFoundError('Failed verification log not found.');
    return sendSuccess(res, 200, 'Failed verification log deleted successfully.', { id: hidden.id });
  } catch (err) {
    return next(err);
  }
}

async function deleteAuditLog(req, res, next) {
  try {
    const hidden = await auditRepo.hideAuditLog(req.params.id, req.user.id);
    if (!hidden) throw new NotFoundError('Audit log entry not found.');
    return sendSuccess(res, 200, 'Audit log entry deleted successfully.', { id: hidden.id });
  } catch (err) {
    return next(err);
  }
}

async function listFailedVerifications(req, res, next) {
  try {
    const {
      search = '',
      failureCategory = '',
      verificationMethod = '',
      fromDate = '',
      toDate = '',
      page = 1,
      limit = 15,
    } = req.query;
    const data = await verificationRepo.listFailedVerifications({
      search,
      failureCategory,
      verificationMethod,
      fromDate,
      toDate,
      page: Math.max(1, Number(page)),
      limit: Math.min(50, Math.max(1, Number(limit))),
    });
    return sendSuccess(res, 200, 'Failed verification logs retrieved.', data);
  } catch (err) {
    return next(err);
  }
}

async function getFailedVerificationDetail(req, res, next) {
  try {
    const item = await verificationRepo.findFailedVerificationById(req.params.id);
    if (!item) throw new NotFoundError('Failed verification log not found.');
    return sendSuccess(res, 200, 'Failed verification log retrieved.', { log: item });
  } catch (err) {
    return next(err);
  }
}

async function exportFailedVerificationsCsv(req, res, next) {
  try {
    const { search = '', failureCategory = '', verificationMethod = '', fromDate = '', toDate = '' } = req.query;
    const data = await verificationRepo.listFailedVerifications({
      search,
      failureCategory,
      verificationMethod,
      fromDate,
      toDate,
      page: 1,
      limit: 1000,
    });

    const headers = [
      'Log ID',
      'Correlation ID',
      'Credential Identifier',
      'Verifier',
      'Method',
      'Failure Category',
      'Failure Reason',
      'Verification Status',
      'Timestamp (UTC)',
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];

    for (const row of data.items) {
      lines.push(
        [
          row.id,
          row.correlation_id,
          row.credential_identifier || 'UNRESOLVED',
          row.verifier_email || row.verifier_id || 'Unknown',
          row.verification_method,
          row.failure_category,
          row.failure_reason,
          row.verification_status,
          row.created_at ? new Date(row.created_at).toISOString() : '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    await auditRepo.logEvent({
      userId: req.user.id,
      action: 'FAILED_VERIFICATION_LOGS_EXPORTED',
      resourceType: 'REPORT',
      result: 'SUCCESS',
      metadata: { rowCount: data.items.length },
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="failed-verifications-report.csv"');
    return res.status(200).send(lines.join('\n'));
  } catch (err) {
    return next(err);
  }
}

async function listAuditLogs(req, res, next) {
  try {
    const { search = '', result = '', page = 1, limit = 20 } = req.query;
    const data = await auditRepo.listAuditLogs({
      search,
      result,
      page: Math.max(1, Number(page)),
      limit: Math.min(50, Math.max(1, Number(limit))),
    });
    return sendSuccess(res, 200, 'Audit logs retrieved.', data);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listVerificationLogs,
  deleteVerificationLog,
  listFailedVerifications,
  deleteFailedVerification,
  getFailedVerificationDetail,
  exportFailedVerificationsCsv,
  listAuditLogs,
  deleteAuditLog,
};
