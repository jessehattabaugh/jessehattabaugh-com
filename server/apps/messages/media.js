/** Validate and sanitize uploaded photos and videos by magic bytes, transcode large videos, and chunk for legacy D1 storage. */
import { cleanRasterImage as sanitizeRasterImage } from '../../media/image.js';
import { readBoundedStream } from '../../media/r2.js';
import { logError } from '../../log.js';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024; // Cloudflare Images binding input limit
export const MAX_VIDEO_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_RAW_VIDEO_BYTES = 90 * 1024 * 1024; // 90 MiB (under Cloudflare Free zone 100 MB request body limit)
export const MAX_CONVERTIBLE_VIDEO_SECONDS = 60;
export const MAX_OG_IMAGE_BYTES = 500 * 1024; // 500 KiB
export const MEDIA_CHUNK_BYTES = 512 * 1024; // 512 KiB per D1 row

const MAX_MOOV_BUFFER_BYTES = 2 * 1024 * 1024; // 2 MiB
const MAX_WEBM_HEADER_BYTES = 64 * 1024; // 64 KiB
const MAX_CONTAINER_BOXES = 64;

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
 * Retry from the original only if the first WebP exceeds the stored size limit.
 * Uploads smaller than an R2 multipart part are still in memory.
 * @param {import('../../types.js').Env} env
 * @param {{ smallBytes: Uint8Array | null, tmpKey: string }} upload
 */
export async function compressLargeImage(env, { smallBytes, tmpKey }) {
	try {
		for (const { size, quality } of [{ size: 2048, quality: 85 }, { size: 1280, quality: 75 }]) {
			/* eslint-disable no-await-in-loop */
			const source = smallBytes
				? new Response(smallBytes).body
				: (await env.MEDIA_BUCKET.get(tmpKey))?.body;
			if (!source) { return null; }
			const result = await env.IMAGES.input(source)
				.transform({ width: size, height: size, fit: 'scale-down' })
				.output({ format: 'image/webp', quality });
			const bytes = await readBoundedStream(result.image(), MAX_IMAGE_BYTES);
			/* eslint-enable no-await-in-loop */
			if (!bytes) { continue; }
			const image = cleanRasterImage(/** @type {ArrayBuffer} */ (bytes.buffer));
			return image?.mime === 'image/webp' ? image : null;
		}
	} catch (error) {
		logError(error, { app: 'messages', operation: 'compressLargeImage' });
	}
	return null;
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
 * Read a big-endian unsigned 64-bit integer, returning null for all-0xff sentinels or unsafe precision.
 * @param {DataView} view
 * @param {number} offset
 * @returns {number | null}
 */
function readUint64(view, offset) {
	const high = view.getUint32(offset, false);
	const low = view.getUint32(offset + 4, false);
	if (high === 0xffffffff && low === 0xffffffff) { return null; }
	if (high > 0x1fffff) { return null; }
	return high * 0x100000000 + low;
}

/**
 * Parse an ISO BMFF box header from a buffer slice against its containing bounds.
 * @param {Uint8Array} bytes
 * @param {DataView} view
 * @param {number} offset
 * @param {number} end
 * @returns {{ type: string, bodyStart: number, bodyEnd: number } | null}
 */
function readIsoBox(bytes, view, offset, end) {
	if (offset + 8 > end) { return null; }
	let size = view.getUint32(offset, false);
	const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));
	let headerSize = 8;
	if (size === 1) {
		if (offset + 16 > end) { return null; }
		const high = view.getUint32(offset + 8, false);
		const low = view.getUint32(offset + 12, false);
		if (high > 0x1fffff) { return null; }
		size = high * 0x100000000 + low;
		headerSize = 16;
	} else if (size === 0) {
		size = end - offset;
	}
	if (size < headerSize || offset + size > end) { return null; }
	return { type, bodyStart: offset + headerSize, bodyEnd: offset + size };
}

