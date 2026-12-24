const { sendSuccess } = require('../utils/response');
const dashboardRepo = require('../repositories/dashboardRepository');
const credentialRepo = require('../repositories/credentialRepository');
const idsService = require('../services/blockchain/idsService');

async function getAdminDashboard(req, res, next) {
  try {
    const rangeDays = Number(req.query.range || 30);
    const [dashboard, networkStatus, latestLedger] = await Promise.all([
      dashboardRepo.getAdminDashboardData(rangeDays),
      idsService.getNetworkStatus(),
      credentialRepo.getLatestBlockchainRecord(),
    ]);

    return sendSuccess(res, 200, 'Admin dashboard data retrieved.', {
      ...dashboard,
      networkStatus: {
        ...networkStatus,
        latestLedgerOperation: latestLedger || null,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function getIssuerDashboard(req, res, next) {
  try {
    const data = await dashboardRepo.getIssuerDashboardData(req.user.id);
    const caps = idsService.getCapabilities();
    return sendSuccess(res, 200, 'Issuer dashboard data retrieved.', {
      ...data,
      infrastructure: caps,
    });
  } catch (err) {
    return next(err);
  }
}

async function getHolderDashboard(req, res, next) {
  try {
    const data = await dashboardRepo.getHolderDashboardData(req.user.id);
    return sendSuccess(res, 200, 'Student dashboard data retrieved.', data);
  } catch (err) {
    return next(err);
  }
}

async function getVerifierDashboard(req, res, next) {
  try {
    const data = await dashboardRepo.getVerifierDashboardData(req.user.id);
    const networkStatus = await idsService.getNetworkStatus();
    return sendSuccess(res, 200, 'Verifier dashboard data retrieved.', {
      ...data,
      networkStatus,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAdminDashboard,
  getIssuerDashboard,
  getHolderDashboard,
  getVerifierDashboard,
};
