-- Store intrinsic dimensions for uploaded media and OpenGraph preview images to prevent CLS.
-- Nullable so existing rows continue working without backfilling.
ALTER TABLE message_media ADD COLUMN width INTEGER;
ALTER TABLE message_media ADD COLUMN height INTEGER;
ALTER TABLE message_link_previews ADD COLUMN image_width INTEGER;
ALTER TABLE message_link_previews ADD COLUMN image_height INTEGER;
