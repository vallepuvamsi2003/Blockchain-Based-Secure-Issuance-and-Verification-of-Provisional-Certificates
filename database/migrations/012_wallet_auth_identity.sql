-- Migration 012: e-IDStack Passwordless Wallet Authentication & Onboarding
-- Tracks wallet onboarding status on users and single-use e-IDStack auth sessions.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS wallet_status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (wallet_status IN ('PENDING', 'VERIFIED')),
  ADD COLUMN IF NOT EXISTS wallet_credential_exchange_id TEXT,
  ADD COLUMN IF NOT EXISTS wallet_offer_short_url TEXT,
  ADD COLUMN IF NOT EXISTS wallet_offer_status VARCHAR(64),
  ADD COLUMN IF NOT EXISTS wallet_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS wallet_identity_reference TEXT;

CREATE TABLE IF NOT EXISTS auth_proof_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  intended_role VARCHAR(32) NOT NULL CHECK (intended_role IN ('ADMIN', 'ISSUER', 'HOLDER', 'VERIFIER')),
  session_type VARCHAR(24) NOT NULL CHECK (session_type IN ('ISSUE_ONBOARDING', 'PROOF_LOGIN')),
  external_record_id VARCHAR(255) NOT NULL,
  short_url TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
  verified BOOLEAN,
  issuer_trusted BOOLEAN,
  revealed_attributes JSONB,
  failure_reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX IF NOT EXISTS idx_auth_proof_sessions_external
  ON auth_proof_sessions (external_record_id);
CREATE INDEX IF NOT EXISTS idx_auth_proof_sessions_user
  ON auth_proof_sessions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_proof_sessions_expires
  ON auth_proof_sessions (expires_at);

INSERT INTO schema_migrations (version)
VALUES ('012_wallet_auth_identity')
ON CONFLICT (version) DO NOTHING;
