-- Additive migration: human-readable slugs for Jessages post URLs.
ALTER TABLE messages ADD COLUMN slug TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_slug
  ON messages(slug) WHERE slug IS NOT NULL;
