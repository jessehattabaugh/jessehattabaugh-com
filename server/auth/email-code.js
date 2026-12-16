import { toBase64url } from '../crypto/encoding.js';

// A code works without an email address or a requesting-browser cookie.
// Four groups of four base32 characters give it 80 random bits.
const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function createEmailCode() {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return Array.from(bytes, (byte, index) => {
		return (index && index % 4 === 0 ? '-' : '') + alphabet[byte % 32];
	}).join('');
}

/** The digest is itself the bearer token in the optional link. Both paths
 * consume the same verification record, including under concurrent POSTs.
 * @param {string} code
 */
export async function emailCodeToken(code) {
	const compact = code.replace(/[\s-]/g, '').toUpperCase();
	if (compact.length !== 16 || !Array.from(compact).every((char) => { return alphabet.includes(char); })) { return null; }
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(compact));
	return toBase64url(new Uint8Array(digest));
}
