-- Link Rainbow Hour Web Push subscriptions to signed-in users.
-- Nullable so existing anonymous rows remain valid under additive migrations.
ALTER TABLE rainbow_subscriptions ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_rainbow_subscriptions_user
  ON rainbow_subscriptions(user_id);
