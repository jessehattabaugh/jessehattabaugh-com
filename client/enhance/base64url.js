/** Base64url encoding and decoding for browser WebAuthn and Push APIs. */

/**
 * Encode binary data to an unpadded base64url string.
 * @param {ArrayBuffer | ArrayBufferView} buf
 */
export function bufToBase64url(buf) {
	const bytes =
		buf instanceof ArrayBuffer
			? new Uint8Array(buf)
			: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
	let binary = '';
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/**
 * Decode a base64url string to bytes.
 * @param {string} b64url
 */
export function base64urlToBytes(b64url) {
	const padded = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
	return Uint8Array.from(atob(padded), (character) => {
		return character.charCodeAt(0);
	});
}

/**
 * Decode a base64url string to an ArrayBuffer.
 * @param {string} b64url
 */
export function base64urlToBuf(b64url) {
	return base64urlToBytes(b64url).buffer;
}
