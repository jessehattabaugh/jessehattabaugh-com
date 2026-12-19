import { toBase64url, fromBase64url } from '../crypto/encoding.js';

// A new host-only name retires legacy cookies scoped to /apps/messages, which
// otherwise survive sign-out after moving email sign-in to /login.
const SESSION_COOKIE = '__Host-msgsession';
const SESSION_DAYS = 30;
const SESSION_COOKIE_RE = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** @type {Map<string, CryptoKey>} */
const cachedKeys = new Map();

/** @param {string} secretB64 */
async function importKey(secretB64) {
	const cached = cachedKeys.get(secretB64);
	if (cached) { return cached; }
	const key = await crypto.subtle.importKey(
		'raw',
		fromBase64url(secretB64),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign', 'verify'],
	);
	if (cachedKeys.size >= 4) { cachedKeys.clear(); }
	cachedKeys.set(secretB64, key);
	return key;
}

/**
 * @param {string} sessionSecret base64url
 * @param {string} userId
 */
export async function createSession(sessionSecret, userId) {
	const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
	const payload = toBase64url(encoder.encode(JSON.stringify({ userId, exp })));
	const key = await importKey(sessionSecret);
	const sig = new Uint8Array(
		await crypto.subtle.sign('HMAC', key, encoder.encode(payload)),
	);
	return `${payload}.${toBase64url(sig)}`;
}

/**
 * @param {string} sessionSecret
 * @param {string} cookie
 * @returns {Promise<string | null>}
 */
export async function verifySession(sessionSecret, cookie) {
	const dot = cookie.lastIndexOf('.');
	if (dot < 0) {
		return null;
	}
	const payload = cookie.slice(0, dot);
	const sig = cookie.slice(dot + 1);
	try {
		const key = await importKey(sessionSecret);
		const valid = await crypto.subtle.verify(
			'HMAC',
			key,
			fromBase64url(sig),
			encoder.encode(payload),
		);
		if (!valid) {
			return null;
		}
		const data = JSON.parse(decoder.decode(fromBase64url(payload)));
		if (
			!data ||
			typeof data !== 'object' ||
			typeof data.exp !== 'number' ||
			!Number.isFinite(data.exp) ||
			data.exp < Math.floor(Date.now() / 1000) ||
			typeof data.userId !== 'string' ||
			!data.userId
		) {
			return null;
		}
		return data.userId;
	} catch {
		return null;
	}
}

/**
 * @param {Request} request
 * @param {string | undefined} sessionSecret
 * @returns {Promise<string | null>}
 */
export async function getSessionUser(request, sessionSecret) {
	if (!sessionSecret) {
		return null;
	}
	const header = request.headers.get('Cookie') ?? '';
	const match = header.match(SESSION_COOKIE_RE);
	if (!match) {
		return null;
	}
	return verifySession(sessionSecret, match[1]);
}

/**
 * @param {string} value
 * @param {boolean} [clear]
 */
export function sessionCookieHeader(value, clear = false) {
	const maxAge = clear ? 0 : SESSION_DAYS * 86400;
	return `${SESSION_COOKIE}=${clear ? '' : value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}
