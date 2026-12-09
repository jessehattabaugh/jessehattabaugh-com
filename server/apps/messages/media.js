/** Validate and sanitize uploaded photos and videos by magic bytes, and chunk for D1 storage. */

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MAX_VIDEO_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_OG_IMAGE_BYTES = 500 * 1024; // 500 KiB
export const MEDIA_CHUNK_BYTES = 512 * 1024; // 512 KiB per D1 row

const decoder = new TextDecoder();

/**
 * Validate a JPEG/PNG/WebP/GIF image by bytes and strip EXIF/XMP/IPTC metadata
 * from JPEG, PNG, and WebP so GPS/camera metadata is never published.
 * @param {ArrayBuffer} buffer
 * @param {number} [maxBytes]
 * @returns {{ kind: 'image', mime: string, bytes: Uint8Array } | null}
 */
export function cleanRasterImage(buffer, maxBytes = MAX_IMAGE_BYTES) {
	const bytes = new Uint8Array(buffer);
	if (bytes.length < 16 || bytes.length > maxBytes) { return null; }

	// GIF87a / GIF89a
	const gifHeader = decoder.decode(bytes.slice(0, 6));
	if ((gifHeader === 'GIF87a' || gifHeader === 'GIF89a') && bytes.at(-1) === 0x3b) {
		return { kind: 'image', mime: 'image/gif', bytes };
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

/**
 * Validate an MP4, QuickTime MOV, or WebM video by magic bytes.
 * @param {ArrayBuffer} buffer
 * @returns {{ kind: 'video', mime: string, bytes: Uint8Array } | null}
 */
export function validateVideo(buffer) {
	const bytes = new Uint8Array(buffer);
	if (bytes.length < 16 || bytes.length > MAX_VIDEO_BYTES) { return null; }
	// ISO Base Media File Format (MP4 / QuickTime MOV): box size (4) + 'ftyp' (4) + major brand (4)
	if (decoder.decode(bytes.slice(4, 8)) === 'ftyp') {
		const brand = decoder.decode(bytes.slice(8, 12));
		const mime = brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
		return { kind: 'video', mime, bytes };
	}
	// WebM / Matroska EBML header
	if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
		return { kind: 'video', mime: 'video/webm', bytes };
	}
	return null;
}

/**
 * Validate an uploaded photo or video by bytes.
 * @param {ArrayBuffer} buffer
 * @returns {{ kind: 'image' | 'video', mime: string, bytes: Uint8Array } | null}
 */
export function validateMedia(buffer) {
	return cleanRasterImage(buffer, MAX_IMAGE_BYTES) ?? validateVideo(buffer);
}

/**
 * Split media bytes into bounded D1 chunks.
 * @param {Uint8Array} bytes
 * @param {number} [chunkSize]
 * @returns {Uint8Array[]}
 */
export function splitMediaChunks(bytes, chunkSize = MEDIA_CHUNK_BYTES) {
	/** @type {Uint8Array[]} */
	const chunks = [];
	for (let offset = 0; offset < bytes.length; offset += chunkSize) {
		chunks.push(bytes.slice(offset, Math.min(offset + chunkSize, bytes.length)));
	}
	return chunks;
}

/**
 * Parse a single HTTP byte Range header (e.g. `bytes=0-1023`).
 * @param {string | null} header
 * @param {number} totalSize
 * @returns {{ start: number, end: number } | 'unsatisfiable' | null}
 */
export function parseByteRange(header, totalSize) {
	if (!header || !header.startsWith('bytes=') || totalSize <= 0) { return null; }
	const spec = header.slice(6).split(',')[0]?.trim() ?? '';
	const match = /^(\d*)-(\d*)$/.exec(spec);
	if (!match) { return null; }
	const [, startRaw, endRaw] = match;
	if (!startRaw && !endRaw) { return null; }
	let start;
	let end = totalSize - 1;
	if (!startRaw) {
		const suffix = Number(endRaw);
		if (!Number.isInteger(suffix) || suffix <= 0) { return 'unsatisfiable'; }
		start = Math.max(0, totalSize - suffix);
	} else {
		start = Number(startRaw);
		end = endRaw ? Math.min(Number(endRaw), totalSize - 1) : totalSize - 1;
	}
	if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= totalSize || end < start) {
		return 'unsatisfiable';
	}
	return { start, end };
}
