/** Shared SSRF-safe public URL validation for outbound push and metadata fetches. */

const MAX_URL_LENGTH = 2048;
const BLOCKED_HOST_SUFFIXES = [
	'.localhost',
	'.local',
	'.internal',
	'.arpa',
	'.lan',
	'.example',
	'.invalid',
	'.test',
	'.workers.dev',
];

/** @param {string} value */
export function hasWhitespaceOrControl(value) {
	if (/\s/.test(value)) { return true; }
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code <= 0x20 || code === 0x7f) { return true; }
	}
	return false;
}

/**
 * Validate a public HTTP(S) URL against SSRF targets.
 * Rejects IP literals, loopback/internal hostnames, credentials, non-default ports, and blocked origins.
 * @param {string} rawUrl
 * @param {{ httpsOnly?: boolean, allowFragment?: boolean, blockedOrigins?: Array<string | undefined> }} [options]
 * @returns {URL | null}
 */
export function parseSafePublicUrl(rawUrl, { httpsOnly = false, allowFragment = true, blockedOrigins = [] } = {}) {
	if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > MAX_URL_LENGTH || hasWhitespaceOrControl(rawUrl)) {
		return null;
	}
	let url;
	try { url = new URL(rawUrl); } catch { return null; }
	if (httpsOnly) {
		if (url.protocol !== 'https:' || url.port !== '') { return null; }
	} else {
		if (url.protocol !== 'https:' && url.protocol !== 'http:') { return null; }
		if (url.port && url.port !== '80' && url.port !== '443') { return null; }
	}
	if (url.username || url.password || (!allowFragment && url.hash)) { return null; }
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
	for (const blocked of blockedOrigins) {
		if (!blocked) { continue; }
		try {
			const blockedUrl = new URL(blocked);
			const blockedHost = blockedUrl.hostname.toLowerCase();
			if (url.origin === blockedUrl.origin || host === blockedHost || host.endsWith(`.${blockedHost}`)) {
				return null;
			}
		} catch {
			// Ignore malformed configured origins.
		}
	}
	return url;
}
