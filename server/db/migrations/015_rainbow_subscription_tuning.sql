-- Store each subscriber's optional altitude and rainbow forecast tuning preferences.
-- Nullable so existing rows fall back to app defaults without rewriting old subscriptions.
ALTER TABLE rainbow_subscriptions ADD COLUMN altitude_m INTEGER;
ALTER TABLE rainbow_subscriptions ADD COLUMN rain_radius_mi INTEGER;
ALTER TABLE rainbow_subscriptions ADD COLUMN max_sun_cloud_pct INTEGER;
ALTER TABLE rainbow_subscriptions ADD COLUMN min_rain_prob_pct INTEGER;
