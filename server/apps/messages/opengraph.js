/** SSRF-safe OpenGraph metadata extraction for URLs embedded in Jessages posts. */
import { cleanRasterImage, MAX_OG_IMAGE_BYTES } from './media.js';

const MAX_URLS_PER_POST = 3;
const MAX_HTML_BYTES = 65_536;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 4000;
const IMAGE_TIMEOUT_MS = 3000;
const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.arpa', '.lan', '.invalid', '.test'];

/**
 * @typedef {object} OpenGraphPreview
 * @property {string} url
 * @property {string} title
 * @property {string} description
 * @property {string} siteName
 * @property {string | null} imageMime
 * @property {Uint8Array | null} imageBlob
 */

/** @param {string} value */
function hasWhitespaceOrControl(value) {
	if (/\s/.test(value)) { return true; }
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code <= 0x20 || code === 0x7f) { return true; }
	}
	return false;
}

/**
 * Check whether a URL is a safe public HTTP(S) target for server-side metadata fetches.
 * Rejects IP literals, loopback/internal hostnames, credentials, and non-default ports.
 * @param {string} rawUrl
 * @returns {URL | null}
 */
export function parseSafePublicUrl(rawUrl) {
	if (!rawUrl || rawUrl.length > 2048 || hasWhitespaceOrControl(rawUrl)) { return null; }
	let url;
	try { url = new URL(rawUrl); } catch { return null; }
	if (url.protocol !== 'https:' && url.protocol !== 'http:') { return null; }
	if (url.username || url.password) { return null; }
	if (url.port && url.port !== '80' && url.port !== '443') { return null; }
	const host = url.hostname.toLowerCase();
	if (
		!host ||
		host === 'localhost' ||
		!host.includes('.') ||
		host.endsWith('.') ||
		host.startsWith('[') ||
		host.includes(':') ||
		/^\d+(?:\.\d+)*$/.test(host) ||
		BLOCKED_HOST_SUFFIXES.some((suffix) => { return host.endsWith(suffix); })
	) {
		return null;
	}
	return url;
}

/**
 * Extract up to 3 unique public HTTP(S) URLs from post text.
 * @param {string} text
 * @returns {string[]}
 */
export function extractUrls(text) {
	const matches = text.match(/https?:\/\/[^\s<>()[\]"']+/gi) ?? [];
	/** @type {string[]} */
	const urls = [];
	const seen = new Set();
	for (const raw of matches) {
		const cleaned = raw.replace(/[.,!?;:)'"]+$/, '');
		const parsed = parseSafePublicUrl(cleaned);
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
 * Parse OpenGraph, Twitter Card, and fallback title/description tags from HTML head.
 * @param {string} markup
 * @param {URL} baseUrl
 */
function parseMetadata(markup, baseUrl) {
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
			const resolved = parseSafePublicUrl(new URL(rawImage, baseUrl).href);
			if (resolved) { imageUrl = resolved.href; }
		} catch {
			// Ignore malformed og:image URLs.
		}
	}
	return { title, description, siteName, imageUrl };
}

/**
 * Fetch a URL safely with manual redirect validation and a byte cap.
 * @param {string} startUrl
 * @param {number} maxBytes
 * @param {number} timeoutMs
 * @param {string} accept
 * @returns {Promise<{ finalUrl: URL, contentType: string, bytes: Uint8Array } | null>}
 */
async function safeFetchBounded(startUrl, maxBytes, timeoutMs, accept) {
	let current = parseSafePublicUrl(startUrl);
	if (!current) { return null; }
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
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (response.status >= 300 && response.status < 400) {
			const location = response.headers.get('Location');
			await response.body?.cancel();
			if (!location || hop === MAX_REDIRECTS) { return null; }
			try {
				current = parseSafePublicUrl(new URL(location, current).href);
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
 * Fetch OpenGraph metadata (and an optional sanitized preview image) for a single URL.
 * @param {string} rawUrl
 * @returns {Promise<OpenGraphPreview | null>}
 */
export async function fetchOpenGraph(rawUrl) {
	try {
		const fetched = await safeFetchBounded(rawUrl, MAX_HTML_BYTES, FETCH_TIMEOUT_MS, 'text/html, application/xhtml+xml;q=0.9');
		if (!fetched) { return null; }
		const type = fetched.contentType.split(';')[0].trim().toLowerCase();
		if (type && type !== 'text/html' && type !== 'application/xhtml+xml') { return null; }
		const markup = new TextDecoder().decode(fetched.bytes);
		const meta = parseMetadata(markup, fetched.finalUrl);
		if (!meta.title && !meta.description && !meta.imageUrl) { return null; }

		let imageMime = null;
		let imageBlob = null;
		if (meta.imageUrl) {
			try {
				const imageFetch = await safeFetchBounded(meta.imageUrl, MAX_OG_IMAGE_BYTES + 1, IMAGE_TIMEOUT_MS, 'image/jpeg, image/png, image/webp, image/gif');
				if (imageFetch && imageFetch.bytes.byteLength <= MAX_OG_IMAGE_BYTES) {
					const cleaned = cleanRasterImage(/** @type {ArrayBuffer} */ (imageFetch.bytes.buffer), MAX_OG_IMAGE_BYTES);
					if (cleaned) {
						imageMime = cleaned.mime;
						imageBlob = cleaned.bytes;
					}
				}
			} catch {
				// Keep text preview if the OG image fails to fetch or sanitize.
			}
		}
		return {
			url: fetched.finalUrl.href,
			title: meta.title || meta.siteName,
			description: meta.description,
			siteName: meta.siteName,
			imageMime,
			imageBlob,
		};
	} catch {
		return null;
	}
}

/**
 * Extract and fetch OpenGraph previews for all public URLs in a post.
 * @param {string} text
 * @returns {Promise<OpenGraphPreview[]>}
 */
export async function fetchPostOpenGraph(text) {
	const urls = extractUrls(text);
	if (urls.length === 0) { return []; }
	const settled = await Promise.allSettled(urls.map((url) => { return fetchOpenGraph(url); }));
	/** @type {OpenGraphPreview[]} */
	const previews = [];
	for (const result of settled) {
		if (result.status === 'fulfilled' && result.value) {
			previews.push(result.value);
		}
	}
	return previews;
}
