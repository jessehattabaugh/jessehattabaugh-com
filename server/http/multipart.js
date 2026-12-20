/** Streaming multipart/form-data parser with bounded memory for large file uploads. */
import { RequestBodyError } from './request.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MAX_HEADER_BYTES = 8 * 1024;

/**
 * Error carrying any text form fields parsed before a body limit or format error occurred,
 * so the Worker can re-render the user's draft intact.
 */
export class MultipartBodyError extends RequestBodyError {
	/**
	 * @param {number} status
	 * @param {Map<string, string>} fields
	 */
	constructor(status, fields) {
		super(status);
		this.fields = fields;
	}
}

/**
 * @param {Uint8Array} haystack
 * @param {Uint8Array} needle
 * @param {number} [startIndex]
 * @returns {number}
 */
function indexOfBytes(haystack, needle, startIndex = 0) {
	const limit = haystack.byteLength - needle.byteLength;
	if (limit < startIndex || needle.byteLength === 0) { return -1; }
	const [first] = needle;
	for (let i = startIndex; i <= limit; i++) {
		if (haystack[i] !== first) { continue; }
		let matched = true;
		for (let j = 1; j < needle.byteLength; j++) {
			if (haystack[i + j] !== needle[j]) {
				matched = false;
				break;
			}
		}
		if (matched) { return i; }
	}
	return -1;
}

/**
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 * @returns {Uint8Array<ArrayBuffer>}
 */
function concatBytes(a, b) {
	if (a.byteLength === 0) { return b.slice(); }
	if (b.byteLength === 0) { return a.slice(); }
	const out = new Uint8Array(a.byteLength + b.byteLength);
	out.set(a, 0);
	out.set(b, a.byteLength);
	return out;
}

/**
 * Extract and validate the multipart boundary parameter from a Content-Type header.
 * @param {string} contentType
 * @returns {string | null}
 */
function parseBoundary(contentType) {
	const match = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
	const boundary = (match?.[1] ?? match?.[2] ?? '').trim();
	if (!boundary || boundary.length > 70) { return null; }
	return boundary;
}

/**
 * Parse Content-Disposition and Content-Type from a multipart part's header block.
 * @param {string} headerText
 * @returns {{ name: string | null, filename: string | undefined, contentType: string }}
 */
function parsePartHeaders(headerText) {
	let name = null;
	/** @type {string | undefined} */
	let filename;
	let contentType = '';
	for (const line of headerText.split(/\r\n/)) {
		const colon = line.indexOf(':');
		if (colon === -1) { continue; }
		const key = line.slice(0, colon).trim().toLowerCase();
		const value = line.slice(colon + 1).trim();
		if (key === 'content-disposition') {
			const nameMatch = /\bname="([^"]*)"/i.exec(value) ?? /\bname=([^;\s]+)/i.exec(value);
			if (nameMatch) { [, name] = nameMatch; }
			const fileMatch = /\bfilename="([^"]*)"/i.exec(value) ?? /\bfilename=([^;\s]+)/i.exec(value);
			if (fileMatch) { [, filename] = fileMatch; }
		} else if (key === 'content-type') {
			contentType = value;
		}
	}
	return { name, filename, contentType };
}

/**
 * @template T
 * @typedef {object} StreamingFileSink
 * @property {(chunk: Uint8Array) => Promise<void>} write
 * @property {() => Promise<T>} finish
 * @property {() => Promise<void>} abort May be called if `finish` rejects or parsing fails after `finish` resolves; must clean up both in-progress and finalized temporary storage.
 */

/**
 * Parse a `multipart/form-data` request incrementally, streaming the designated file field
 * directly into an async sink so large video uploads never sit in Worker memory.
 * @template T
 * @param {Request} request
 * @param {{
 *   maxTotalBytes: number,
 *   maxTextBytes?: number,
 *   fileField?: string,
 *   onFileStart: (info: { filename: string, contentType: string }) => StreamingFileSink<T>,
 * }} options
 * @returns {Promise<{ fields: Map<string, string>, file: T | null }>}
 */
