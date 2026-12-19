/** Detect supported raster image formats by magic bytes and strip EXIF/XMP/IPTC metadata. */

const decoder = new TextDecoder();

/**
 * Validate a JPEG/PNG/WebP (and optionally GIF) image by bytes and strip
 * metadata segments so GPS/camera tags are never published.
 * @param {ArrayBuffer} buffer
 * @param {{ maxBytes: number, allowGif?: boolean }} options
 * @returns {{ kind: 'image', mime: string, bytes: Uint8Array } | null}
 */
export function cleanRasterImage(buffer, { maxBytes, allowGif = false }) {
	const bytes = new Uint8Array(buffer);
	if (bytes.length < 16 || bytes.length > maxBytes) { return null; }

	if (allowGif) {
		const gifHeader = decoder.decode(bytes.slice(0, 6));
		if ((gifHeader === 'GIF87a' || gifHeader === 'GIF89a') && bytes.at(-1) === 0x3b) {
			return { kind: 'image', mime: 'image/gif', bytes };
		}
	}

	/** @type {Uint8Array[]} */
	const parts = [];
	let mime;
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9) {
		mime = 'image/jpeg';
		parts.push(bytes.slice(0, 2));
		let offset = 2;
		let sawSos = false;
		while (offset < bytes.length) {
			if (bytes[offset] !== 0xff) { return null; }
			while (offset < bytes.length && bytes[offset] === 0xff) { offset++; }
			if (offset >= bytes.length) { return null; }
			const marker = bytes[offset++];
			if (marker === 0xda) {
				parts.push(bytes.slice(offset - 2));
				sawSos = true;
				break;
			}
			if (marker === 0xd9) { return null; }
			if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
				parts.push(new Uint8Array([0xff, marker]));
				continue;
			}
			if (offset + 2 > bytes.length) { return null; }
			const length = (bytes[offset] << 8) | bytes[offset + 1];
			if (length < 2 || length > bytes.length - offset) { return null; }
			if (![0xe1, 0xed, 0xfe].includes(marker)) {
				parts.push(new Uint8Array([0xff, marker]), bytes.slice(offset, offset + length));
			}
			offset += length;
		}
		if (!sawSos) { return null; }
	} else if (bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10') {
		mime = 'image/png';
		parts.push(bytes.slice(0, 8));
		let offset = 8;
		let ended = false;
		const view = new DataView(buffer);
		while (offset + 12 <= bytes.length) {
			const length = view.getUint32(offset);
			const type = decoder.decode(bytes.slice(offset + 4, offset + 8));
			if (length > bytes.length - offset - 12) { return null; }
			// Preserve critical pixel chunks and transparency; discard text/EXIF/location metadata.
			if (['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS'].includes(type)) {
				parts.push(bytes.slice(offset, offset + length + 12));
			}
			offset += length + 12;
			if (type === 'IEND') {
				ended = true;
				break;
			}
		}
		if (!ended) { return null; }
	} else if (decoder.decode(bytes.slice(0, 4)) === 'RIFF' && decoder.decode(bytes.slice(8, 12)) === 'WEBP') {
		mime = 'image/webp';
		parts.push(bytes.slice(0, 12));
		const view = new DataView(buffer);
		let offset = 12;
		let hasBitstream = false;
		while (offset + 8 <= bytes.length) {
			const type = decoder.decode(bytes.slice(offset, offset + 4));
			const size = view.getUint32(offset + 4, true);
			const padded = size + (size % 2);
			if (padded > bytes.length - offset - 8) { return null; }
			const end = offset + 8 + padded;
			if (type === 'VP8 ' || type === 'VP8L' || type === 'ANIM') { hasBitstream = true; }
			if (type !== 'EXIF' && type !== 'XMP ') {
				const chunk = bytes.slice(offset, end);
				if (type === 'VP8X') {
					if (size < 10 || chunk.length < 18) { return null; }
					chunk[8] &= ~0x0c;
				}
				parts.push(chunk);
			}
			offset = end;
		}
		if (offset !== bytes.length || !hasBitstream) { return null; }
	} else {
		return null;
	}

	const cleaned = new Uint8Array(parts.reduce((sum, part) => { return sum + part.length; }, 0));
	let offset = 0;
	for (const part of parts) {
		cleaned.set(part, offset);
		offset += part.length;
	}
	if (mime === 'image/webp') {
		new DataView(cleaned.buffer).setUint32(4, cleaned.length - 8, true);
	}
	return { kind: 'image', mime, bytes: cleaned };
}