/**
 * Parse an ISO BMFF box header read via a 16-byte R2 range at `fileOffset`.
 * @param {Uint8Array} headerBytes
 * @param {number} totalSize
 * @param {number} fileOffset
 * @returns {{ type: string, bodyOffset: number, bodySize: number, nextOffset: number } | null}
 */
function parseIsoBoxHeaderAt(headerBytes, totalSize, fileOffset) {
	const remaining = totalSize - fileOffset;
	if (remaining < 8 || headerBytes.byteLength < 8) { return null; }
	const view = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength);
	let size = view.getUint32(0, false);
	const type = decoder.decode(headerBytes.subarray(4, 8));
	let headerSize = 8;
	if (size === 1) {
		if (remaining < 16 || headerBytes.byteLength < 16) { return null; }
		const high = view.getUint32(8, false);
		const low = view.getUint32(12, false);
		if (high > 0x1fffff) { return null; }
		size = high * 0x100000000 + low;
		headerSize = 16;
	} else if (size === 0) {
		size = remaining;
	}
	if (size < headerSize || size > remaining) { return null; }
	return {
		type,
		bodyOffset: fileOffset + headerSize,
		bodySize: size - headerSize,
		nextOffset: fileOffset + size,
	};
}

/**
 * @param {Uint8Array} bytes
 * @param {DataView} view
 * @param {number} bodyStart
 * @param {number} bodyEnd
 * @returns {{ timescale: number | null, duration: number | null }}
 */
function parseMvhdBox(bytes, view, bodyStart, bodyEnd) {
	if (bodyEnd - bodyStart < 20) { return { timescale: null, duration: null }; }
	const version = bytes[bodyStart];
	if (version === 1) {
		if (bodyEnd - bodyStart < 32) { return { timescale: null, duration: null }; }
		const timescale = view.getUint32(bodyStart + 20, false);
		const duration = readUint64(view, bodyStart + 24);
		return { timescale: timescale > 0 ? timescale : null, duration: duration !== null && duration > 0 ? duration : null };
	}
	if (version !== 0) { return { timescale: null, duration: null }; }
	const timescale = view.getUint32(bodyStart + 12, false);
	const rawDuration = view.getUint32(bodyStart + 16, false);
	const duration = rawDuration === 0xffffffff || rawDuration === 0 ? null : rawDuration;
	return { timescale: timescale > 0 ? timescale : null, duration };
}

/**
 * @param {Uint8Array} bytes
 * @param {DataView} view
 * @param {number} bodyStart
 * @param {number} bodyEnd
 * @returns {number | null}
 */
function parseMehdTicks(bytes, view, bodyStart, bodyEnd) {
	if (bodyEnd - bodyStart < 8) { return null; }
	const version = bytes[bodyStart];
	if (version === 1) {
		if (bodyEnd - bodyStart < 12) { return null; }
		const duration = readUint64(view, bodyStart + 4);
		return duration !== null && duration > 0 ? duration : null;
	}
	if (version !== 0) { return null; }
	const rawDuration = view.getUint32(bodyStart + 4, false);
	return rawDuration === 0xffffffff || rawDuration === 0 ? null : rawDuration;
}

/**
 * @param {Uint8Array} bytes
 * @param {DataView} view
 * @param {number} bodyStart
 * @param {number} bodyEnd
 * @returns {number | null}
 */
function parseTkhdTicks(bytes, view, bodyStart, bodyEnd) {
	if (bodyEnd - bodyStart < 24) { return null; }
	const version = bytes[bodyStart];
	if (version === 1) {
		if (bodyEnd - bodyStart < 36) { return null; }
		const duration = readUint64(view, bodyStart + 28);
		return duration !== null && duration > 0 ? duration : null;
	}
	if (version !== 0) { return null; }
	const rawDuration = view.getUint32(bodyStart + 20, false);
	return rawDuration === 0xffffffff || rawDuration === 0 ? null : rawDuration;
}

/**
 * @param {Uint8Array} bytes
 * @param {DataView} view
 * @param {number} bodyStart
 * @param {number} bodyEnd
 * @returns {number | null}
 */
