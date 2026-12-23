/** SSRF-safe OpenGraph metadata extraction for URLs embedded in Jessages posts. */
import { cleanRasterImage, MAX_OG_IMAGE_BYTES } from './media.js';
import { parseSafePublicUrl as validatePublicUrl } from '../../http/url.js';
import { parseYouTubeUrl } from './youtube.js';

const MAX_URLS_PER_POST = 3;
const MAX_HTML_BYTES = 65_536;
const MAX_OEMBED_BYTES = 16_384;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 4000;
const IMAGE_TIMEOUT_MS = 3000;

/**
 * @typedef {object} OpenGraphPreview
 * @property {string} url
 * @property {string} title
 * @property {string} description
 * @property {string} siteName
 * @property {string | null} imageMime
 * @property {Uint8Array | null} imageBlob
 * @property {number | null} imageWidth
 * @property {number | null} imageHeight
 */

/**
 * Check whether a URL is a safe public HTTP(S) target for server-side metadata fetches.
 * @param {string} rawUrl
 * @param {Array<string | undefined>} [blockedOrigins]
 * @returns {URL | null}
 */
export function parseSafePublicUrl(rawUrl, blockedOrigins = []) {
	return validatePublicUrl(rawUrl, { blockedOrigins });
}

/**
 * @param {string} text
 * @param {Array<string | undefined>} [blockedOrigins]
 * @returns {string[]}
 */
