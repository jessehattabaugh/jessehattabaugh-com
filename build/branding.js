/** Generate public identity assets at build time; the Worker serves static files. */
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

export async function avatarSource() {
	return readFile(new URL('./artwork/avatar.png', import.meta.url));
}

/** The site's circular favicon embeds pixels so SVG image loading is self-contained.
 * @param {Uint8Array} avatar
 */
export async function portraitIcon(avatar) {
	const thumbnail = await sharp(avatar).resize(128, 128).png({ palette: true, colours: 128 }).toBuffer();
	const artwork = await readFile(new URL('./artwork/portrait.svg', import.meta.url), 'utf8');
	return artwork.replace('{{portrait}}', thumbnail.toString('base64'));
}
