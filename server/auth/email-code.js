import { toBase64url } from '../crypto/encoding.js';

export const EMAIL_CODE_LENGTH = 6;
const CODE_MODULUS = 10 ** EMAIL_CODE_LENGTH;
const UNBIASED_LIMIT = Math.floor(0x1_0000_0000 / CODE_MODULUS) * CODE_MODULUS;

/** Generate a uniformly random 6-digit verification code using rejection sampling. */
export function createEmailCode() {
	const buffer = new Uint32Array(1);
	let value = UNBIASED_LIMIT;
	while (value >= UNBIASED_LIMIT) {
		crypto.getRandomValues(buffer);
		[value] = buffer;
	}
	return String(value % CODE_MODULUS).padStart(EMAIL_CODE_LENGTH, '0');
}

/** Generate an independent 256-bit bearer token for the optional email link. */
export function createEmailToken() {
	return toBase64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** Strip whitespace/hyphens and return the 6 digits, or null when malformed.
 * @param {string} code
 */
export function normalizeEmailCode(code) {
	const compact = code.replace(/[\s-]/g, '');
	return /^\d{6}$/.test(compact) ? compact : null;
}

/** Hash a 6-digit email code for indexed lookup separate from the link token.
 * @param {string} code
 */
export async function emailCodeHash(code) {
	const compact = normalizeEmailCode(code);
	if (!compact) { return null; }
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(compact));
	return toBase64url(new Uint8Array(digest));
}
