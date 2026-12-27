const decoder = new TextDecoder();
const DEFAULT_MAX_FORM_BYTES = 131_072; // 128 KiB (fits max 10,000-char URL-encoded UTF-8 messages)
const DEFAULT_MAX_JSON_BYTES = 65_536; // 64 KiB

/** Malformed input is a client error; data-layer exceptions remain server errors. */
export class RequestBodyError extends Error {
	/** @param {number} status */
	constructor(status) { super('Invalid request body'); this.status = status; }
}

/**
 * Enforce same-origin checks on state-changing requests (POST, etc.).
 * Rejects any mismatched Origin, Sec-Fetch-Site, or Referer header, and
 * requires at least one positive same-origin proof (or Sec-Fetch-Site: none
 * for user-initiated OS actions such as Web Share Target).
 * @param {Request} request
 * @param {URL} url
 * @returns {boolean}
 */
export function isSameOriginRequest(request, url) {
	const origin = request.headers.get('Origin');
	const fetchSite = request.headers.get('Sec-Fetch-Site');
	const referer = request.headers.get('Referer');

	if (origin !== null && origin !== url.origin) {
		return false;
	}
	if (fetchSite !== null && fetchSite !== 'same-origin' && fetchSite !== 'none') {
		return false;
	}
	if (referer !== null) {
		try {
			if (new URL(referer).origin !== url.origin) {
				return false;
			}
		} catch {
			return false;
		}
	}
	return origin === url.origin || fetchSite === 'same-origin' || fetchSite === 'none' || referer !== null;
}

/**
 * Read a request body up to maxBytes even when Content-Length is missing or untruthful.
 * @param {Request} request
 * @param {number} maxBytes
 * @returns {Promise<Uint8Array>}
 */
async function readBoundedBody(request, maxBytes) {
	const declared = Number(request.headers.get('Content-Length'));
	if (Number.isFinite(declared) && declared > maxBytes) {
		await request.body?.cancel();
		throw new RequestBodyError(413);
	}
	if (!request.body) {
		return new Uint8Array(0);
	}
	const chunks = [];
	let size = 0;
	for await (const chunk of request.body) {
		const part = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
		size += part.byteLength;
		if (size > maxBytes) {
			throw new RequestBodyError(413);
		}
		chunks.push(part);
	}
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const part of chunks) {
		bytes.set(part, offset);
		offset += part.byteLength;
	}
	return bytes;
}

/** @param {number | { maxBytes?: number } | undefined} limit @param {number} fallback */
function resolveLimit(limit, fallback) {
	if (typeof limit === 'number') { return limit; }
	return limit?.maxBytes ?? fallback;
}

/** @param {Request} request @param {number | { maxBytes?: number }} [options] */
export async function readForm(request, options) {
	const maxBytes = resolveLimit(options, DEFAULT_MAX_FORM_BYTES);
	const contentType = request.headers.get('Content-Type') ?? '';
	const type = contentType.split(';')[0].trim().toLowerCase();
	if (type !== 'application/x-www-form-urlencoded' && type !== 'multipart/form-data') {
		await request.body?.cancel();
		throw new RequestBodyError(415);
	}
	const bytes = await readBoundedBody(request, maxBytes);
	try {
		return await new Request(request.url, {
			method: 'POST',
			headers: { 'Content-Type': contentType },
			body: bytes,
		}).formData();
	} catch {
		throw new RequestBodyError(400);
	}
}

/** @param {Request} request @param {number | { maxBytes?: number }} [options] */
export async function readJson(request, options) {
	const maxBytes = resolveLimit(options, DEFAULT_MAX_JSON_BYTES);
	const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
	if (type !== 'application/json') {
		await request.body?.cancel();
		throw new RequestBodyError(415);
	}
	const bytes = await readBoundedBody(request, maxBytes);
	try {
		return JSON.parse(decoder.decode(bytes));
	} catch {
		throw new RequestBodyError(400);
	}
}

/** Extract the visitor's Cloudflare edge IANA timezone when available.
 * @param {Request} request
 * @returns {string | undefined} */
export function requestTimeZone(request) {
	const { cf } = /** @type {Request & { cf?: { timezone?: unknown } }} */ (request);
	return typeof cf?.timezone === 'string' && cf.timezone ? cf.timezone : undefined;
}

/** A fixed public diagnostic code; the underlying error stays server-side. */
export class ServiceError extends Error {
	/** @param {string} code @param {unknown} [cause] */
	constructor(code, cause) { super('Service unavailable', { cause }); this.code = code; }
}