export async function readStreamingMultipart(request, { maxTotalBytes, maxTextBytes = 131_072, fileField = 'media', onFileStart }) {
	/** @type {Map<string, string>} */
	const fields = new Map();
	const contentType = request.headers.get('Content-Type') ?? '';
	const mime = contentType.split(';')[0].trim().toLowerCase();
	if (mime !== 'multipart/form-data') {
		await request.body?.cancel();
		throw new MultipartBodyError(415, fields);
	}
	const boundary = parseBoundary(contentType);
	if (!boundary) {
		await request.body?.cancel();
		throw new MultipartBodyError(400, fields);
	}
	const declared = Number(request.headers.get('Content-Length'));
	if (Number.isFinite(declared) && declared > maxTotalBytes) {
		await request.body?.cancel();
		throw new MultipartBodyError(413, fields);
	}
	if (!request.body) {
		return { fields, file: null };
	}

	const startBoundary = encoder.encode(`--${boundary}`);
	const nextBoundary = encoder.encode(`\r\n--${boundary}`);
	const headerEnd = encoder.encode('\r\n\r\n');

	/** @type {'preamble' | 'boundary-end' | 'headers' | 'body' | 'done'} */
	let state = 'preamble';
	/** @type {Uint8Array} */
	let buffer = new Uint8Array(0);
	let totalBytes = 0;
	let textBytes = 0;
	/** @type {string | null} */
	let currentName = null;
	/** @type {Uint8Array[]} */
	let textChunks = [];
	let textPartBytes = 0;
	/** @type {StreamingFileSink<T> | null} */
	let activeSink = null;
	/** @type {StreamingFileSink<T> | null} */
	let retainedSink = null;
	/** @type {T | null} */
	let finishedFile = null;
	let sawFile = false;

	const abortRetained = async () => {
		const sink = retainedSink ?? activeSink;
		activeSink = null;
		retainedSink = null;
		if (sink) {
			await sink.abort().catch(() => { return undefined; });
		}
	};

	/** @param {Uint8Array} data */
	const emitPartBody = async (data) => {
		if (data.byteLength === 0) { return; }
		if (activeSink) {
			await activeSink.write(data);
		} else if (currentName !== null) {
			textBytes += data.byteLength;
			if (textBytes > maxTextBytes) {
				throw new MultipartBodyError(413, fields);
			}
			textPartBytes += data.byteLength;
			textChunks.push(data.slice());
		}
	};

	const finishCurrentPart = async () => {
		if (activeSink) {
			const sink = activeSink;
			activeSink = null;
			finishedFile = await sink.finish();
		} else if (currentName !== null) {
			const combined = new Uint8Array(textPartBytes);
			let offset = 0;
			for (const chunk of textChunks) {
				combined.set(chunk, offset);
				offset += chunk.byteLength;
			}
			fields.set(currentName, decoder.decode(combined));
		}
		currentName = null;
		textChunks = [];
		textPartBytes = 0;
	};

	const reader = request.body.getReader();
	try {
		for (;;) {
			/* eslint-disable no-await-in-loop */
			const { done, value } = await reader.read();
			if (value && value.byteLength > 0) {
				totalBytes += value.byteLength;
				if (totalBytes > maxTotalBytes) {
					await reader.cancel().catch(() => { return undefined; });
					throw new MultipartBodyError(413, fields);
				}
				buffer = concatBytes(buffer, value);
			}

			let progressed = true;
			while (progressed && state !== 'done') {
				progressed = false;
				if (state === 'preamble') {
					const idx = indexOfBytes(buffer, startBoundary);
					if (idx !== -1) {
						buffer = buffer.subarray(idx + startBoundary.byteLength);
						state = 'boundary-end';
						progressed = true;
					} else if (buffer.byteLength > startBoundary.byteLength) {
						buffer = buffer.subarray(buffer.byteLength - startBoundary.byteLength);
					}
				} else if (state === 'boundary-end') {
					if (buffer.byteLength >= 2) {
						if (buffer[0] === 0x2d && buffer[1] === 0x2d) {
							state = 'done';
							buffer = new Uint8Array(0);
							progressed = true;
						} else if (buffer[0] === 0x0d && buffer[1] === 0x0a) {
							buffer = buffer.subarray(2);
							state = 'headers';
							progressed = true;
						} else {
							throw new MultipartBodyError(400, fields);
						}
					}
				} else if (state === 'headers') {
					const idx = indexOfBytes(buffer, headerEnd);
					if (idx !== -1) {
						if (idx > MAX_HEADER_BYTES) {
							throw new MultipartBodyError(400, fields);
						}
						const headerText = decoder.decode(buffer.subarray(0, idx));
						buffer = buffer.subarray(idx + headerEnd.byteLength);
						const meta = parsePartHeaders(headerText);
						currentName = meta.name;
						textChunks = [];
						textPartBytes = 0;
						if (meta.name === fileField && meta.filename !== undefined) {
							if (sawFile) {
								// Ignore duplicate file fields to keep storage bounded.
								currentName = null;
							} else {
								sawFile = true;
								const sink = onFileStart({ filename: meta.filename, contentType: meta.contentType });
								activeSink = sink;
								retainedSink = sink;
							}
						}
						state = 'body';
						progressed = true;
					} else if (buffer.byteLength > MAX_HEADER_BYTES) {
						throw new MultipartBodyError(400, fields);
					}
				} else if (state === 'body') {
					const idx = indexOfBytes(buffer, nextBoundary);
					if (idx !== -1) {
						await emitPartBody(buffer.subarray(0, idx));
						await finishCurrentPart();
						buffer = buffer.subarray(idx + nextBoundary.byteLength);
						state = 'boundary-end';
						progressed = true;
					} else if (buffer.byteLength > nextBoundary.byteLength) {
						// Keep a tail window equal to the boundary length so split delimiters match cleanly.
						const safeLength = buffer.byteLength - nextBoundary.byteLength;
						await emitPartBody(buffer.subarray(0, safeLength));
						buffer = buffer.subarray(safeLength);
					}
				}
			}

			if (state === 'done') {
				await reader.cancel().catch(() => { return undefined; });
				break;
			}
			if (done) {
				throw new MultipartBodyError(400, fields);
			}
			/* eslint-enable no-await-in-loop */
		}
		return { fields, file: finishedFile };
	} catch (error) {
		await abortRetained();
		if (error instanceof MultipartBodyError) { throw error; }
		if (error instanceof RequestBodyError) {
			throw new MultipartBodyError(error.status, fields);
		}
		throw error;
	} finally {
		reader.releaseLock();
	}
}
