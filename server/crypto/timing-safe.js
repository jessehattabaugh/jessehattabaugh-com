const encoder = new TextEncoder();

/**
 * Constant-time comparison for equal-length byte buffers using Cloudflare's
 * native SubtleCrypto timingSafeEqual primitive.
 * @param {ArrayBuffer | ArrayBufferView} a
 * @param {ArrayBuffer | ArrayBufferView} b
 * @returns {boolean}
 */
export function timingSafeEqualBytes(a, b) {
	if (a.byteLength !== b.byteLength) {
		return false;
	}
	return crypto.subtle.timingSafeEqual(a, b);
}

/**
 * Constant-time comparison for arbitrary-length secret strings.
 * Hashing both values with SHA-256 normalizes length so neither content nor
 * byte length leaks through comparison timing.
 * @param {string} a
 * @param {string} b
 * @returns {Promise<boolean>}
 */
export async function timingSafeEqualStrings(a, b) {
	const [hashA, hashB] = await Promise.all([
		crypto.subtle.digest('SHA-256', encoder.encode(a)),
		crypto.subtle.digest('SHA-256', encoder.encode(b)),
	]);
	return crypto.subtle.timingSafeEqual(hashA, hashB);
}
