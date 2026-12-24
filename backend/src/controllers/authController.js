const { env } = require('../config/env');
const { sendSuccess } = require('../utils/response');
const { SESSION_COOKIE_NAME } = require('../middleware/authMiddleware');
const authService = require('../services/auth/authService');
const userRepo = require('../repositories/userRepository');
const { sha256Hex, generateSecureToken } = require('../utils/crypto');
const sessionRepo = require('../repositories/sessionRepository');

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    maxAge: env.sessionExpiryMinutes * 60 * 1000,
    path: '/',
  };
}

async function login(req, res, next) {
  try {
    const result = await authService.loginWithPassword(req.body);
    res.cookie(SESSION_COOKIE_NAME, result.sessionToken, cookieOptions());
    return sendSuccess(res, 200, 'Signed in successfully.', {
      user: result.user,
      csrfToken: result.csrfToken,
      expiresAt: result.expiresAt,
    });
  } catch (err) {
    return next(err);
  }
}

async function createChallenge(req, res, next) {
  try {
    const result = await authService.createLoginChallenge(req.body.intendedRole);
    return sendSuccess(res, 200, 'Cryptographic authentication challenge generated.', result);
  } catch (err) {
    return next(err);
  }
}

async function verifyProof(req, res, next) {
  try {
    const result = await authService.verifyLoginProof(req.body);
    res.cookie(SESSION_COOKIE_NAME, result.sessionToken, cookieOptions());
    return sendSuccess(res, 200, 'Passwordless authentication verified successfully.', {
      user: result.user,
      csrfToken: result.csrfToken,
      expiresAt: result.expiresAt,
      simulated: result.simulated,
    });
  } catch (err) {
    return next(err);
  }
}

async function devWalletSign(req, res, next) {
  try {
    const presentation = await authService.signDevWalletPresentation(req.body);
    return sendSuccess(res, 200, 'Development wallet proof generated (dev-only simulated adapter).', {
      presentation,
    });
  } catch (err) {
    return next(err);
  }
}

async function getSession(req, res, next) {
  try {
    const rawSessionToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawSessionToken) {
      return sendSuccess(res, 200, 'No active session.', {
        authenticated: false,
        user: null,
        integrationMode: env.credentialIntegrationMode,
        authIntegrationMode: env.authIntegrationMode,
      });
    }

    const session = await sessionRepo.findActiveSessionByTokenHash(sha256Hex(rawSessionToken));
    if (!session || session.account_status !== 'ACTIVE') {
      res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      return sendSuccess(res, 200, 'No active session.', {
        authenticated: false,
        user: null,
        integrationMode: env.credentialIntegrationMode,
        authIntegrationMode: env.authIntegrationMode,
      });
    }

    // Issue a fresh CSRF token tied to the active session or reuse safe rotation
    const rawCsrf = generateSecureToken(24);
    const { query } = require('../config/db');
    await query(`UPDATE sessions SET csrf_token_hash = $2 WHERE id = $1`, [session.session_id, sha256Hex(rawCsrf)]);

    return sendSuccess(res, 200, 'Session active.', {
      authenticated: true,
      user: {
        id: session.user_id,
        fullName: session.full_name,
        email: session.email,
        did: session.did,
        role: session.role_name,
        institutionId: session.institution_id,
        accountStatus: session.account_status,
      },
      csrfToken: rawCsrf,
      expiresAt: session.expires_at,
      integrationMode: env.credentialIntegrationMode,
      authIntegrationMode: env.authIntegrationMode,
    });
  } catch (err) {
    return next(err);
  }
}

async function getProfile(req, res, next) {
  try {
    const profile = await userRepo.findUserById(req.user.id);
    return sendSuccess(res, 200, 'Profile retrieved successfully.', { profile });
  } catch (err) {
    return next(err);
  }
}

async function startWalletLogin(req, res, next) {
  try {
    const result = await authService.startWalletAuth(req.body);
    return sendSuccess(res, 200, result.message || 'Authentication QR code generated.', result);
  } catch (err) {
    return next(err);
  }
}

async function pollWalletLoginStatus(req, res, next) {
  try {
    const result = await authService.pollWalletAuthStatus(req.params.sessionId);
    if (result.authenticated && result.sessionToken) {
      res.cookie(SESSION_COOKIE_NAME, result.sessionToken, cookieOptions());
      const { sessionToken: _hidden, ...safeResult } = result;
      return sendSuccess(res, 200, 'Authenticated via e-IDStack wallet.', safeResult);
    }
    return sendSuccess(res, 200, 'Wallet authentication status retrieved.', result);
  } catch (err) {
    return next(err);
  }
}

async function cancelWalletLogin(req, res, next) {
  try {
    const result = await authService.cancelWalletAuth(req.params.sessionId);
    return sendSuccess(res, 200, 'Authentication request cancelled.', result);
  } catch (err) {
    return next(err);
  }
}

async function logout(req, res, next) {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    await authService.logout(rawToken, req.user?.id);
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return sendSuccess(res, 200, 'Logged out successfully.', {});
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  login,
  startWalletLogin,
  pollWalletLoginStatus,
  cancelWalletLogin,
  createChallenge,
  verifyProof,
  devWalletSign,
  getSession,
  getProfile,
  logout,
};
