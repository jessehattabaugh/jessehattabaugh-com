/** Shared streaming multipart parsing, image sanitization/compression, and R2 upload cleanup helpers. */
import { cleanRasterImage } from './image.js';
import { r2Key, R2StreamWriter, readBoundedStream } from './r2.js';
import { readForm } from '../http/request.js';
import { readStreamingMultipart } from '../http/multipart.js';
import { EXIF_HEADER_READ_BYTES, extractImageMetadata } from '../../shared/media/exif.js';
import { logError } from '../log.js';
/** @import { ExecutionContext } from '@cloudflare/workers-types' */
/** @import { Env } from '../types.js' */

const decoder = new TextDecoder();

/**
 * @typedef {object} StreamedUploadResult
 * @property {string} tmpKey
 * @property {number} byteSize
 * @property {Uint8Array} headBytes
 * @property {Uint8Array | null} smallBytes
 * @property {boolean} storedInR2
 */

/**
 * Sniff whether an uploaded stream starts with supported image or video magic bytes.
 * @param {Uint8Array} bytes
 * @returns {{ kind: 'image' } | { kind: 'video', mime: 'video/mp4' | 'video/quicktime' | 'video/webm' } | null}
 */
export function sniffMediaKind(bytes) {
	if (bytes.byteLength < 12) { return null; }
	const gifHeader = decoder.decode(bytes.subarray(0, 6));
	if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') { return { kind: 'image' }; }
	if (bytes[0] === 0xff && bytes[1] === 0xd8) { return { kind: 'image' }; }
	if (
		bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71
		&& bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10
	) {
		return { kind: 'image' };
	}
	if (decoder.decode(bytes.subarray(0, 4)) === 'RIFF' && decoder.decode(bytes.subarray(8, 12)) === 'WEBP') {
		return { kind: 'image' };
	}
	if (decoder.decode(bytes.subarray(4, 8)) === 'ftyp') {
		const brand = decoder.decode(bytes.subarray(8, 12));
		return { kind: 'video', mime: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4' };
	}
	if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
		return { kind: 'video', mime: 'video/webm' };
	}
	return null;
}

/**
 * Compress an oversized image into a bounded WebP via Cloudflare Images.
 * Retries from the original only if the first WebP exceeds `maxBytes`.
 * @param {Env} env
 * @param {{ smallBytes: Uint8Array | null, tmpKey: string }} upload
 * @param {{ maxBytes: number, allowGif?: boolean, app?: string }} options
 * @returns {Promise<{ kind: 'image', mime: string, bytes: Uint8Array, width: number | null, height: number | null } | null>}
 */
export async function compressLargeImage(env, { smallBytes, tmpKey }, { maxBytes, allowGif = true, app = 'media' }) {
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
			const bytes = await readBoundedStream(result.image(), maxBytes);
			/* eslint-enable no-await-in-loop */
			if (!bytes) { continue; }
			const image = cleanRasterImage(/** @type {ArrayBuffer} */ (bytes.buffer), { maxBytes, allowGif });
			return image?.mime === 'image/webp' ? image : null;
		}
	} catch (error) {
		logError(error, { app, operation: 'compressLargeImage' });
	}
	return null;
}

/**
 * Parse either a streaming `multipart/form-data` request (writing oversized files to R2)
 * or a plain `application/x-www-form-urlencoded` form request.
 * @param {Request} request
 * @param {Env} env
 * @param {{
 *   tmpPrefix: string,
 *   fileField?: string,
 *   maxTotalBytes: number,
 *   maxFileBytes: number,
 *   maxUrlEncodedBytes?: number,
 * }} options
 * @returns {Promise<{ fields: Map<string, string>, upload: StreamedUploadResult | null }>}
 */
export async function readFormOrUpload(request, env, {
	tmpPrefix,
	fileField = 'media',
	maxTotalBytes,
	maxFileBytes,
	maxUrlEncodedBytes = 131_072,
}) {
	const contentType = request.headers.get('Content-Type') ?? '';
	const isMultipart = contentType.split(';')[0].trim().toLowerCase() === 'multipart/form-data';
	if (isMultipart) {
		const parsed = await readStreamingMultipart(request, {
			maxTotalBytes,
			fileField,
			onFileStart: () => {
				const tmpKey = r2Key(env, 'tmp', tmpPrefix, crypto.randomUUID());
				const writer = new R2StreamWriter(env.MEDIA_BUCKET, tmpKey, {
					maxBytes: maxFileBytes,
					deferSmallPut: true,
				});
				return {
					write: (chunk) => { return writer.write(chunk); },
					abort: () => { return writer.abort(); },
					finish: async () => {
						const result = await writer.finish();
						return { tmpKey, ...result };
					},
				};
			},
		});
		return { fields: parsed.fields, upload: parsed.file };
	}
	const form = await readForm(request, { maxBytes: maxUrlEncodedBytes });
	/** @type {Map<string, string>} */
	const fields = new Map();
	for (const [name, value] of form) {
		if (typeof value === 'string') { fields.set(name, value); }
	}
	return { fields, upload: null };
}

