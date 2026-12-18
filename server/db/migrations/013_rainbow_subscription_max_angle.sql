-- Store each subscriber's preferred maximum sun altitude (degrees, 10–42) for Rainbow Hour alerts.
-- Nullable so existing rows fall back to the app default without rewriting old subscriptions.
ALTER TABLE rainbow_subscriptions ADD COLUMN max_sun_angle INTEGER;
