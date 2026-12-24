-- Migration 008: Permanent (hard) user deletion while preserving institutional
-- records (certificates, templates, verification logs) and log immutability.

-- 1. Change RESTRICT foreign keys on user references to nullable ON DELETE SET NULL
--    so permanently deleting a user never fails or falls back to soft-deletion.
ALTER TABLE certificate_templates
  ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE certificate_templates
  DROP CONSTRAINT IF EXISTS certificate_templates_created_by_fkey;
ALTER TABLE certificate_templates
  ADD CONSTRAINT certificate_templates_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE credentials
  ALTER COLUMN issuer_id DROP NOT NULL,
  ALTER COLUMN holder_id DROP NOT NULL;
ALTER TABLE credentials
  DROP CONSTRAINT IF EXISTS credentials_issuer_id_fkey,
  DROP CONSTRAINT IF EXISTS credentials_holder_id_fkey;
ALTER TABLE credentials
  ADD CONSTRAINT credentials_issuer_id_fkey
  FOREIGN KEY (issuer_id) REFERENCES users(id) ON DELETE SET NULL,
  ADD CONSTRAINT credentials_holder_id_fkey
  FOREIGN KEY (holder_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE verification_logs
  ALTER COLUMN verifier_id DROP NOT NULL;
ALTER TABLE verification_logs
  DROP CONSTRAINT IF EXISTS verification_logs_verifier_id_fkey;
ALTER TABLE verification_logs
  ADD CONSTRAINT verification_logs_verifier_id_fkey
  FOREIGN KEY (verifier_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ids_verification_requests
  ALTER COLUMN verifier_id DROP NOT NULL;
ALTER TABLE ids_verification_requests
  DROP CONSTRAINT IF EXISTS ids_verification_requests_verifier_id_fkey;
ALTER TABLE ids_verification_requests
  ADD CONSTRAINT ids_verification_requests_verifier_id_fkey
  FOREIGN KEY (verifier_id) REFERENCES users(id) ON DELETE SET NULL;

-- 2. Keep audit_logs and failed_verification_logs strictly immutable against
--    deletes and content edits, while permitting PostgreSQL's ON DELETE SET NULL
--    FK action when the referenced user row no longer exists in users.
CREATE OR REPLACE FUNCTION prevent_immutable_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'audit_logs' THEN
    IF OLD.user_id IS NOT NULL
       AND NEW.user_id IS NULL
       AND NEW.id IS NOT DISTINCT FROM OLD.id
       AND NEW.action IS NOT DISTINCT FROM OLD.action
       AND NEW.resource_type IS NOT DISTINCT FROM OLD.resource_type
       AND NEW.resource_id IS NOT DISTINCT FROM OLD.resource_id
       AND NEW.result IS NOT DISTINCT FROM OLD.result
       AND NEW.metadata IS NOT DISTINCT FROM OLD.metadata
       AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
       AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.user_id) THEN
      RETURN NEW;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'failed_verification_logs' THEN
    IF OLD.verifier_id IS NOT NULL
       AND NEW.verifier_id IS NULL
       AND NEW.id IS NOT DISTINCT FROM OLD.id
       AND NEW.verification_log_id IS NOT DISTINCT FROM OLD.verification_log_id
       AND NEW.credential_id IS NOT DISTINCT FROM OLD.credential_id
       AND NEW.failure_reason IS NOT DISTINCT FROM OLD.failure_reason
       AND NEW.failure_category IS NOT DISTINCT FROM OLD.failure_category
       AND NEW.correlation_id IS NOT DISTINCT FROM OLD.correlation_id
       AND NEW.diagnostic_info IS NOT DISTINCT FROM OLD.diagnostic_info
       AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
       AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.verifier_id) THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Audit and failed verification log records are immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

-- 3. Permanently purge any previously soft-deleted (archived) users so their
--    records and student profiles (roll/registration numbers) are freed for re-enrollment.
DELETE FROM users WHERE archived_at IS NOT NULL;

INSERT INTO schema_migrations (version)
VALUES ('008_permanent_user_deletion')
ON CONFLICT (version) DO NOTHING;
