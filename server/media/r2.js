/** Bounded-memory R2 streaming upload and utility helpers. */
/** @import { R2Bucket, R2HTTPMetadata, R2MultipartUpload, R2UploadedPart } from '@cloudflare/workers-types' */
/** @import { Env } from '../types.js' */
import { RequestBodyError } from '../http/request.js';

export const R2_PART_BYTES = 5 * 1024 * 1024; // R2 minimum multipart part size (5 MiB)
const HEAD_SNIFF_BYTES = 64;

/**
 * Build an R2 object key, isolating branch preview objects under `previews/<branch>/`.
 * @param {Pick<Env, 'PREVIEW_BRANCH'>} env
 * @param {...string} segments
 * @returns {string}
 */
export function r2Key(env, ...segments) {
	const cleaned = segments.map((part) => { return part.replace(/^\/+|\/+$/g, ''); }).filter(Boolean);
	if (env.PREVIEW_BRANCH) {
		return ['previews', env.PREVIEW_BRANCH, ...cleaned].join('/');
	}
	return cleaned.join('/');
}

/**
 * Concatenate an array of byte chunks into a single Uint8Array.
 * @param {Uint8Array[]} chunks
 * @param {number} totalLength
 * @returns {Uint8Array}
 */
function concatChunks(chunks, totalLength) {
	const out = new Uint8Array(totalLength);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return out;
}

/**
 * Incrementally streams an upload into R2 using multipart parts so Worker memory stays
 * bounded to ~5 MiB even for 90 MiB uploads.
 */
export class R2StreamWriter {
	/** @type {R2Bucket} */
	#bucket;
	/** @type {string} */
	#key;
	/** @type {number} */
	#maxBytes;
	/** @type {R2HTTPMetadata | undefined} */
	#httpMetadata;
	/** @type {boolean} */
	#deferSmallPut;
	/** @type {R2MultipartUpload | null} */
	#upload = null;
	/** @type {R2UploadedPart[]} */
	#parts = [];
	#partNumber = 0;
	/** @type {Uint8Array[]} */
	#buffer = [];
	#bufferedBytes = 0;
	#totalBytes = 0;
	/** @type {Uint8Array[]} */
	#headChunks = [];
	#headBytes = 0;
	#storedInR2 = false;
	#aborted = false;

	/**
	 * @param {R2Bucket} bucket
	 * @param {string} key
	 * @param {{ maxBytes: number, httpMetadata?: R2HTTPMetadata, deferSmallPut?: boolean }} options
	 */
	constructor(bucket, key, { maxBytes, httpMetadata, deferSmallPut = false }) {
		this.#bucket = bucket;
		this.#key = key;
		this.#maxBytes = maxBytes;
		this.#httpMetadata = httpMetadata;
		this.#deferSmallPut = deferSmallPut;
	}

	/**
	 * @param {Uint8Array} chunk
	 */
	async write(chunk) {
		if (chunk.byteLength === 0 || this.#aborted) { return; }
		this.#totalBytes += chunk.byteLength;
		if (this.#totalBytes > this.#maxBytes) {
			await this.abort();
			throw new RequestBodyError(413);
		}
		if (this.#headBytes < HEAD_SNIFF_BYTES) {
			const needed = HEAD_SNIFF_BYTES - this.#headBytes;
			const slice = chunk.byteLength > needed ? chunk.slice(0, needed) : chunk.slice();
			this.#headChunks.push(slice);
			this.#headBytes += slice.byteLength;
		}
		this.#buffer.push(chunk);
		this.#bufferedBytes += chunk.byteLength;
		// Drain full 5 MiB parts so buffered memory never exceeds one multipart chunk.
		while (this.#bufferedBytes >= R2_PART_BYTES) {
			/* eslint-disable no-await-in-loop */
			if (!this.#upload) {
				this.#upload = await this.#bucket.createMultipartUpload(this.#key, {
					httpMetadata: this.#httpMetadata,
				});
			}
			const combined = concatChunks(this.#buffer, this.#bufferedBytes);
			const part = combined.subarray(0, R2_PART_BYTES);
			const remainder = combined.subarray(R2_PART_BYTES);
			this.#buffer = remainder.byteLength > 0 ? [remainder] : [];
			this.#bufferedBytes = remainder.byteLength;
			this.#partNumber += 1;
			const uploaded = await this.#upload.uploadPart(this.#partNumber, part);
			this.#parts.push(uploaded);
			/* eslint-enable no-await-in-loop */
		}
	}

