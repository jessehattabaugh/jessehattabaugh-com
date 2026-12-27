-- Additive migration: non-GPS camera and exposure EXIF metadata for post images.
ALTER TABLE message_media ADD COLUMN exif_json TEXT;
ALTER TABLE rainbow_posts ADD COLUMN photo_exif_json TEXT;
