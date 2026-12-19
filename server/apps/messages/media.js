/** Validate and sanitize uploaded photos and videos by magic bytes, and chunk for D1 storage. */
import { cleanRasterImage as sanitizeRasterImage } from '../../media/image.js';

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
	return sanitizeRasterImage(buffer, { maxBytes, allowGif: true });
}

/**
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
 * @param {ArrayBuffer} buffer
 * @returns {{ kind: 'image' | 'video', mime: string, bytes: Uint8Array } | null}
 */
export function validateMedia(buffer) {
	return cleanRasterImage(buffer, MAX_IMAGE_BYTES) ?? validateVideo(buffer);
}

/**
 * Chunk into 512 KiB rows to stay below D1's per-row/statement blob limits for up to 10 MiB video.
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