	/**
	 * Finalize the stream. When `deferSmallPut` is true and total size is under 5 MiB,
	 * returns `smallBytes` without writing a temporary R2 object.
	 * @returns {Promise<{ byteSize: number, headBytes: Uint8Array, smallBytes: Uint8Array | null, storedInR2: boolean }>}
	 */
	async finish() {
		const headBytes = concatChunks(this.#headChunks, this.#headBytes);
		if (!this.#upload) {
			const smallBytes = concatChunks(this.#buffer, this.#bufferedBytes);
			this.#buffer = [];
			this.#bufferedBytes = 0;
			if (!this.#deferSmallPut && smallBytes.byteLength > 0) {
				await this.#bucket.put(this.#key, smallBytes, { httpMetadata: this.#httpMetadata });
				this.#storedInR2 = true;
			}
			return {
				byteSize: this.#totalBytes,
				headBytes,
				smallBytes,
				storedInR2: this.#storedInR2,
			};
		}
		if (this.#bufferedBytes > 0) {
			const finalPart = concatChunks(this.#buffer, this.#bufferedBytes);
			this.#buffer = [];
			this.#bufferedBytes = 0;
			this.#partNumber += 1;
			const uploaded = await this.#upload.uploadPart(this.#partNumber, finalPart);
			this.#parts.push(uploaded);
		}
		await this.#upload.complete(this.#parts);
		this.#upload = null;
		this.#storedInR2 = true;
		return {
			byteSize: this.#totalBytes,
			headBytes,
			smallBytes: null,
			storedInR2: true,
		};
	}

	async abort() {
		if (this.#aborted) { return; }
		this.#aborted = true;
		this.#buffer = [];
		this.#bufferedBytes = 0;
		const upload = this.#upload;
		this.#upload = null;
		if (upload) {
			await upload.abort().catch(() => { return undefined; });
		}
		if (this.#storedInR2) {
			this.#storedInR2 = false;
			await this.#bucket.delete(this.#key).catch(() => { return undefined; });
		}
	}
}

/**
 * Read a stream up to `maxBytes`; cancels and returns `null` if the stream exceeds the cap.
 * @param {ReadableStream<Uint8Array> | null} stream
 * @param {number} maxBytes
 * @returns {Promise<Uint8Array | null>}
 */
export async function readBoundedStream(stream, maxBytes) {
	if (!stream) { return null; }
	const reader = stream.getReader();
	/** @type {Uint8Array[]} */
	const chunks = [];
	let total = 0;
	try {
		for (;;) {
			/* eslint-disable no-await-in-loop */
			const { done, value } = await reader.read();
			if (done) { break; }
			if (!value) { continue; }
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel().catch(() => { return undefined; });
				return null;
			}
			chunks.push(value);
			/* eslint-enable no-await-in-loop */
		}
	} finally {
		reader.releaseLock();
	}
	return concatChunks(chunks, total);
}

/**
 * Stream-copy an object inside R2 using FixedLengthStream so the Worker never buffers it.
 * @param {R2Bucket} bucket
 * @param {string} sourceKey
 * @param {string} destKey
 * @param {R2HTTPMetadata} [httpMetadata]
 * @returns {Promise<number | null>}
 */
export async function copyR2Object(bucket, sourceKey, destKey, httpMetadata) {
	const object = await bucket.get(sourceKey);
	if (!object) { return null; }
	const body = object.body.pipeThrough(new FixedLengthStream(object.size));
	await bucket.put(destKey, body, { httpMetadata });
	return object.size;
}
