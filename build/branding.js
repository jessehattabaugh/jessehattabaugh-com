/** Generate public identity assets at build time; the Worker serves static files. */
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

/** Square crop centered on the subject's nose (900, 1020) in portrait.jpeg (1806x2272). */
const PORTRAIT_CROP = { left: 140, top: 260, width: 1520, height: 1520 };
export const PORTRAIT_DIMENSIONS = { width: 640, height: 805 };
export const PROFILE_AVATAR_SIZE = 256;

export function readPortraitSource() {
	return readFile(new URL('./artwork/portrait.jpeg', import.meta.url));
}

/** @param {Buffer} [source] */
export async function avatarSource(source) {
	const jpeg = source ?? await readPortraitSource();
	return sharp(jpeg).extract(PORTRAIT_CROP).png().toBuffer();
}

/** @param {Buffer} [source] */
export async function portraitPhoto(source) {
	const jpeg = source ?? await readPortraitSource();
	return sharp(jpeg)
		.resize(PORTRAIT_DIMENSIONS.width, PORTRAIT_DIMENSIONS.height)
		.webp({ quality: 82 })
		.toBuffer();
}

/** @param {Uint8Array} avatar */
export function profileAvatarPhoto(avatar) {
	return sharp(avatar)
		.resize(PROFILE_AVATAR_SIZE, PROFILE_AVATAR_SIZE)
		.webp({ quality: 82 })
		.toBuffer();
}

/** The site's circular favicon embeds pixels so SVG image loading is self-contained.
 * @param {Uint8Array} avatar
 */
export async function portraitIcon(avatar) {
	const thumbnail = await sharp(avatar).resize(128, 128).png({ palette: true, colours: 128 }).toBuffer();
	const artwork = await readFile(new URL('./artwork/portrait.svg', import.meta.url), 'utf8');
	return artwork.replace('{{portrait}}', thumbnail.toString('base64'));
}
