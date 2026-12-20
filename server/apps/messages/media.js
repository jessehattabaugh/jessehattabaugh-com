/** Validate and sanitize uploaded photos and videos by magic bytes, transcode large videos, and chunk for legacy D1 storage. */
import { cleanRasterImage as sanitizeRasterImage } from '../../media/image.js';
import { readBoundedStream } from '../../media/r2.js';
import { logError } from '../../log.js';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MAX_VIDEO_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_RAW_VIDEO_BYTES = 90 * 1024 * 1024; // 90 MiB (under Cloudflare Free zone 100 MB request body limit)
export const MAX_OG_IMAGE_BYTES = 500 * 1024; // 500 KiB
export const MEDIA_CHUNK_BYTES = 512 * 1024; // 512 KiB per D1 row

const decoder = new TextDecoder();

/**
 * Extract the first positive track display dimensions from an ISO BMFF (MP4/MOV) moov/trak/tkhd hierarchy.
 * @param {Uint8Array} bytes
 * @param {number} [start]
 * @param {number} [end]
 * @param {number} [depth]
 * @returns {{ width: number | null, height: number | null }}
 */
export function parseIsoBmffDimensions(bytes, start = 0, end = bytes.length, depth = 0) {
	if (depth > 3) { return { width: null, height: null }; }
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let offset = start;
	while (offset + 8 <= end) {
		let size = view.getUint32(offset, false);
		const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));
		let headerSize = 8;
		if (size === 1) {
			if (offset + 16 > end) { break; }
			const high = view.getUint32(offset + 8, false);
			const low = view.getUint32(offset + 12, false);
			if (high > 0x1fffff) { break; }
			size = high * 0x100000000 + low;
			headerSize = 16;
		} else if (size === 0) {
			size = end - offset;
		}
		if (size < headerSize || offset + size > end) { break; }
		const bodyStart = offset + headerSize;
		const bodyEnd = offset + size;
		if (type === 'moov' || type === 'trak') {
			const nested = parseIsoBmffDimensions(bytes, bodyStart, bodyEnd, depth + 1);
			if (nested.width && nested.height) { return nested; }
		} else if (type === 'tkhd' && bodyEnd - bodyStart >= 84) {
			const version = bytes[bodyStart];
			const widthOffset = version === 1 ? bodyStart + 88 : bodyStart + 76;
			const heightOffset = version === 1 ? bodyStart + 92 : bodyStart + 80;
			if (heightOffset + 4 <= bodyEnd) {
				const width = Math.round(view.getUint32(widthOffset, false) / 65536);
				const height = Math.round(view.getUint32(heightOffset, false) / 65536);
				if (width > 0 && width <= 65535 && height > 0 && height <= 65535) {
					return { width, height };
				}
			}
		}
		offset = bodyEnd;
	}
	return { width: null, height: null };
}

/**
 * Validate a JPEG/PNG/WebP/GIF image by bytes and strip EXIF/XMP/IPTC metadata
 * from JPEG, PNG, and WebP so GPS/camera metadata is never published.
 * @param {ArrayBuffer} buffer
 * @param {number} [maxBytes]
 * @returns {{ kind: 'image', mime: string, bytes: Uint8Array, width: number | null, height: number | null } | null}
 */
export function cleanRasterImage(buffer, maxBytes = MAX_IMAGE_BYTES) {
	return sanitizeRasterImage(buffer, { maxBytes, allowGif: true });
}

/**
 * @param {ArrayBuffer} buffer
 * @returns {{ kind: 'video', mime: string, bytes: Uint8Array, width: number | null, height: number | null } | null}
 */
export function validateVideo(buffer) {
	const bytes = new Uint8Array(buffer);
	if (bytes.length < 16 || bytes.length > MAX_VIDEO_BYTES) { return null; }
	// ISO Base Media File Format (MP4 / QuickTime MOV): box size (4) + 'ftyp' (4) + major brand (4)
	if (decoder.decode(bytes.slice(4, 8)) === 'ftyp') {
		const brand = decoder.decode(bytes.slice(8, 12));
		const mime = brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
		const dims = parseIsoBmffDimensions(bytes);
		return { kind: 'video', mime, bytes, ...dims };
	}
	// WebM / Matroska EBML header
	if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
		return { kind: 'video', mime: 'video/webm', bytes, width: null, height: null };
	}
	return null;
}

/**
 * Sniff whether an uploaded stream starts with supported image or video magic bytes.
 * @param {Uint8Array} bytes
 * @returns {{ kind: 'image' } | { kind: 'video', mime: 'video/mp4' | 'video/quicktime' | 'video/webm' } | null}
 */
