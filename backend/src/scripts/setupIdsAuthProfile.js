const readline = require('readline');
const { env } = require('../config/env');
const idsService = require('../services/blockchain/idsService');

function confirmImmutableSetup() {
  const autoYes = process.argv.includes('--yes');
  if (autoYes) return Promise.resolve(true);
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    prompt.question(
      `This will publish an immutable e-IDStack ${env.idsAuthSchemaId ? 'auth credential definition' : 'auth schema and credential definition'}. Type "yes" to continue: `,
      (answer) => {
        prompt.close();
        resolve(answer.trim().toLowerCase() === 'yes');
      }
    );
  });
}

async function setupAuthProfile() {
  if (!env.idsApiBaseUrl || !env.idsApiKey) {
    throw new Error('IDS_API_BASE_URL and IDS_API_KEY must be configured in backend/.env.');
  }
  if (env.idsAuthCredentialDefinitionId) {
    console.log(`IDS_AUTH_CREDENTIAL_DEFINITION_ID is already configured: ${env.idsAuthCredentialDefinitionId}`);
    return;
  }

  const identity = await idsService.getApiIdentity();
  const scopes = Array.isArray(identity.scopes)
    ? identity.scopes.join(' ')
    : String(identity.scopes || '');
  if (!/\bissuance\b/i.test(scopes)) {
    throw new Error('The e-IDStack API key does not report the required issuance scope.');
  }

  if (!(await confirmImmutableSetup())) {
    console.log('e-IDStack auth profile setup cancelled.');
    return;
  }

  let schemaId = env.idsAuthSchemaId;
  if (!schemaId) {
    const schema = await idsService.createCredentialSchema({
      name: 'ProCertifyIdentity',
      version: '1.0.0',
      attributes: idsService.AUTH_SCHEMA_ATTRIBUTES,
    });
    schemaId = schema.schemaId || schema.id;
    if (!schemaId) {
      throw new Error('e-IDStack did not return a schemaId; inspect the tenant before retrying setup.');
    }
    console.log(`IDS_AUTH_SCHEMA_ID=${schemaId}`);
  }

  const credentialDefinition = await idsService.createCredentialDefinition({
    schemaId,
    tag: 'auth',
  });
  const credentialDefinitionId = credentialDefinition.credentialDefinitionId || credentialDefinition.id;
  if (!credentialDefinitionId) {
    throw new Error(
      `Auth schema ${schemaId} was created, but e-IDStack did not return a credentialDefinitionId. Do not rerun schema creation.`
    );
  }
  console.log(`IDS_AUTH_CREDENTIAL_DEFINITION_ID=${credentialDefinitionId}`);
}

setupAuthProfile().catch((err) => {
  console.error('e-IDStack auth profile setup failed:', err.message);
  process.exitCode = 1;
});
