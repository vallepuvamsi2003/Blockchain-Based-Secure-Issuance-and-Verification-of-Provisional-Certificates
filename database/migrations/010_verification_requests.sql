-- Migration 010: Student-to-Verifier Certificate Verification Requests
-- Allows students to fill certificate details and request verification from a verifier.
-- After verifier approves the request, the verifier enters the credential ID to verify
-- and generates a QR code from the student-provided details.

CREATE TABLE IF NOT EXISTS verification_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  holder_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  verifier_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id UUID REFERENCES credentials(id) ON DELETE SET NULL,
  credential_identifier VARCHAR(128),
  student_name VARCHAR(255) NOT NULL,
  roll_number VARCHAR(64) NOT NULL,
  registration_number VARCHAR(64) NOT NULL DEFAULT '',
  degree VARCHAR(128) NOT NULL,
  branch VARCHAR(128) NOT NULL,
  academic_year VARCHAR(32) NOT NULL DEFAULT '',
  graduation_year INTEGER,
  cgpa NUMERIC(4,2),
  institution_name VARCHAR(255) NOT NULL DEFAULT '',
  issue_date DATE,
  notes TEXT NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewer_notes TEXT NOT NULL DEFAULT '',
  reviewed_at TIMESTAMPTZ,
  verified_credential_identifier VARCHAR(128),
  verified_at TIMESTAMPTZ,
  verification_status VARCHAR(48),
  created_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC')
);

CREATE INDEX IF NOT EXISTS idx_verification_requests_holder_id ON verification_requests(holder_id);
CREATE INDEX IF NOT EXISTS idx_verification_requests_verifier_id ON verification_requests(verifier_id);
CREATE INDEX IF NOT EXISTS idx_verification_requests_status ON verification_requests(status);
CREATE INDEX IF NOT EXISTS idx_verification_requests_created_at ON verification_requests(created_at DESC);

INSERT INTO schema_migrations (version)
VALUES ('010_verification_requests')
ON CONFLICT (version) DO NOTHING;
