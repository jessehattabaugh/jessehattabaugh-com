-- Additive migration: persist user-selected 0-100% Rainbow Score notification threshold.
ALTER TABLE rainbow_subscriptions ADD COLUMN score_threshold INTEGER;