export function extractUrls(text, blockedOrigins = []) {
	const matches = text.match(/https?:\/\/[^\s<>()[\]"']+/gi) ?? [];
	/** @type {string[]} */
	const urls = [];
	const seen = new Set();
	for (const raw of matches) {
		const cleaned = raw.replace(/[.,!?;:)'"]+$/, '');
		const parsed = parseSafePublicUrl(cleaned, blockedOrigins);
		if (!parsed) { continue; }
		const normalized = parsed.href;
		if (seen.has(normalized)) { continue; }
		seen.add(normalized);
		urls.push(normalized);
		if (urls.length >= MAX_URLS_PER_POST) { break; }
	}
	return urls;
}

/** @param {string} value */
function decodeEntities(value) {
	return value
		.replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
			const code = Number.parseInt(hex, 16);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
		})
		.replace(/&#(\d+);/g, (_, dec) => {
			const code = Number.parseInt(dec, 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
		})
		.replace(/&quot;/gi, '"')
		.replace(/&apos;|&#39;/gi, "'")
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&nbsp;/gi, ' ')
		.replace(/&amp;/gi, '&')
		.replace(/\s+/g, ' ')
		.trim();
}

/**
 * @param {string} markup
 * @param {URL} baseUrl
 * @param {Array<string | undefined>} [blockedOrigins]
 */
function parseMetadata(markup, baseUrl, blockedOrigins = []) {
	/** @type {Map<string, string>} */
	const meta = new Map();
	const metaPattern = /<meta\s+([^>]*?)>/gi;
	let match;
	while ((match = metaPattern.exec(markup)) !== null) {
		const [, attrs] = match;
		const keyMatch = /\b(?:property|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>`]+))/i.exec(attrs);
		const contentMatch = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
		const key = (keyMatch?.[1] ?? keyMatch?.[2] ?? keyMatch?.[3] ?? '').toLowerCase();
		const content = contentMatch?.[1] ?? contentMatch?.[2] ?? contentMatch?.[3] ?? '';
		if (key && content && !meta.has(key)) {
			meta.set(key, decodeEntities(content));
		}
	}
	const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(markup);
	const fallbackTitle = titleMatch ? decodeEntities(titleMatch[1]) : '';
	const title = (meta.get('og:title') ?? meta.get('twitter:title') ?? fallbackTitle).slice(0, 200);
	const description = (meta.get('og:description') ?? meta.get('twitter:description') ?? meta.get('description') ?? '').slice(0, 400);
	const siteName = (meta.get('og:site_name') ?? baseUrl.hostname.replace(/^www\./, '')).slice(0, 100);
	const rawImage = meta.get('og:image') ?? meta.get('twitter:image') ?? '';
	let imageUrl = '';
	if (rawImage) {
		try {
			const resolved = parseSafePublicUrl(new URL(rawImage, baseUrl).href, blockedOrigins);
			if (resolved) { imageUrl = resolved.href; }
		} catch {
			// Ignore malformed og:image URLs.
		}
	}
	return { title, description, siteName, imageUrl };
}

/**
 * Fetch a URL safely with manual redirect validation, a single timeout across hops, and a byte cap.
 * @param {string} startUrl
 * @param {number} maxBytes
 * @param {number} timeoutMs
 * @param {string} accept
 * @param {{ allowedType: (mime: string) => boolean, rejectOversized?: boolean, blockedOrigins?: Array<string | undefined> }} options
 * @returns {Promise<{ finalUrl: URL, contentType: string, bytes: Uint8Array } | null>}
 */
async function safeFetchBounded(startUrl, maxBytes, timeoutMs, accept, { allowedType, rejectOversized = false, blockedOrigins = [] }) {
	let current = parseSafePublicUrl(startUrl, blockedOrigins);
	if (!current) { return null; }
	const deadline = AbortSignal.timeout(timeoutMs);
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		// Redirect hops and stream reads are inherently sequential.
		/* eslint-disable no-await-in-loop */
		const response = await fetch(current.href, {
			method: 'GET',
			redirect: 'manual',
			headers: {
				Accept: accept,
				'User-Agent': 'JessagesBot/1.0 (+https://jessehattabaugh.com/apps/messages/)',
			},
			signal: deadline,
		});
		if (response.status >= 300 && response.status < 400) {
			const location = response.headers.get('Location');
			await response.body?.cancel();
			if (!location || hop === MAX_REDIRECTS) { return null; }
			try {
				current = parseSafePublicUrl(new URL(location, current).href, blockedOrigins);
			} catch {
				return null;
			}
			if (!current) { return null; }
			continue;
		}
		if (!response.ok || !response.body) {
			await response.body?.cancel();
			return null;
		}
		const contentType = response.headers.get('Content-Type') ?? '';
		const mime = contentType.split(';')[0].trim().toLowerCase();
		const declaredLength = Number(response.headers.get('Content-Length'));
		if (!allowedType(mime) || (rejectOversized && Number.isFinite(declaredLength) && declaredLength > maxBytes)) {
			await response.body.cancel();
			return null;
		}
		const reader = response.body.getReader();
		/** @type {Uint8Array[]} */
		const chunks = [];
		let total = 0;
		try {
			while (total < maxBytes) {
				const { done, value } = await reader.read();
				if (done || !value) { break; }
				const remaining = maxBytes - total;
				const slice = value.byteLength > remaining ? value.slice(0, remaining) : value;
				chunks.push(slice);
				total += slice.byteLength;
			}
		} finally {
			await reader.cancel().catch(() => { return undefined; });
		}
		/* eslint-enable no-await-in-loop */
		const bytes = new Uint8Array(total);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return { finalUrl: current, contentType, bytes };
	}
	return null;
}

/**
 * Download and sanitize a preview thumbnail image, returning empty metadata on failure.
 * @param {string} imageUrl
 * @param {Array<string | undefined>} [blockedOrigins]
 * @returns {Promise<{ imageMime: string | null, imageBlob: Uint8Array | null, imageWidth: number | null, imageHeight: number | null }>}
 */
async function fetchPreviewImage(imageUrl, blockedOrigins = []) {
	if (!imageUrl) {
		return { imageMime: null, imageBlob: null, imageWidth: null, imageHeight: null };
	}
	try {
		const imageFetch = await safeFetchBounded(
			imageUrl,
			MAX_OG_IMAGE_BYTES + 1,
			IMAGE_TIMEOUT_MS,
			'image/jpeg, image/png, image/webp, image/gif',
			{
				allowedType: (mime) => { return !mime || mime.startsWith('image/'); },
				rejectOversized: true,
				blockedOrigins,
			},
		);
		if (imageFetch && imageFetch.bytes.byteLength <= MAX_OG_IMAGE_BYTES) {
			const cleaned = cleanRasterImage(/** @type {ArrayBuffer} */ (imageFetch.bytes.buffer), MAX_OG_IMAGE_BYTES);
			if (cleaned) {
				return {
					imageMime: cleaned.mime,
					imageBlob: cleaned.bytes,
					imageWidth: cleaned.width,
					imageHeight: cleaned.height,
				};
			}
		}
	} catch {
		// Keep text preview if the image fails to fetch or sanitize.
	}
	return { imageMime: null, imageBlob: null, imageWidth: null, imageHeight: null };
}

/**
 * Fetch YouTube title, channel name, and cached thumbnail via oEmbed instead of consent-walled HTML.
 * @param {import('./youtube.js').YouTubeVideo} youtube
 * @param {Array<string | undefined>} [blockedOrigins]
 * @returns {Promise<OpenGraphPreview | null>}
 */
async function fetchYouTubeOEmbed(youtube, blockedOrigins = []) {
	const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${youtube.id}`)}&format=json`;
	const fetched = await safeFetchBounded(
		endpoint,
		MAX_OEMBED_BYTES,
		FETCH_TIMEOUT_MS,
		'application/json',
		{
			allowedType: (mime) => { return !mime || mime === 'application/json' || mime === 'text/javascript'; },
			blockedOrigins,
		},
	);
	if (!fetched) { return null; }
	let parsed;
	try {
		parsed = JSON.parse(new TextDecoder().decode(fetched.bytes));
	} catch {
		return null;
	}
	if (!parsed || typeof parsed !== 'object') { return null; }
	const data = /** @type {Record<string, unknown>} */ (parsed);
	const title = typeof data.title === 'string' ? data.title.trim().slice(0, 200) : '';
	const authorName = typeof data['author_name'] === 'string' ? data['author_name'].trim().slice(0, 400) : '';
	const rawThumbnail = typeof data['thumbnail_url'] === 'string' ? data['thumbnail_url'] : '';
	let thumbnailUrl = '';
	if (rawThumbnail) {
		const resolved = parseSafePublicUrl(rawThumbnail, blockedOrigins);
		if (resolved) { thumbnailUrl = resolved.href; }
	}
	const image = await fetchPreviewImage(thumbnailUrl, blockedOrigins);
	return {
		url: youtube.watchUrl,
		title: title || 'YouTube video',
		description: authorName,
		siteName: 'YouTube',
		...image,
	};
}

/**
 * @param {string} rawUrl
 * @param {Array<string | undefined>} [blockedOrigins]
 * @returns {Promise<OpenGraphPreview | null>}
 */
export async function fetchOpenGraph(rawUrl, blockedOrigins = []) {
	try {
		const youtube = parseYouTubeUrl(rawUrl);
		if (youtube) {
			return await fetchYouTubeOEmbed(youtube, blockedOrigins);
		}
		const fetched = await safeFetchBounded(
			rawUrl,
			MAX_HTML_BYTES,
			FETCH_TIMEOUT_MS,
			'text/html, application/xhtml+xml;q=0.9',
			{
				allowedType: (mime) => { return !mime || mime === 'text/html' || mime === 'application/xhtml+xml'; },
				blockedOrigins,
			},
		);
		if (!fetched) { return null; }
		const markup = new TextDecoder().decode(fetched.bytes);
		const meta = parseMetadata(markup, fetched.finalUrl, blockedOrigins);
		if (!meta.title && !meta.description && !meta.imageUrl) { return null; }

		const image = await fetchPreviewImage(meta.imageUrl, blockedOrigins);
		return {
			url: fetched.finalUrl.href,
			title: meta.title || meta.siteName,
			description: meta.description,
			siteName: meta.siteName,
			...image,
		};
	} catch {
		return null;
	}
}

/**
 * @param {string} text
 * @param {Array<string | undefined>} [blockedOrigins]
 * @returns {Promise<OpenGraphPreview[]>}
 */
export async function fetchPostOpenGraph(text, blockedOrigins = []) {
	const urls = extractUrls(text, blockedOrigins);
	if (urls.length === 0) { return []; }
	const settled = await Promise.allSettled(urls.map((url) => { return fetchOpenGraph(url, blockedOrigins); }));
	/** @type {OpenGraphPreview[]} */
	const previews = [];
	for (const result of settled) {
		if (result.status === 'fulfilled' && result.value) {
			previews.push(result.value);
		}
	}
	return previews;
}