export function sniffMediaKind(bytes) {
	if (bytes.byteLength < 12) { return null; }
	// GIF87a / GIF89a
	const gifHeader = decoder.decode(bytes.subarray(0, 6));
	if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') { return { kind: 'image' }; }
	// JPEG
	if (bytes[0] === 0xff && bytes[1] === 0xd8) { return { kind: 'image' }; }
	// PNG
	if (
		bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71
		&& bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10
	) {
		return { kind: 'image' };
	}
	// WebP
	if (decoder.decode(bytes.subarray(0, 4)) === 'RIFF' && decoder.decode(bytes.subarray(8, 12)) === 'WEBP') {
		return { kind: 'image' };
	}
	// ISO Base Media File Format (MP4 / QuickTime MOV)
	if (decoder.decode(bytes.subarray(4, 8)) === 'ftyp') {
		const brand = decoder.decode(bytes.subarray(8, 12));
		return { kind: 'video', mime: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4' };
	}
	// WebM / Matroska EBML header
	if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
		return { kind: 'video', mime: 'video/webm' };
	}
	return null;
}

/**
 * Attempt to transcode a large video (> 10 MiB) stored temporarily in R2 into a compact
 * H.264/AAC MP4 under 10 MiB using Cloudflare Media Transformations (`env.MEDIA`).
 * @param {import('../../types.js').Env} env
 * @param {string} tmpKey
 * @returns {Promise<{ ok: true, mime: 'video/mp4', bytes: Uint8Array, width: number | null, height: number | null } | { ok: false, reason: 'too-large' | 'unsupported' }>}
 */
export async function transcodeLargeVideo(env, tmpKey) {
	if (!env.MEDIA || !env.MEDIA_BUCKET) {
		return { ok: false, reason: 'unsupported' };
	}
	const profiles = [
		{ width: 1280, height: 720, fit: /** @type {const} */ ('scale-down') },
		{ width: 854, height: 480, fit: /** @type {const} */ ('scale-down') },
	];
	let exceededLimit = false;
	for (const profile of profiles) {
		/* eslint-disable no-await-in-loop */
		const source = await env.MEDIA_BUCKET.get(tmpKey);
		if (!source) { return { ok: false, reason: 'unsupported' }; }
		try {
			/** @type {import('@cloudflare/workers-types').MediaTransformationOutputOptions} */
			const outputOpts = { mode: 'video', audio: true };
			let response;
			try {
				response = await env.MEDIA.input(source.body)
					.transform(profile)
					.output(outputOpts)
					.response();
			} catch (err) {
				const code = err && typeof err === 'object' && 'code' in err ? Number(err.code) : 0;
				const msg = err instanceof Error ? err.message : String(err);
				if (code === 9401 && /duration/i.test(msg)) {
					const retrySource = await env.MEDIA_BUCKET.get(tmpKey);
					if (!retrySource) { return { ok: false, reason: 'unsupported' }; }
					response = await env.MEDIA.input(retrySource.body)
						.transform(profile)
						.output({ mode: 'video', audio: true, duration: '60s' })
						.response();
				} else {
					throw err;
				}
			}
			if (!response.ok || !response.body) {
				await response.body?.cancel();
				logError(new Error(`Media transformation HTTP ${response.status}`), {
					app: 'messages',
					operation: 'transcodeLargeVideo',
					status: response.status,
					profile,
				});
				return { ok: false, reason: 'unsupported' };
			}
			const bytes = await readBoundedStream(response.body, MAX_VIDEO_BYTES);
			if (!bytes) {
				exceededLimit = true;
				continue;
			}
			const validated = validateVideo(/** @type {ArrayBuffer} */ (bytes.buffer));
			if (!validated) {
				return { ok: false, reason: 'unsupported' };
			}
			return {
				ok: true,
				mime: 'video/mp4',
				bytes: validated.bytes,
				width: validated.width,
				height: validated.height,
			};
		} catch (error) {
			const code = error && typeof error === 'object' && 'code' in error ? Number(error.code) : undefined;
			logError(error, {
				app: 'messages',
				operation: 'transcodeLargeVideo',
				code,
				profile,
			});
			return { ok: false, reason: 'unsupported' };
		}
		/* eslint-enable no-await-in-loop */
	}
	return { ok: false, reason: exceededLimit ? 'too-large' : 'unsupported' };
}

/**
 * @param {ArrayBuffer} buffer
 * @returns {{ kind: 'image' | 'video', mime: string, bytes: Uint8Array, width: number | null, height: number | null } | null}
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
