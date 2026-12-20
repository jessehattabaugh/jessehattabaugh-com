/** Detect supported raster files by bytes and strip metadata so GPS EXIF is never published.
 * New photos are stored in branch-isolated R2; legacy D1 BLOB reads remain supported. */
import { cleanRasterImage } from '../../media/image.js';

const MAX_PHOTO_BYTES = 750_000;

/** @param {ArrayBuffer} buffer */
export function cleanPhoto(buffer) {
	const cleaned = cleanRasterImage(buffer, { maxBytes: MAX_PHOTO_BYTES, allowGif: false });
	if (!cleaned) { return null; }
	return { mime: cleaned.mime, image: /** @type {ArrayBuffer} */ (cleaned.bytes.buffer) };
}
