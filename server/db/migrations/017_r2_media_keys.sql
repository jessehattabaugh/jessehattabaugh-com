-- Additive migration: store R2 object keys alongside legacy D1 BLOB columns.
ALTER TABLE message_media ADD COLUMN r2_key TEXT;
ALTER TABLE message_link_previews ADD COLUMN image_r2_key TEXT;
ALTER TABLE light_photos ADD COLUMN r2_key TEXT;
