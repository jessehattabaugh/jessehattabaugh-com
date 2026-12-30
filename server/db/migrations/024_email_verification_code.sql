-- 024: store 6-digit verification code hashes separately from high-entropy link tokens
-- and track failed code attempts to throttle brute-force guessing.
ALTER TABLE email_verifications ADD COLUMN code_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_email_verifications_code_hash
  ON email_verifications(code_hash) WHERE code_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS email_code_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  client_key TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_email_code_attempts_key_created
  ON email_code_attempts(client_key, created_at);
