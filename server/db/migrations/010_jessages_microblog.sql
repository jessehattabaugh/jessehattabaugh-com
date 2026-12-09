-- Jessages microblogging: public feed flags, chunked photo/video media,
-- OpenGraph link previews, and anonymous feed push subscriptions.

ALTER TABLE messages ADD COLUMN is_public INTEGER DEFAULT 0;
ALTER TABLE messages ADD COLUMN published_at TEXT;

CREATE INDEX IF NOT EXISTS idx_messages_public
  ON messages(is_public, published_at DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS message_media (
  id         TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK(kind IN ('image', 'video')),
  mime       TEXT NOT NULL,
  byte_size  INTEGER NOT NULL,
  alt        TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_message_media_message
  ON message_media(message_id);

CREATE TABLE IF NOT EXISTS message_media_chunks (
  media_id    TEXT NOT NULL REFERENCES message_media(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  data        BLOB NOT NULL,
  PRIMARY KEY(media_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS message_link_previews (
  id          TEXT PRIMARY KEY,
  message_id  TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  url         TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  site_name   TEXT NOT NULL DEFAULT '',
  image_mime  TEXT,
  image_blob  BLOB,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_message_link_previews_message
  ON message_link_previews(message_id);

CREATE TABLE IF NOT EXISTS jessages_feed_subscriptions (
  id         TEXT PRIMARY KEY,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
