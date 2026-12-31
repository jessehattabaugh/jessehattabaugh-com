-- Canonical schema reference; migrations are the mechanism of change.

-- Unused since the Messages app replaced the legacy contact form, but the
-- table still exists in production — migrations are additive-only.
CREATE TABLE IF NOT EXISTS contact_messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  email      TEXT    NOT NULL,
  message    TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id             TEXT    PRIMARY KEY,
  display_name   TEXT    NOT NULL,
  is_owner       INTEGER NOT NULL DEFAULT 0,
  email          TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email
  ON users(email) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS passkeys (
  id         TEXT    PRIMARY KEY,  -- credential ID (base64url)
  user_id    TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT    NOT NULL,     -- uncompressed EC point base64url (0x04||x||y)
  counter    INTEGER NOT NULL DEFAULT 0,
  transports TEXT,                 -- JSON array e.g. '["internal","hybrid"]'
  backed_up  INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auth_challenges (
  id         TEXT    PRIMARY KEY,
  challenge  TEXT    NOT NULL,  -- base64url random bytes
  user_id    TEXT    REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT    NOT NULL DEFAULT 'register',
  payload    TEXT,
  expires_at INTEGER NOT NULL  -- Unix timestamp ms
);

CREATE INDEX IF NOT EXISTS idx_auth_challenges_expires
  ON auth_challenges(expires_at);

-- One conversation per visitor (1:1 with Jesse)
CREATE TABLE IF NOT EXISTS conversations (
  id              TEXT PRIMARY KEY,
  visitor_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content         TEXT NOT NULL,
  slug            TEXT,
  verified_at     TEXT, -- NULL until the sender proves ownership
  verification_id TEXT, -- anonymous submission's email proof (not an identity)
  is_public       INTEGER DEFAULT 0,
  published_at    TEXT,
  reply_to_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS message_media (
  id         TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK(kind IN ('image', 'video')),
  mime       TEXT NOT NULL,
  byte_size  INTEGER NOT NULL,
  alt        TEXT NOT NULL DEFAULT '',
  width      INTEGER,
  height     INTEGER,
  r2_key     TEXT,
  exif_json  TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS message_media_chunks (
  media_id    TEXT NOT NULL REFERENCES message_media(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  data        BLOB NOT NULL,
  PRIMARY KEY(media_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS message_link_previews (
  id           TEXT PRIMARY KEY,
  message_id   TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  url          TEXT NOT NULL,
  title        TEXT NOT NULL DEFAULT '',
  description  TEXT NOT NULL DEFAULT '',
  site_name    TEXT NOT NULL DEFAULT '',
  image_mime   TEXT,
  image_blob   BLOB,
  image_r2_key TEXT,
  image_width  INTEGER,
  image_height INTEGER,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS message_likes (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(message_id, user_id)
);

CREATE TABLE IF NOT EXISTS jessages_feed_subscriptions (
  id         TEXT PRIMARY KEY,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS email_verifications (
  id         TEXT    PRIMARY KEY,  -- single-use verification link token
  code_hash  TEXT,                 -- SHA-256 base64url digest of the 6-digit email code
  user_id    TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      TEXT    NOT NULL,
  purpose    TEXT    NOT NULL DEFAULT 'register',
  payload    TEXT,
  expires_at INTEGER NOT NULL,     -- Unix timestamp ms
  consumed_at INTEGER,             -- Unix timestamp ms when the token was used (single-use)
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_email_verifications_user
  ON email_verifications(user_id);
CREATE INDEX IF NOT EXISTS idx_email_verifications_expires
  ON email_verifications(expires_at);
CREATE INDEX IF NOT EXISTS idx_email_verifications_code_hash
  ON email_verifications(code_hash) WHERE code_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_verifications_active_code_hash
  ON email_verifications(code_hash)
  WHERE code_hash IS NOT NULL AND consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS email_code_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  client_key TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_email_code_attempts_key_created
  ON email_code_attempts(client_key, created_at);

CREATE INDEX IF NOT EXISTS idx_messages_conversation
  ON messages(conversation_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_slug
  ON messages(slug) WHERE slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_verification ON messages(verification_id);
CREATE INDEX IF NOT EXISTS idx_messages_public
  ON messages(is_public, published_at DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_reply_to
  ON messages(reply_to_message_id, is_public, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_created
  ON messages(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_message_media_message
  ON message_media(message_id);
CREATE INDEX IF NOT EXISTS idx_message_link_previews_message
  ON message_link_previews(message_id);
CREATE INDEX IF NOT EXISTS idx_message_likes_user
  ON message_likes(user_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user
  ON push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_passkeys_user
  ON passkeys(user_id);

-- Rainbow Hour app: Web Push subscriptions keyed by endpoint, linked to signed-in users.
-- Coordinates are rounded to 2 decimals (~1 km) before storage.
CREATE TABLE IF NOT EXISTS rainbow_subscriptions (
  id               TEXT PRIMARY KEY,
  user_id          TEXT    REFERENCES users(id) ON DELETE CASCADE,
  endpoint         TEXT    NOT NULL UNIQUE,
  p256dh           TEXT    NOT NULL,
  auth             TEXT    NOT NULL,
  latitude         REAL    NOT NULL,
  longitude        REAL    NOT NULL,
  timezone         TEXT    NOT NULL,
  max_sun_angle    INTEGER,
  altitude_m       INTEGER,
  rain_radius_mi   INTEGER,
  max_sun_cloud_pct INTEGER,
  min_rain_prob_pct INTEGER,
  score_threshold  INTEGER,
  last_notified_at INTEGER,
  created_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rainbow_subscriptions_user
  ON rainbow_subscriptions(user_id);

-- Duplicates the implicit UNIQUE index on endpoint; keep until a dedicated cleanup migration.
CREATE INDEX IF NOT EXISTS idx_rainbow_subscriptions_endpoint
  ON rainbow_subscriptions(endpoint);

CREATE TABLE IF NOT EXISTS rainbow_posts (
	id               TEXT    PRIMARY KEY,
	user_id          TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	reply_to_post_id TEXT    REFERENCES rainbow_posts(id) ON DELETE CASCADE,
	content          TEXT    NOT NULL DEFAULT '',
	latitude         REAL    CHECK(latitude IS NULL OR (latitude BETWEEN -90 AND 90)),
	longitude        REAL    CHECK(longitude IS NULL OR (longitude BETWEEN -180 AND 180)),
	taken_at         TEXT,
	photo_mime       TEXT,
	photo_byte_size  INTEGER,
	photo_alt        TEXT    NOT NULL DEFAULT '',
	photo_width      INTEGER,
	photo_height     INTEGER,
	photo_r2_key     TEXT,
	photo_exif_json  TEXT,
	created_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_rainbow_posts_feed
	ON rainbow_posts(reply_to_post_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rainbow_posts_user
	ON rainbow_posts(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS rainbow_post_likes (
	post_id    TEXT NOT NULL REFERENCES rainbow_posts(id) ON DELETE CASCADE,
	user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	PRIMARY KEY(post_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_rainbow_post_likes_user
	ON rainbow_post_likes(user_id);
-- Small, bounded photos use the same isolated D1 binding as their posts.
CREATE TABLE IF NOT EXISTS light_photos (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	mime TEXT NOT NULL,
	image BLOB NOT NULL,
	r2_key TEXT,
	created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_light_photos_user_created ON light_photos(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_light_photos_created ON light_photos(created_at, id);
CREATE TABLE IF NOT EXISTS light_posts (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	photo_id TEXT NOT NULL UNIQUE REFERENCES light_photos(id) ON DELETE CASCADE,
	title TEXT NOT NULL,
	description TEXT NOT NULL,
	address TEXT NOT NULL,
	address_key TEXT NOT NULL,
	county TEXT NOT NULL,
	state TEXT NOT NULL,
	country TEXT NOT NULL,
	lat REAL NOT NULL CHECK(lat BETWEEN -85 AND 85),
	lon REAL NOT NULL CHECK(lon BETWEEN -180 AND 180),
	holiday TEXT NOT NULL,
	season INTEGER NOT NULL,
	observed TEXT NOT NULL,
	ends TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','gone','hidden')),
	created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_light_season ON light_posts(holiday, season, status, lat, lon);
CREATE INDEX IF NOT EXISTS idx_light_author ON light_posts(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_light_posts_status_created ON light_posts(status, created_at DESC);
CREATE TABLE IF NOT EXISTS light_ratings (
	post_id TEXT NOT NULL REFERENCES light_posts(id) ON DELETE CASCADE,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	score INTEGER NOT NULL CHECK(score BETWEEN 1 AND 5),
	PRIMARY KEY(post_id, user_id)
);
CREATE TABLE IF NOT EXISTS light_reports (
	post_id TEXT NOT NULL REFERENCES light_posts(id) ON DELETE CASCADE,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	reason TEXT NOT NULL CHECK(reason IN ('spam','gone')),
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	PRIMARY KEY(post_id, user_id)
);
-- Device-scoped, anonymous workout ledger. Unique IDs make retries harmless.
CREATE TABLE IF NOT EXISTS crunch_workouts (
	owner TEXT NOT NULL,
	id TEXT NOT NULL,
	reps INTEGER NOT NULL CHECK(reps BETWEEN 1 AND 1000),
	style TEXT NOT NULL CHECK(style IN ('standard', 'twist')),
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	PRIMARY KEY(owner, id)
);
CREATE INDEX IF NOT EXISTS idx_crunch_workouts_owner_created ON crunch_workouts(owner, created_at DESC);
CREATE TABLE IF NOT EXISTS crunch_meals (
	owner TEXT NOT NULL,
	id TEXT NOT NULL,
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	PRIMARY KEY(owner, id)
);
CREATE INDEX IF NOT EXISTS idx_crunch_meals_owner_created ON crunch_meals(owner, created_at DESC);

-- Shared reverse-geocoding cache keyed by 2-decimal (~1.1 km) coordinate bucket.
CREATE TABLE IF NOT EXISTS geocode_cache (
	coord_key  TEXT    PRIMARY KEY,
	label      TEXT,
	updated_at INTEGER NOT NULL
);

-- Application-wide upstream reverse-geocoding throttle (one row per upstream origin).
CREATE TABLE IF NOT EXISTS geocode_rate_limit (
	key          TEXT    PRIMARY KEY,
	next_allowed INTEGER NOT NULL
);
