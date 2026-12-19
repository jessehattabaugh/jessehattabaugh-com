import { decodeCbor } from './cbor.js';
import { ecdsaDerToRaw, toBase64url, fromBase64url } from '../crypto/encoding.js';
import { timingSafeEqualBytes, timingSafeEqualStrings } from '../crypto/timing-safe.js';

export { toBase64url, fromBase64url };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** @param {Uint8Array} authData */
function parseAuthData(authData) {
	if (authData.length < 37) {
		throw new Error('authenticatorData is too short');
	}

	const view = new DataView(authData.buffer, authData.byteOffset);
	const rpIdHash = authData.slice(0, 32);
	const flags = view.getUint8(32);
	const userPresent = (flags & 0x01) !== 0;
	const userVerified = (flags & 0x04) !== 0;
	const backedUp = (flags & 0x10) !== 0;
	const counter = view.getUint32(33, false); // big-endian

	let credentialId = null;
	let coseKey = null;

	if ((flags & 0x40) !== 0) {
		// Attested credential data present (AT flag)
		if (authData.length < 55) {
			throw new Error('authenticatorData is missing attested credential metadata');
		}
		const credIdLen = view.getUint16(53, false);
		if (authData.length < 55 + credIdLen) {
			throw new Error('authenticatorData credentialId is truncated');
		}
		credentialId = authData.slice(55, 55 + credIdLen);
		const coseKeyBytes = authData.slice(55 + credIdLen);
		const decoded = decodeCbor(coseKeyBytes);
		if (!(decoded instanceof Map)) {
			throw new Error('COSE key must be a CBOR map');
		}
		coseKey = /** @type {Map<number,unknown>} */ (decoded);
	}

	return { rpIdHash, userPresent, userVerified, backedUp, counter, credentialId, coseKey };
}

/**
 * Extract uncompressed EC public key (65 bytes: 0x04‖x‖y) from COSE key map.
 * Only ES256 (kty=2, alg=-7, crv=1) is supported.
 * @param {Map<number,unknown>} coseKey
 * @returns {Uint8Array}
 */
export function coseToPublicKey(coseKey) {
	const kty = coseKey.get(1);
	const alg = coseKey.get(3);
	const crv = coseKey.get(-1);
	const x = coseKey.get(-2);
	const y = coseKey.get(-3);

	if (
		kty !== 2 ||
		alg !== -7 ||
		crv !== 1 ||
		!(x instanceof Uint8Array) ||
		!(y instanceof Uint8Array) ||
		x.length !== 32 ||
		y.length !== 32
	) {
		throw new Error('Only ES256 (ECDSA P-256) passkeys are supported');
	}
	const pub = new Uint8Array(65);
	pub[0] = 0x04;
	pub.set(x, 1);
	pub.set(y, 33);
	return pub;
}

/**
 * @param {{ rpName: string, rpId: string, userId: string, displayName: string, excludeCredentials?: Array<{ id: string, transports?: string[] }> }} opts
 * @returns {{ challenge: string, options: object }}
 */
export function createRegistrationOptions({ rpName, rpId, userId, displayName, excludeCredentials = [] }) {
	const challenge = toBase64url(crypto.getRandomValues(new Uint8Array(32)));
	return {
		challenge,
		options: {
			rp: { name: rpName, id: rpId },
			user: { id: toBase64url(encoder.encode(userId)), name: displayName, displayName },
			challenge,
			pubKeyCredParams: [
				{ type: 'public-key', alg: -7 }, // ES256
			],
			excludeCredentials: excludeCredentials.map(({ id, transports }) => {
				return transports?.length ? { type: 'public-key', id, transports } : { type: 'public-key', id };
			}),
			timeout: 60000,
			attestation: 'none',
			authenticatorSelection: {
				residentKey: 'required',
				requireResidentKey: true,
				userVerification: 'preferred',
			},
		},
	};
}

/**
 * @param {{ rpId: string }} opts
 * @returns {{ challenge: string, options: object }}
 */
export function createAuthenticationOptions({ rpId }) {
	const challenge = toBase64url(crypto.getRandomValues(new Uint8Array(32)));
	return {
		challenge,
		options: {
			challenge,
			timeout: 60000,
			rpId,
			allowCredentials: [],
			userVerification: 'preferred',
		},
	};
}

/**
 * Verify WebAuthn clientDataJSON (type, origin, challenge) and RP ID hash.
 * @param {{ clientDataJSONB64: string, expectedType: string, expectedChallenge: string, expectedOrigin: string, expectedRPID: string, rpIdHash: Uint8Array }} opts
 * @returns {Promise<Uint8Array>} Decoded clientDataJSON bytes for signature verification.
 */
