const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function validateEnv() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const required = ['DATABASE_URL', 'SESSION_SECRET'];

  if (nodeEnv === 'production') {
    required.push('FRONTEND_URL', 'IDS_API_BASE_URL', 'IDS_API_KEY', 'IDS_ISSUER_DID');
  }

  const missing = required.filter((key) => !process.env[key] || String(process.env[key]).trim() === '');
  if (missing.length > 0 && nodeEnv !== 'test') {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  const integrationMode = process.env.CREDENTIAL_INTEGRATION_MODE || (nodeEnv === 'production' ? 'real' : 'development_mock');
  if (nodeEnv === 'production' && integrationMode !== 'real') {
    throw new Error('SECURITY VIOLATION: CREDENTIAL_INTEGRATION_MODE must be "real" in production. Simulated fallback is prohibited.');
  }
  const authIntegrationMode = process.env.AUTH_INTEGRATION_MODE || integrationMode;
  if (!['real', 'development_mock'].includes(authIntegrationMode)) {
    throw new Error('AUTH_INTEGRATION_MODE must be "real" or "development_mock".');
  }
  if (nodeEnv === 'production' && authIntegrationMode !== 'real') {
    throw new Error('SECURITY VIOLATION: AUTH_INTEGRATION_MODE must be "real" in production.');
  }

  return {
    nodeEnv,
    port: Number(process.env.PORT || 5000),
    databaseUrl: process.env.DATABASE_URL || '',
    dbPoolMax: Number(process.env.DB_POOL_MAX || 20),
    dbSsl: process.env.DB_SSL === 'true',
    frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
    sessionSecret: process.env.SESSION_SECRET || 'dev_only_ephemeral_test_secret_change_in_env',
    sessionExpiryMinutes: Number(process.env.SESSION_EXPIRY_MINUTES || 60),
    challengeExpiryMinutes: Number(process.env.CHALLENGE_EXPIRY_MINUTES || 5),
    sharingLinkExpiryMinutes: Number(process.env.SHARING_LINK_EXPIRY_MINUTES || 60),
    bcovrinNetwork: process.env.BCOVRIN_NETWORK || 'testnet',
    bcovrinGenesisPath: process.env.BCOVRIN_GENESIS_PATH || '',
    bcovrinLedgerUrl: process.env.BCOVRIN_LEDGER_URL || 'http://test.bcovrin.vonx.io',
    idsApiBaseUrl: process.env.IDS_API_BASE_URL || '',
    idsApiKey: process.env.IDS_API_KEY || '',
    idsIssuerDid: process.env.IDS_ISSUER_DID || '',
    idsWalletReference: process.env.IDS_WALLET_REFERENCE || '',
    idsSchemaId: process.env.IDS_SCHEMA_ID || '',
    idsCredentialDefinitionId: process.env.IDS_CREDENTIAL_DEFINITION_ID || '',
    idsAuthSchemaId: process.env.IDS_AUTH_SCHEMA_ID || '',
    idsAuthCredentialDefinitionId: process.env.IDS_AUTH_CREDENTIAL_DEFINITION_ID || '',
    credentialIntegrationMode: integrationMode,
    authIntegrationMode,
  };
}

module.exports = {
  validateEnv,
  env: validateEnv(),
};