/**
 * Validate, sanitize (stripping EXIF/XMP/IPTC metadata), or compress an uploaded image
 * and store the cleaned bytes at a permanent R2 key.
 * @param {Env} env
 * @param {StreamedUploadResult | null} upload
 * @param {{
 *   r2Segments: string[],
 *   maxStoredBytes: number,
 *   maxRawBytes: number,
 *   allowGif?: boolean,
 *   app?: string,
 *   sizeError?: string,
 *   typeError?: string,
 *   processError?: string,
 * }} options
 * @returns {Promise<{ valid: true, media: { id: string, kind: 'image', mime: string, byteSize: number, width: number | null, height: number | null, r2Key: string } | null } | { valid: false, error: string }>}
 */
export async function processImageUpload(env, upload, {
	r2Segments,
	maxStoredBytes,
	maxRawBytes,
	allowGif = true,
	app = 'media',
	sizeError = 'Choose a smaller JPEG, PNG, WebP, or GIF photo.',
	typeError = 'Choose a JPEG, PNG, WebP, or GIF photo.',
	processError = 'Could not process this image. Try a smaller image or a different file.',
}) {
	if (!upload || upload.byteSize === 0) {
		return { valid: true, media: null };
	}
	const sniffed = sniffMediaKind(upload.headBytes);
	if (!sniffed || sniffed.kind !== 'image') {
		return { valid: false, error: typeError };
	}
	if (upload.byteSize > maxRawBytes) {
		return { valid: false, error: sizeError };
	}
	const cleaned = upload.byteSize <= maxStoredBytes && upload.smallBytes
		? cleanRasterImage(/** @type {ArrayBuffer} */ (upload.smallBytes.buffer), { maxBytes: maxStoredBytes, allowGif })
		: await compressLargeImage(env, upload, { maxBytes: maxStoredBytes, allowGif, app });
	if (!cleaned) {
		return { valid: false, error: processError };
	}
	const mediaId = crypto.randomUUID();
	const finalKey = r2Key(env, ...r2Segments, mediaId);
	await env.MEDIA_BUCKET.put(finalKey, cleaned.bytes, { httpMetadata: { contentType: cleaned.mime } });
	return {
		valid: true,
		media: {
			id: mediaId,
			kind: 'image',
			mime: cleaned.mime,
			byteSize: cleaned.bytes.byteLength,
			width: cleaned.width,
			height: cleaned.height,
			r2Key: finalKey,
		},
	};
}

/**
 * Read EXIF metadata from raw uploaded bytes before stripping metadata on save.
 * @param {Env} env
 * @param {StreamedUploadResult | null} upload
 */
export async function readRawExifMetadata(env, upload) {
	const empty = { latitude: null, longitude: null, takenAt: null, takenAtLocal: null, takenAtOffset: null, exif: null };
	if (!upload || upload.byteSize === 0) {
		return empty;
	}
	if (upload.smallBytes) {
		return extractImageMetadata(upload.smallBytes);
	}
	if (upload.storedInR2) {
		const obj = await env.MEDIA_BUCKET.get(upload.tmpKey, { range: { offset: 0, length: EXIF_HEADER_READ_BYTES } });
		if (obj) {
			return extractImageMetadata(await obj.arrayBuffer());
		}
	}
	return empty;
}

/**
 * Best-effort deletion of permanent R2 keys during submission rollback.
 * @param {Env} env
 * @param {string[]} keys
 * @param {string} [app]
 */
export async function deleteR2Keys(env, keys, app = 'media') {
	if (keys.length === 0) { return; }
	await Promise.allSettled(keys.map((key) => {
		return env.MEDIA_BUCKET.delete(key).catch((error) => {
			logError(error, { app, operation: 'rollbackR2Media', key });
		});
	}));
}

/**
 * Schedule cleanup of a temporary multipart R2 object after the response completes.
 * @param {Env} env
 * @param {ExecutionContext} ctx
 * @param {StreamedUploadResult | null} upload
 * @param {string} [app]
 */
export function cleanupTempUpload(env, ctx, upload, app = 'media') {
	if (!upload?.storedInR2) { return; }
	const { tmpKey } = upload;
	ctx.waitUntil(env.MEDIA_BUCKET.delete(tmpKey).catch((error) => {
		logError(error, { app, operation: 'deleteTmpMedia', key: tmpKey });
	}));
}