async function verifyClientDataAndRpId({ clientDataJSONB64, expectedType, expectedChallenge, expectedOrigin, expectedRPID, rpIdHash }) {
	const clientDataJSON = fromBase64url(clientDataJSONB64);
	const clientData = JSON.parse(decoder.decode(clientDataJSON));
	if (!clientData || typeof clientData !== 'object') {
		throw new Error('Invalid clientDataJSON');
	}
	if (clientData.type !== expectedType) {
		throw new Error('Invalid type');
	}
	if (clientData.origin !== expectedOrigin || clientData.crossOrigin === true) {
		throw new Error('Origin mismatch');
	}
	if (
		typeof clientData.challenge !== 'string' ||
		!(await timingSafeEqualStrings(clientData.challenge, expectedChallenge))
	) {
		throw new Error('Challenge mismatch');
	}
	const expectedHash = new Uint8Array(
		await crypto.subtle.digest('SHA-256', encoder.encode(expectedRPID)),
	);
	if (!timingSafeEqualBytes(expectedHash, rpIdHash)) {
		throw new Error('RP ID hash mismatch');
	}
	return clientDataJSON;
}

/**
 * @param {{ credential: unknown, expectedChallenge: string, expectedOrigin: string, expectedRPID: string }} opts
 * @returns {Promise<{ credentialId: string, publicKey: string, counter: number, backedUp: boolean, transports: string[] }>}
 */
export async function verifyRegistration({
	credential,
	expectedChallenge,
	expectedOrigin,
	expectedRPID,
}) {
	const response =
		credential && typeof credential === 'object' && 'response' in credential
			? /** @type {Record<string, unknown>} */ (credential.response)
			: null;
	if (
		!response ||
		typeof response !== 'object' ||
		typeof response.clientDataJSON !== 'string' ||
		typeof response.attestationObject !== 'string'
	) {
		throw new Error('Invalid registration credential');
	}

	const attestationObject = fromBase64url(response.attestationObject);
	const attestation = decodeCbor(attestationObject);
	if (!(attestation instanceof Map)) {
		throw new Error('Invalid attestation object');
	}
	const fmt = attestation.get('fmt');
	const attStmt = attestation.get('attStmt');
	if (fmt !== 'none') {
		throw new Error('Unsupported attestation format');
	}
	if (!(attStmt instanceof Map) || attStmt.size !== 0) {
		throw new Error('Invalid attestation statement for none format');
	}
	const authData = attestation.get('authData');
	if (!(authData instanceof Uint8Array)) {
		throw new Error('Missing authenticator data');
	}

	const { rpIdHash, userPresent, backedUp, counter, credentialId, coseKey } =
		parseAuthData(authData);
	if (!userPresent) {
		throw new Error('User not present');
	}
	if (!credentialId || !coseKey) {
		throw new Error('No credential data in authData');
	}

	await verifyClientDataAndRpId({
		clientDataJSONB64: response.clientDataJSON,
		expectedType: 'webauthn.create',
		expectedChallenge,
		expectedOrigin,
		expectedRPID,
		rpIdHash,
	});

	const publicKey = coseToPublicKey(coseKey);
	const transports = Array.isArray(response.transports)
		? response.transports.filter((item) => {
				return typeof item === 'string';
			})
		: [];

	return {
		credentialId: toBase64url(credentialId),
		publicKey: toBase64url(publicKey),
		counter,
		backedUp,
		transports,
	};
}

/**
 * @param {{ credential: unknown, expectedChallenge: string, expectedOrigin: string, expectedRPID: string, storedPublicKey: string, storedCounter: number }} opts
 * @returns {Promise<{ newCounter: number, backedUp: boolean }>}
 */
export async function verifyAuthentication({
	credential,
	expectedChallenge,
	expectedOrigin,
	expectedRPID,
	storedPublicKey,
	storedCounter,
}) {
	const response =
		credential && typeof credential === 'object' && 'response' in credential
			? /** @type {Record<string, unknown>} */ (credential.response)
			: null;
	if (
		!response ||
		typeof response !== 'object' ||
		typeof response.clientDataJSON !== 'string' ||
		typeof response.authenticatorData !== 'string' ||
		typeof response.signature !== 'string'
	) {
		throw new Error('Invalid authentication credential');
	}

	const authData = fromBase64url(response.authenticatorData);
	const { rpIdHash, userPresent, backedUp, counter } = parseAuthData(authData);

	if (!userPresent) {
		throw new Error('User not present');
	}

	const clientDataJSON = await verifyClientDataAndRpId({
		clientDataJSONB64: response.clientDataJSON,
		expectedType: 'webauthn.get',
		expectedChallenge,
		expectedOrigin,
		expectedRPID,
		rpIdHash,
	});

	// Replay attack guard (counter === 0 means authenticator doesn't use counters)
	if (storedCounter !== 0 && counter <= storedCounter) {
		throw new Error('Counter not incremented — possible cloned authenticator');
	}

	// Signed data = authData ‖ SHA-256(clientDataJSON)
	const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientDataJSON));
	const verData = new Uint8Array(authData.length + 32);
	verData.set(authData, 0);
	verData.set(clientDataHash, authData.length);

	const publicKeyBytes = fromBase64url(storedPublicKey);
	const publicKey = await crypto.subtle.importKey(
		'raw',
		publicKeyBytes,
		{ name: 'ECDSA', namedCurve: 'P-256' },
		false,
		['verify'],
	);

	const rawSig = ecdsaDerToRaw(fromBase64url(response.signature));
	const valid = await crypto.subtle.verify(
		{ name: 'ECDSA', hash: 'SHA-256' },
		publicKey,
		rawSig,
		verData,
	);
	if (!valid) {
		throw new Error('Signature verification failed');
	}

	return { newCounter: counter, backedUp };
}
