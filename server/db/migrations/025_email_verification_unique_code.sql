-- 025: enforce atomic uniqueness of active 6-digit email verification code hashes
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_verifications_active_code_hash
  ON email_verifications(code_hash)
  WHERE code_hash IS NOT NULL AND consumed_at IS NULL;
