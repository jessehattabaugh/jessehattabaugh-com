/** Generate public identity assets at build time; the Worker serves static files. */
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

/** Square crop centered on the subject's nose (900, 1020) in portrait.jpeg (1806x2272). */
const PORTRAIT_CROP = { left: 140, top: 260, width: 1520, height: 1520 };
export const PORTRAIT_DIMENSIONS = { width: 640, height: 805 };
export const PROFILE_AVATAR_SIZE = 256;

/** Gentle trim on site-icon.webp (1024x1024) keeping the full ring and floating bubbles uncropped. */
const GLOBE_ICON_CROP = { left: 40, top: 40, width: 944, height: 944 };

export function readPortraitSource() {
	return readFile(new URL('./artwork/portrait.jpeg', import.meta.url));
}

export function readGlobeSource() {
	return readFile(new URL('./artwork/site-icon.webp', import.meta.url));
}

function readBackdropSvg() {
	return readFile(new URL('./artwork/site-icon-backdrop.svg', import.meta.url));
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

/** Opaque square site icon preserving the safe margin for maskable/touch variants.
 * @param {Buffer} [source]
 */
export async function siteIconSource(source) {
	const [globe, backdrop] = await Promise.all([
		source ?? readGlobeSource(),
		readBackdropSvg(),
	]);
	const layer = await sharp(globe).resize(512, 512).png().toBuffer();
	return sharp(backdrop)
		.resize(512, 512)
		.composite([{ input: layer }])
		.png()
		.toBuffer();
}

/** The site's transparent uncropped favicon embeds pixels so SVG image loading is self-contained.
 * @param {Buffer} [source]
 */
export async function siteIcon(source) {
	const [globe, artwork] = await Promise.all([
		source ?? readGlobeSource(),
		readFile(new URL('./artwork/site-icon.svg', import.meta.url), 'utf8'),
	]);
	const thumbnail = await sharp(globe)
		.extract(GLOBE_ICON_CROP)
		.resize(128, 128)
		.png({ compressionLevel: 9 })
		.toBuffer();
	return artwork.replace('{{globe}}', thumbnail.toString('base64'));
}