function parseMdhdDurationSeconds(bytes, view, bodyStart, bodyEnd) {
	if (bodyEnd - bodyStart < 20) { return null; }
	const version = bytes[bodyStart];
	if (version === 1) {
		if (bodyEnd - bodyStart < 32) { return null; }
		const timescale = view.getUint32(bodyStart + 20, false);
		const duration = readUint64(view, bodyStart + 24);
		if (timescale <= 0 || duration === null || duration <= 0) { return null; }
		const seconds = duration / timescale;
		return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
	}
	if (version !== 0) { return null; }
	const timescale = view.getUint32(bodyStart + 12, false);
	const rawDuration = view.getUint32(bodyStart + 16, false);
	if (timescale <= 0 || rawDuration === 0xffffffff || rawDuration === 0) { return null; }
	const seconds = rawDuration / timescale;
	return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/**
 * Return the maximum positive finite duration from an ISO BMFF `moov` box payload.
 * Checks `mvhd`, `mvex/mehd`, `trak/tkhd`, and `trak/mdia/mdhd` regardless of child order.
 * @param {Uint8Array} moovBytes
 * @returns {number | null}
 */
export function parseIsoBmffDurationFromMoov(moovBytes) {
	const view = new DataView(moovBytes.buffer, moovBytes.byteOffset, moovBytes.byteLength);
	/** @type {number | null} */
	let movieTimescale = null;
	/** @type {number[]} */
	const movieTicks = [];
	/** @type {number[]} */
	const secondsCandidates = [];

	let offset = 0;
	while (offset + 8 <= moovBytes.byteLength) {
		const box = readIsoBox(moovBytes, view, offset, moovBytes.byteLength);
		if (!box) { break; }
		if (box.type === 'mvhd') {
			const parsed = parseMvhdBox(moovBytes, view, box.bodyStart, box.bodyEnd);
			if (parsed.timescale !== null) { movieTimescale = parsed.timescale; }
			if (parsed.duration !== null) { movieTicks.push(parsed.duration); }
		} else if (box.type === 'mvex') {
			let mvexOffset = box.bodyStart;
			while (mvexOffset + 8 <= box.bodyEnd) {
				const child = readIsoBox(moovBytes, view, mvexOffset, box.bodyEnd);
				if (!child) { break; }
				if (child.type === 'mehd') {
					const ticks = parseMehdTicks(moovBytes, view, child.bodyStart, child.bodyEnd);
					if (ticks !== null) { movieTicks.push(ticks); }
				}
				mvexOffset = child.bodyEnd;
			}
		} else if (box.type === 'trak') {
			let trakOffset = box.bodyStart;
			while (trakOffset + 8 <= box.bodyEnd) {
				const child = readIsoBox(moovBytes, view, trakOffset, box.bodyEnd);
				if (!child) { break; }
				if (child.type === 'tkhd') {
					const ticks = parseTkhdTicks(moovBytes, view, child.bodyStart, child.bodyEnd);
					if (ticks !== null) { movieTicks.push(ticks); }
				} else if (child.type === 'mdia') {
					let mdiaOffset = child.bodyStart;
					while (mdiaOffset + 8 <= child.bodyEnd) {
						const mdiaChild = readIsoBox(moovBytes, view, mdiaOffset, child.bodyEnd);
						if (!mdiaChild) { break; }
						if (mdiaChild.type === 'mdhd') {
							const seconds = parseMdhdDurationSeconds(moovBytes, view, mdiaChild.bodyStart, mdiaChild.bodyEnd);
							if (seconds !== null) { secondsCandidates.push(seconds); }
						}
						mdiaOffset = mdiaChild.bodyEnd;
					}
				}
				trakOffset = child.bodyEnd;
			}
		}
		offset = box.bodyEnd;
	}

	if (movieTimescale !== null && movieTimescale > 0) {
		for (const ticks of movieTicks) {
			const seconds = ticks / movieTimescale;
			if (Number.isFinite(seconds) && seconds > 0) {
				secondsCandidates.push(seconds);
			}
		}
	}

	let maxDuration = 0;
	for (const candidate of secondsCandidates) {
		if (Number.isFinite(candidate) && candidate > maxDuration) {
			maxDuration = candidate;
		}
	}
	return maxDuration > 0 ? maxDuration : null;
}

/**
 * @param {import('@cloudflare/workers-types').R2Bucket} bucket
 * @param {string} key
 * @param {number} offset
 * @param {number} length
 * @returns {Promise<Uint8Array | null>}
 */
async function readR2Range(bucket, key, offset, length) {
	if (length <= 0) { return null; }
	const obj = await bucket.get(key, { range: { offset, length } });
	if (!obj) { return null; }
	return new Uint8Array(await obj.arrayBuffer());
}

/**
 * Read ISO BMFF (MP4/MOV) duration from R2 using bounded range reads so `mdat` is skipped
 * even when `moov` is placed at the end of a 90 MiB file.
 * @param {import('@cloudflare/workers-types').R2Bucket} bucket
 * @param {string} key
 * @param {number} totalSize
 * @returns {Promise<number | null>}
 */
async function readIsoBmffDurationFromR2(bucket, key, totalSize) {
	let offset = 0;
	/* eslint-disable no-await-in-loop */
	for (let boxCount = 0; boxCount < MAX_CONTAINER_BOXES && offset + 8 <= totalSize; boxCount += 1) {
		const header = await readR2Range(bucket, key, offset, Math.min(16, totalSize - offset));
		if (!header) { return null; }
		const box = parseIsoBoxHeaderAt(header, totalSize, offset);
		if (!box || box.nextOffset <= offset) { return null; }
		if (box.type === 'moov') {
			if (box.bodySize <= MAX_MOOV_BUFFER_BYTES) {
				const moovBytes = await readR2Range(bucket, key, box.bodyOffset, box.bodySize);
				if (!moovBytes) { return null; }
				return parseIsoBmffDurationFromMoov(moovBytes);
			}
			// Fallback for unusually large moov (> 2 MiB): scan direct children for mvhd and mvex/mehd.
			let childOffset = box.bodyOffset;
			const moovEnd = box.bodyOffset + box.bodySize;
			/** @type {number | null} */
			let movieTimescale = null;
			/** @type {number[]} */
			const movieTicks = [];
			for (let childCount = 0; childCount < MAX_CONTAINER_BOXES && childOffset + 8 <= moovEnd; childCount += 1) {
				const childHeader = await readR2Range(bucket, key, childOffset, Math.min(16, moovEnd - childOffset));
				if (!childHeader) { break; }
				const child = parseIsoBoxHeaderAt(childHeader, moovEnd, childOffset);
				if (!child || child.nextOffset <= childOffset) { break; }
				if (child.type === 'mvhd' && child.bodySize <= 256) {
					const mvhdBytes = await readR2Range(bucket, key, child.bodyOffset, child.bodySize);
					if (mvhdBytes) {
						const mvhdView = new DataView(mvhdBytes.buffer, mvhdBytes.byteOffset, mvhdBytes.byteLength);
						const parsed = parseMvhdBox(mvhdBytes, mvhdView, 0, mvhdBytes.byteLength);
						if (parsed.timescale !== null) { movieTimescale = parsed.timescale; }
						if (parsed.duration !== null) { movieTicks.push(parsed.duration); }
					}
				} else if (child.type === 'mvex' && child.bodySize <= 4096) {
					const mvexBytes = await readR2Range(bucket, key, child.bodyOffset, child.bodySize);
					if (mvexBytes) {
						const mvexView = new DataView(mvexBytes.buffer, mvexBytes.byteOffset, mvexBytes.byteLength);
						let mvexOffset = 0;
						while (mvexOffset + 8 <= mvexBytes.byteLength) {
							const nested = readIsoBox(mvexBytes, mvexView, mvexOffset, mvexBytes.byteLength);
							if (!nested) { break; }
							if (nested.type === 'mehd') {
								const ticks = parseMehdTicks(mvexBytes, mvexView, nested.bodyStart, nested.bodyEnd);
								if (ticks !== null) { movieTicks.push(ticks); }
							}
							mvexOffset = nested.bodyEnd;
						}
					}
				}
				childOffset = child.nextOffset;
			}
			if (movieTimescale === null || movieTimescale <= 0) { return null; }
			let maxDuration = 0;
			for (const ticks of movieTicks) {
				const seconds = ticks / movieTimescale;
				if (Number.isFinite(seconds) && seconds > maxDuration) {
					maxDuration = seconds;
				}
			}
			return maxDuration > 0 ? maxDuration : null;
		}
		offset = box.nextOffset;
	}
	/* eslint-enable no-await-in-loop */
	return null;
}

/**
 * Determine the byte width of an EBML variable-size integer from its leading byte.
 * @param {number} firstByte
 * @param {number} maxLength
 * @returns {number}
 */
function ebmlVintLength(firstByte, maxLength) {
	for (let length = 1; length <= maxLength; length += 1) {
		if ((firstByte & (0x80 >> (length - 1))) !== 0) {
			return length;
		}
	}
	return 0;
}

/**
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @param {number} end
 * @returns {{ value: number, nextOffset: number } | null}
 */
function readEbmlId(bytes, offset, end) {
	if (offset >= end) { return null; }
	const length = ebmlVintLength(bytes[offset], 4);
	if (length === 0 || offset + length > end) { return null; }
	let value = 0;
	for (let i = 0; i < length; i += 1) {
		value = value * 256 + bytes[offset + i];
	}
	return { value, nextOffset: offset + length };
}

/**
 * @param {Uint8Array} bytes
 * @param {number} offset
 * @param {number} end
 * @returns {{ value: number | null, nextOffset: number, unknown: boolean } | null}
 */
function readEbmlSize(bytes, offset, end) {
	if (offset >= end) { return null; }
	const first = bytes[offset];
	const length = ebmlVintLength(first, 8);
	if (length === 0 || offset + length > end) { return null; }
	const mask = 0xff >> length;
	let value = first & mask;
	let allOnes = value === mask;
	for (let i = 1; i < length; i += 1) {
		const byte = bytes[offset + i];
		if (byte !== 0xff) { allOnes = false; }
		value = value * 256 + byte;
	}
	if (allOnes) {
		return { value: null, nextOffset: offset + length, unknown: true };
	}
	if (!Number.isSafeInteger(value)) { return null; }
	return { value, nextOffset: offset + length, unknown: false };
}

/**
 * Extract duration in seconds from the leading bytes of a WebM/Matroska container.
 * @param {Uint8Array} bytes
 * @returns {number | null}
 */
export function parseWebmDuration(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let offset = 0;
	while (offset < bytes.byteLength) {
		const id = readEbmlId(bytes, offset, bytes.byteLength);
		if (!id) { break; }
		const size = readEbmlSize(bytes, id.nextOffset, bytes.byteLength);
		if (!size) { break; }
		if (id.value === 0x1a45dfa3) {
			if (size.unknown || size.value === null) { return null; }
			offset = size.nextOffset + size.value;
			continue;
		}
		if (id.value === 0x18538067) {
			// Segment
			const segmentEnd = size.unknown || size.value === null
				? bytes.byteLength
				: Math.min(bytes.byteLength, size.nextOffset + size.value);
			let segOffset = size.nextOffset;
			while (segOffset < segmentEnd) {
				const segId = readEbmlId(bytes, segOffset, segmentEnd);
				if (!segId) { break; }
				const segSize = readEbmlSize(bytes, segId.nextOffset, segmentEnd);
				if (!segSize) { break; }
				if (segId.value === 0x1f43b675) {
					// Cluster reached before Info.
					return null;
				}
				if (segId.value === 0x1549a966) {
					// Info
					if (segSize.unknown || segSize.value === null) { return null; }
					const infoEnd = Math.min(segmentEnd, segSize.nextOffset + segSize.value);
					let infoOffset = segSize.nextOffset;
					let timestampScale = 1_000_000;
					/** @type {number | null} */
					let rawDuration = null;
					while (infoOffset < infoEnd) {
						const fieldId = readEbmlId(bytes, infoOffset, infoEnd);
						if (!fieldId) { break; }
						const fieldSize = readEbmlSize(bytes, fieldId.nextOffset, infoEnd);
						if (!fieldSize || fieldSize.unknown || fieldSize.value === null) { break; }
						const fieldEnd = fieldSize.nextOffset + fieldSize.value;
						if (fieldEnd > infoEnd) { break; }
						if (fieldId.value === 0x2ad7b1 && fieldSize.value >= 1 && fieldSize.value <= 8) {
							let scale = 0;
							for (let i = fieldSize.nextOffset; i < fieldEnd; i += 1) {
								scale = scale * 256 + bytes[i];
							}
							if (Number.isSafeInteger(scale) && scale > 0) {
								timestampScale = scale;
							}
						} else if (fieldId.value === 0x4489) {
							if (fieldSize.value === 4) {
								rawDuration = view.getFloat32(fieldSize.nextOffset, false);
							} else if (fieldSize.value === 8) {
								rawDuration = view.getFloat64(fieldSize.nextOffset, false);
							}
						}
						infoOffset = fieldEnd;
					}
					if (rawDuration === null || !Number.isFinite(rawDuration) || rawDuration <= 0) {
						return null;
					}
					const seconds = (rawDuration * timestampScale) / 1_000_000_000;
					return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
				}
				if (segSize.unknown || segSize.value === null) { break; }
				segOffset = segSize.nextOffset + segSize.value;
			}
			return null;
		}
		if (size.unknown || size.value === null) { break; }
		offset = size.nextOffset + size.value;
	}
	return null;
}

/**
 * Read a video's duration in seconds from R2 using bounded range requests.
 * Returns `null` when duration metadata is missing, unreadable, or unsupported.
 * @param {import('@cloudflare/workers-types').R2Bucket} bucket
 * @param {string} key
 * @param {'video/mp4' | 'video/quicktime' | 'video/webm'} mime
 * @returns {Promise<number | null>}
 */
export async function readVideoDurationFromR2(bucket, key, mime) {
	const head = await bucket.head(key);
	if (!head || head.size <= 0) { return null; }
	if (mime === 'video/webm') {
		const header = await readR2Range(bucket, key, 0, Math.min(MAX_WEBM_HEADER_BYTES, head.size));
		if (!header) { return null; }
		return parseWebmDuration(header);
	}
	return readIsoBmffDurationFromR2(bucket, key, head.size);
}

/**
 * Attempt to transcode a large video (> 10 MiB) stored temporarily in R2 into a compact
 * H.264/AAC MP4 under 10 MiB using Cloudflare Media Transformations (`env.MEDIA`).
 * Validates source duration first and fails closed so overlong clips are never silently truncated.
 * @param {import('../../types.js').Env} env
 * @param {string} tmpKey
 * @param {'video/mp4' | 'video/quicktime' | 'video/webm'} [mime]
 * @returns {Promise<{ ok: true, mime: 'video/mp4', bytes: Uint8Array, width: number | null, height: number | null } | { ok: false, reason: 'too-large' | 'too-long' | 'unknown-duration' | 'unsupported', durationSeconds?: number }>}
 */
export async function transcodeLargeVideo(env, tmpKey, mime = 'video/mp4') {
	if (!env.MEDIA || !env.MEDIA_BUCKET) {
		return { ok: false, reason: 'unsupported' };
	}
	const durationSeconds = await readVideoDurationFromR2(env.MEDIA_BUCKET, tmpKey, mime);
	if (durationSeconds === null) {
		return { ok: false, reason: 'unknown-duration' };
	}
	if (durationSeconds > MAX_CONVERTIBLE_VIDEO_SECONDS) {
		return { ok: false, reason: 'too-long', durationSeconds };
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
