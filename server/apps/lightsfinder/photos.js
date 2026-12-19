/** Detect supported raster files by bytes and strip metadata so GPS EXIF is never published.
 * Photos currently live in branch-isolated D1; migrate to branch-isolated R2 before large-scale usage. */
import { cleanRasterImage } from '../../media/image.js';

const MAX_PHOTO_BYTES = 750_000;

/** @param {ArrayBuffer} buffer */
export function cleanPhoto(buffer) {
	const cleaned = cleanRasterImage(buffer, { maxBytes: MAX_PHOTO_BYTES, allowGif: false });
	if (!cleaned) { return null; }
	return { mime: cleaned.mime, image: /** @type {ArrayBuffer} */ (cleaned.bytes.buffer) };
}
