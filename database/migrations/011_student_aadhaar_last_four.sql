-- Migration 011: Add aadhaar_last_four to student_profiles
-- Allows admins to record a student's Aadhaar last 4 digits during enrollment
-- so the Issue Certificate form can auto-fill it for registered students.

ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS aadhaar_last_four VARCHAR(4)
  CHECK (aadhaar_last_four IS NULL OR aadhaar_last_four ~ '^\d{4}$');

INSERT INTO schema_migrations (version)
VALUES ('011_student_aadhaar_last_four')
ON CONFLICT (version) DO NOTHING;
