CREATE TABLE IF NOT EXISTS message_likes (
	message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
	user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	created_at TEXT NOT NULL DEFAULT (datetime('now')),
	PRIMARY KEY(message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_message_likes_user
	ON message_likes(user_id);
