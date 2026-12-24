-- Migration 009: Permanent (hard) deletions across Issuer, Holder, and Verifier
-- portals while keeping audit_logs and failed_verification_logs immutable.

-- 1. Allow permanent deletion of certificate templates while keeping issued
--    credentials intact (they retain their immutable template_snapshot/version).
ALTER TABLE credentials
  ALTER COLUMN template_id DROP NOT NULL;
ALTER TABLE credentials
  DROP CONSTRAINT IF EXISTS credentials_template_id_fkey;
ALTER TABLE credentials
  ADD CONSTRAINT credentials_template_id_fkey
  FOREIGN KEY (template_id) REFERENCES certificate_templates(id) ON DELETE SET NULL;

-- 2. Allow permanent deletion of verification_logs rows while keeping
--    failed_verification_logs intact for security monitoring.
ALTER TABLE failed_verification_logs
  ALTER COLUMN verification_log_id DROP NOT NULL;
ALTER TABLE failed_verification_logs
  DROP CONSTRAINT IF EXISTS failed_verification_logs_verification_log_id_fkey;
ALTER TABLE failed_verification_logs
  ADD CONSTRAINT failed_verification_logs_verification_log_id_fkey
  FOREIGN KEY (verification_log_id) REFERENCES verification_logs(id) ON DELETE SET NULL;

-- 3. Update immutability trigger so DELETE and content edits remain blocked,
--    while PostgreSQL's ON DELETE SET NULL FK actions are permitted when the
--    referenced parent row no longer exists.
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
    IF NEW.id IS NOT DISTINCT FROM OLD.id
       AND NEW.failure_reason IS NOT DISTINCT FROM OLD.failure_reason
       AND NEW.failure_category IS NOT DISTINCT FROM OLD.failure_category
       AND NEW.correlation_id IS NOT DISTINCT FROM OLD.correlation_id
       AND NEW.diagnostic_info IS NOT DISTINCT FROM OLD.diagnostic_info
       AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
       AND (
         NEW.verifier_id IS NOT DISTINCT FROM OLD.verifier_id
         OR (
           OLD.verifier_id IS NOT NULL
           AND NEW.verifier_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM users WHERE id = OLD.verifier_id)
         )
       )
       AND (
         NEW.credential_id IS NOT DISTINCT FROM OLD.credential_id
         OR (
           OLD.credential_id IS NOT NULL
           AND NEW.credential_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM credentials WHERE id = OLD.credential_id)
         )
       )
       AND (
         NEW.verification_log_id IS NOT DISTINCT FROM OLD.verification_log_id
         OR (
           OLD.verification_log_id IS NOT NULL
           AND NEW.verification_log_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM verification_logs WHERE id = OLD.verification_log_id)
         )
       )
       AND (
         NEW.verifier_id IS DISTINCT FROM OLD.verifier_id
         OR NEW.credential_id IS DISTINCT FROM OLD.credential_id
         OR NEW.verification_log_id IS DISTINCT FROM OLD.verification_log_id
       ) THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Audit and failed verification log records are immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

-- 4. Permanently purge previously soft-deleted / hidden portal records.
DELETE FROM credentials
  WHERE deleted_at IS NOT NULL OR holder_deleted_at IS NOT NULL;

DELETE FROM certificate_templates
  WHERE deleted_at IS NOT NULL;

DELETE FROM verification_logs
  WHERE hidden_by_verifier_at IS NOT NULL OR admin_deleted_at IS NOT NULL;

INSERT INTO schema_migrations (version)
VALUES ('009_permanent_portal_deletions')
ON CONFLICT (version) DO NOTHING;
