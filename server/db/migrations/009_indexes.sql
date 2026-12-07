-- Additive indexes to avoid full table scans on BLOB-heavy photo cleanup/limits
-- and opportunistic expiration sweeps.
CREATE INDEX IF NOT EXISTS idx_light_photos_user_created
	ON light_photos(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_light_photos_created
	ON light_photos(created_at, id);
CREATE INDEX IF NOT EXISTS idx_auth_challenges_expires
	ON auth_challenges(expires_at);
CREATE INDEX IF NOT EXISTS idx_email_verifications_expires
	ON email_verifications(expires_at);
