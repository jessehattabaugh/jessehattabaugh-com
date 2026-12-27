/** Shared R2 media serving with edge caching, ETag revalidation, and bounded HTTP byte-range support. */
import { logError } from '../log.js';
/** @import { ExecutionContext } from '@cloudflare/workers-types' */
/** @import { Env } from '../types.js' */

/**
 * Parse a single HTTP `Range: bytes=...` header against `totalSize`.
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

/**
 * Weak-compare an `If-None-Match` header against a response `ETag` per RFC 9110 §13.1.2.
 * @param {string | null} header
 * @param {string} etag
 */
function etagMatches(header, etag) {
	if (!header) { return false; }
	const target = etag.trim().replace(/^W\//, '');
	return header.split(',').some((candidate) => {
		const trimmed = candidate.trim();
		return trimmed === '*' || trimmed.replace(/^W\//, '') === target;
	});
}

/**
 * Serve an object from R2 with optional edge caching (`caches.default`), ETag `304`,
 * and bounded `206 Partial Content` byte ranges.
 * @param {Request} request
 * @param {Env} env
 * @param {ExecutionContext} ctx
 * @param {{
 *   key: string,
 *   mime: string,
 *   isPublic: boolean,
 *   publicCacheControl?: string,
 *   cacheKey?: Request,
 *   cached?: Response,
 *   rangeHeader?: string | null,
 *   byteSize?: number,
 *   maxRangeBytes?: number,
 *   logContext?: Record<string, unknown>,
 * }} options
 * @returns {Promise<Response>}
 */
export async function serveR2Media(request, env, ctx, {
	key,
	mime,
	isPublic,
	publicCacheControl = 'public, max-age=3600',
	cacheKey,
	cached,
	rangeHeader = null,
	byteSize,
	maxRangeBytes = 2 * 1024 * 1024,
	logContext = {},
}) {
	const cacheable = Boolean(isPublic && cacheKey && !rangeHeader);
	const cacheControl = isPublic ? publicCacheControl : 'private, no-store';
	if (cacheable && cached) {
		const cachedEtag = cached.headers.get('ETag');
		if (cachedEtag && etagMatches(request.headers.get('If-None-Match'), cachedEtag)) {
			await cached.body?.cancel();
			return new Response(null, {
				status: 304,
				headers: {
					ETag: cachedEtag,
					'Cache-Control': cached.headers.get('Cache-Control') ?? cacheControl,
				},
			});
		}
		return cached;
	}
	await cached?.body?.cancel();

	/** @type {{ start: number, end: number } | null} */
	let range = null;
	if (rangeHeader && typeof byteSize === 'number') {
		const parsedRange = parseByteRange(rangeHeader, byteSize);
		if (parsedRange === 'unsatisfiable') {
			return new Response(null, {
				status: 416,
				headers: { 'Content-Range': `bytes */${byteSize}` },
			});
		}
		if (parsedRange) {
			range = {
				start: parsedRange.start,
				end: Math.min(parsedRange.end, parsedRange.start + maxRangeBytes - 1),
			};
		}
	}

	const object = await env.MEDIA_BUCKET.get(
		key,
		range ? { range: { offset: range.start, length: range.end - range.start + 1 } } : undefined,
	);
	if (!object) {
		return new Response('Not found', { status: 404 });
	}
	if (!range && etagMatches(request.headers.get('If-None-Match'), object.httpEtag)) {
		await object.body?.cancel();
		return new Response(null, {
			status: 304,
			headers: { ETag: object.httpEtag, 'Cache-Control': cacheControl },
		});
	}

	const length = range ? range.end - range.start + 1 : object.size;
	/** @type {Record<string, string>} */
	const headers = {
		'Content-Type': mime,
		'Content-Disposition': 'inline',
		'Content-Length': String(length),
		ETag: object.httpEtag,
		'Cache-Control': cacheControl,
	};
	if (typeof byteSize === 'number') {
		headers['Accept-Ranges'] = 'bytes';
	}
	if (range && typeof byteSize === 'number') {
		headers['Content-Range'] = `bytes ${range.start}-${range.end}/${byteSize}`;
	}
	if (cacheable && cacheKey) {
		const [clientBody, cacheBody] = object.body.tee();
		ctx.waitUntil(caches.default.put(cacheKey, new Response(cacheBody, { status: 200, headers })).catch((error) => {
			logError(error, { ...logContext, operation: 'mediaCacheWrite' });
		}));
		return new Response(clientBody, { status: 200, headers });
	}
	return new Response(object.body, { status: range ? 206 : 200, headers });
}
