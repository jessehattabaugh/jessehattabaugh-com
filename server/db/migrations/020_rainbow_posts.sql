-- Additive migration: Rainbow Hour photo posts, replies, and likes.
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
