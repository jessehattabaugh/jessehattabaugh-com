/** Client-side WebAuthn helpers: encoding, option preparation, response serialization. */
import { base64urlToBuf, bufToBase64url } from './base64url.js';

export { base64urlToBuf, bufToBase64url };

/** @param {unknown} value @returns {BufferSource} */
function toUserIdBuffer(value) {
	if (typeof value === 'string') {
		return new TextEncoder().encode(value);
	}
	if (value instanceof ArrayBuffer) {
		return value;
	}
	if (ArrayBuffer.isView(value)) {
		const copy = new Uint8Array(value.byteLength);
		copy.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
		return copy;
	}
	throw new TypeError('Invalid WebAuthn user.id');
}

/** @typedef {typeof PublicKeyCredential & { parseCreationOptionsFromJSON?: (options: object) => PublicKeyCredentialCreationOptions, parseRequestOptionsFromJSON?: (options: object) => PublicKeyCredentialRequestOptions }} WebAuthnL3Constructor */
/** @typedef {PublicKeyCredential & { toJSON?: () => object }} WebAuthnL3Credential */

/**
 * Convert server-side registration options (base64url strings) to
 * the ArrayBuffer form required by navigator.credentials.create().
 * @param {object} serverOptions
 * @returns {PublicKeyCredentialCreationOptions}
 */
export function parseRegistrationOptions(serverOptions) {
	const api = /** @type {WebAuthnL3Constructor} */ (PublicKeyCredential);
	if (typeof api.parseCreationOptionsFromJSON === 'function') {
		return api.parseCreationOptionsFromJSON(serverOptions);
	}
	const opts = /** @type {any} */ (serverOptions);
	return {
		...opts,
		challenge: base64urlToBuf(opts.challenge),
		user: {
			...opts.user,
			id: toUserIdBuffer(opts.user.id),
		},
		excludeCredentials: (opts.excludeCredentials ?? []).map((/** @type {any} */ c) => {
			return { ...c, id: base64urlToBuf(c.id) };
		}),
	};
}

/**
 * Convert server-side authentication options to the ArrayBuffer form.
 * @param {object} serverOptions
 * @returns {PublicKeyCredentialRequestOptions}
 */
export function parseAuthenticationOptions(serverOptions) {
	const api = /** @type {WebAuthnL3Constructor} */ (PublicKeyCredential);
	if (typeof api.parseRequestOptionsFromJSON === 'function') {
		return api.parseRequestOptionsFromJSON(serverOptions);
	}
	const opts = /** @type {any} */ (serverOptions);
	return {
		...opts,
		challenge: base64urlToBuf(opts.challenge),
		allowCredentials: (opts.allowCredentials ?? []).map((/** @type {any} */ c) => {
			return { ...c, id: base64urlToBuf(c.id) };
		}),
	};
}

/**
 * Serialize a PublicKeyCredential (registration) for JSON transport.
 * @param {PublicKeyCredential} credential
 */
export function serializeRegistrationCredential(credential) {
	const l3 = /** @type {WebAuthnL3Credential} */ (credential);
	if (typeof l3.toJSON === 'function') {
		return l3.toJSON();
	}
	const { response: rawResponse } = credential;
	const response = /** @type {AuthenticatorAttestationResponse} */ (rawResponse);
	return {
		id: credential.id,
		rawId: bufToBase64url(credential.rawId),
		type: credential.type,
		authenticatorAttachment: credential.authenticatorAttachment,
		clientExtensionResults: credential.getClientExtensionResults(),
		response: {
			clientDataJSON: bufToBase64url(response.clientDataJSON),
			attestationObject: bufToBase64url(response.attestationObject),
			transports: response.getTransports?.() ?? [],
		},
	};
}

/**
 * Serialize a PublicKeyCredential (authentication) for JSON transport.
 * @param {PublicKeyCredential} credential
 */
export function serializeAuthenticationCredential(credential) {
	const l3 = /** @type {WebAuthnL3Credential} */ (credential);
	if (typeof l3.toJSON === 'function') {
		return l3.toJSON();
	}
	const { response: rawResponse } = credential;
	const response = /** @type {AuthenticatorAssertionResponse} */ (rawResponse);
	return {
		id: credential.id,
		rawId: bufToBase64url(credential.rawId),
		type: credential.type,
		authenticatorAttachment: credential.authenticatorAttachment,
		clientExtensionResults: credential.getClientExtensionResults(),
		response: {
			clientDataJSON: bufToBase64url(response.clientDataJSON),
			authenticatorData: bufToBase64url(response.authenticatorData),
			signature: bufToBase64url(response.signature),
			userHandle: response.userHandle ? bufToBase64url(response.userHandle) : undefined,
		},
	};
}
