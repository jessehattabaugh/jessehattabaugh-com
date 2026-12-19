-- Additive performance indexes matching active query predicates.
CREATE INDEX IF NOT EXISTS idx_crunch_workouts_owner_created
	ON crunch_workouts(owner, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crunch_meals_owner_created
	ON crunch_meals(owner, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_light_posts_status_created
	ON light_posts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_created
	ON messages(created_at DESC);
