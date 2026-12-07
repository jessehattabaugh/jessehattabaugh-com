import { ecdsaDerToRaw, fromBase64url, toBase64url } from '../crypto/encoding.js';

const encoder = new TextEncoder();
const DEFAULT_VAPID_CONTACT = 'mailto:notifications@jessehattabaugh.com';
const PUSH_TIMEOUT_MS = 8000;
const MAX_PUSH_ENDPOINT_LENGTH = 2048;
const BLOCKED_PUSH_HOST_SUFFIXES = [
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
function hasWhitespaceOrControl(value) {
	if (/\s/.test(value)) {
		return true;
	}
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i);
		if (code <= 0x20 || code === 0x7f) {
			return true;
		}
	}
	return false;
}

/**
 * Validate a Web Push subscription endpoint against SSRF targets.
 * Requires a clean public HTTPS URL on port 443 with no embedded credentials,
 * IP literals, loopback/internal hostnames, fragments, or site self-origins.
 * @param {string} endpoint
 * @param {Array<string | undefined>} [blockedOrigins]
 * @returns {boolean}
 */
export function validPushEndpoint(endpoint, blockedOrigins = []) {
	if (
		typeof endpoint !== 'string' ||
		endpoint.length === 0 ||
		endpoint.length > MAX_PUSH_ENDPOINT_LENGTH ||
		hasWhitespaceOrControl(endpoint)
	) {
		return false;
	}
	let url;
	try {
		url = new URL(endpoint);
	} catch {
		return false;
	}
	if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password || url.hash) {
		return false;
	}
	const host = url.hostname.toLowerCase();
	if (
		!host ||
		!host.includes('.') ||
		host.endsWith('.') ||
		host.startsWith('[') ||
		host.includes(':') ||
		/^\d+(?:\.\d+)*$/.test(host) ||
		BLOCKED_PUSH_HOST_SUFFIXES.some((suffix) => {
			return host.endsWith(suffix);
		})
	) {
		return false;
	}
	for (const blocked of blockedOrigins) {
		if (!blocked) {
			continue;
		}
		try {
			const blockedUrl = new URL(blocked);
			const blockedHost = blockedUrl.hostname.toLowerCase();
			if (
				url.origin === blockedUrl.origin ||
				host === blockedHost ||
				host.endsWith(`.${blockedHost}`)
			) {
				return false;
			}
		} catch {
			// Ignore malformed configured origins.
		}
	}
	return true;
}

/**
 * Validate base64url-encoded Web Push subscription keys per RFC 8291:
 * p256dh must decode to a 65-byte uncompressed P-256 point (0x04 || x || y),
 * and auth must decode to a 16-byte secret.
 * @param {string} p256dh
 * @param {string} auth
 * @returns {boolean}
 */
export function validPushKeys(p256dh, auth) {
	if (
		p256dh.length > 128 ||
		auth.length > 64 ||
		!/^[A-Za-z0-9_-]+={0,2}$/.test(p256dh) ||
		!/^[A-Za-z0-9_-]+={0,2}$/.test(auth)
	) {
		return false;
	}
	try {
		const keyBytes = fromBase64url(p256dh.replace(/=+$/, ''));
		const authBytes = fromBase64url(auth.replace(/=+$/, ''));
		return keyBytes.length === 65 && keyBytes[0] === 0x04 && authBytes.length === 16;
	} catch {
		return false;
	}
}

/**
 * Extract VAPID configuration from Worker environment bindings, or null if unset.
 * @param {{ VAPID_PUBLIC_KEY?: string, VAPID_PRIVATE_KEY?: string, VAPID_CONTACT?: string, SITE_ORIGIN?: string }} env
 */
export function vapidConfig(env) {
	if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
		return null;
	}
	return {
		vapidPublicKey: env.VAPID_PUBLIC_KEY,
		vapidPrivateKey: env.VAPID_PRIVATE_KEY,
		vapidContact: env.VAPID_CONTACT || DEFAULT_VAPID_CONTACT,
		blockedOrigins: env.SITE_ORIGIN ? [env.SITE_ORIGIN] : [],
	};
}

const JWT_TTL_SEC = 43200;
const JWT_REUSE_MARGIN_SEC = 3600;
const MAX_CACHED_JWTS = 64;
/** @type {Map<string, CryptoKey>} */
const cachedVapidKeys = new Map();
/** @type {Map<string, { jwt: string, exp: number }>} */
const cachedVapidJwts = new Map();

/** @param {string} privateKeyB64 */
async function importVapidKey(privateKeyB64) {
	const cached = cachedVapidKeys.get(privateKeyB64);
	if (cached) {
		return cached;
	}
	const key = await crypto.subtle.importKey(
		'pkcs8',
		fromBase64url(privateKeyB64),
		{ name: 'ECDSA', namedCurve: 'P-256' },
		false,
		['sign'],
	);
	if (cachedVapidKeys.size >= 4) { cachedVapidKeys.clear(); }
	cachedVapidKeys.set(privateKeyB64, key);
	return key;
}

/**
 * Sign a VAPID JWT with an already-imported P-256 ECDSA signing key.
 * @param {{ audience: string, subject: string, privateKey: CryptoKey }} opts
 * @returns {Promise<{ jwt: string, exp: number }>}
 */
async function signVapidJwtWithKey({ audience, subject, privateKey }) {
	const header = toBase64url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
	const exp = Math.floor(Date.now() / 1000) + JWT_TTL_SEC;
	const payload = toBase64url(
		encoder.encode(JSON.stringify({ aud: audience, exp, sub: subject })),
	);
	const signingInput = `${header}.${payload}`;

	const sig = new Uint8Array(
		await crypto.subtle.sign(
			{ name: 'ECDSA', hash: 'SHA-256' },
			privateKey,
			encoder.encode(signingInput),
		),
	);
	// Web Crypto ECDSA returns 64-byte IEEE P1363 (r || s) for P-256, matching
	// ES256 JWS (RFC 7518 §3.4); fall back to DER conversion only if non-64-byte.
	const rawSig = sig.length === 64 ? sig : ecdsaDerToRaw(sig);
	return { jwt: `${signingInput}.${toBase64url(rawSig)}`, exp };
}

/**
 * Sign a VAPID JWT for push service authorization.
 * @param {{ audience: string, subject: string, privateKeyB64: string }} opts
 * @returns {Promise<string>}  JWT string
 */
export async function signVapidJwt({ audience, subject, privateKeyB64 }) {
	const privateKey = await importVapidKey(privateKeyB64);
	const { jwt } = await signVapidJwtWithKey({ audience, subject, privateKey });
	return jwt;
}

// ── RFC 8291 payload encryption helpers ─────────────────────────────────────

/** Concatenate byte arrays. */
/** @param {...Uint8Array} parts */
function concat(...parts) {
	const total = parts.reduce((sum, p) => {
		return sum + p.length;
	}, 0);
	const out = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

/** HMAC-SHA-256. */
/** @param {Uint8Array} key @param {Uint8Array} data */
async function hmac(key, data) {
	const cryptoKey = await crypto.subtle.importKey(
		'raw',
		key,
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	);
	return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, data));
}

/** 4-byte big-endian record size. */
/** @param {number} n */
function recordSizeBytes(n) {
	const b = new Uint8Array(4);
	b[0] = (n >>> 24) & 0xff;
	b[1] = (n >>> 16) & 0xff;
	b[2] = (n >>> 8) & 0xff;
	b[3] = n & 0xff;
	return b;
}

/**
 * Encrypt a plaintext payload for Web Push per RFC 8291 ("aes128gcm" content coding).
 * Returns header || ciphertext as the POST body bytes.
 *
 * iOS/iPadOS Web Push silently drops empty (and unencrypted) payloads, so the
 * message content must be encrypted and non-empty to trigger a notification.
 * @param {string} plaintext  UTF-8 payload string
 * @param {string} uaPublicKeyB64  subscription p256dh (base64url, 65-byte uncompressed point)
 * @param {string} authSecretB64   subscription auth (base64url, 16 bytes)
 * @returns {Promise<Uint8Array>}
 */
export async function encryptPayload(plaintext, uaPublicKeyB64, authSecretB64) {
	const uaPublic = fromBase64url(uaPublicKeyB64);
	const authSecret = fromBase64url(authSecretB64);

	// Ephemeral application-server ECDH key pair (P-256).
	const keyPair = /** @type {CryptoKeyPair} */ (
		await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
	);
	const asPublic = new Uint8Array(
		/** @type {ArrayBuffer} */ (await crypto.subtle.exportKey('raw', keyPair.publicKey)),
	);

	const uaKey = await crypto.subtle.importKey(
		'raw',
		uaPublic,
		{ name: 'ECDH', namedCurve: 'P-256' },
		false,
		[],
	);

	// ecdh_secret = ECDH(as_private, ua_public)
	const ecdhSecret = new Uint8Array(
		await crypto.subtle.deriveBits(
			/** @type {{ name: string, $public: CryptoKey }} */ (
				/** @type {unknown} */ ({ name: 'ECDH', public: uaKey })
			),
			keyPair.privateKey,
			256,
		),
	);

	// PRK_key = HMAC-SHA-256(auth_secret, ecdh_secret)
	const prkKey = await hmac(authSecret, ecdhSecret);

	// IKM = HMAC-SHA-256(PRK_key, "WebPush: info" || 0x00 || ua_public || as_public || 0x01)
	const keyInfo = concat(
		encoder.encode('WebPush: info'),
		new Uint8Array([0]),
		uaPublic,
		asPublic,
	);
	const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));

	const salt = crypto.getRandomValues(new Uint8Array(16));

	// PRK = HMAC-SHA-256(salt, IKM)
	const prk = await hmac(salt, ikm);

	// CEK = HMAC-SHA-256(PRK, "Content-Encoding: aes128gcm" || 0x00 || 0x01)[0..15]
	const cekInfo = concat(
		encoder.encode('Content-Encoding: aes128gcm'),
		new Uint8Array([0]),
	);
	const cek = (await hmac(prk, concat(cekInfo, new Uint8Array([1])))).slice(0, 16);

	// NONCE = HMAC-SHA-256(PRK, "Content-Encoding: nonce" || 0x00 || 0x01)[0..11]
	const nonceInfo = concat(
		encoder.encode('Content-Encoding: nonce'),
		new Uint8Array([0]),
	);
	const nonce = (await hmac(prk, concat(nonceInfo, new Uint8Array([1])))).slice(0, 12);

	// Header = salt (16) || rs (4 = 4096) || idlen (1 = 65) || as_public (65)
	const header = concat(salt, recordSizeBytes(4096), new Uint8Array([asPublic.length]), asPublic);

	// Plaintext = content || 0x02 (padding delimiter)
	const plaintextBytes = concat(encoder.encode(plaintext), new Uint8Array([2]));

	const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, [
		'encrypt',
	]);
	// RFC 8188 aes128gcm records are decrypted with ZERO-length AAD. Authenticating
	// the local `header` here would produce a GCM tag the browser won't reproduce,
	// so the payload would be rejected before `event.data` can be read.
	const ciphertext = new Uint8Array(
		await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plaintextBytes),
	);

	return concat(header, ciphertext);
}

/**
 * Send a Web Push (encrypted payload per RFC 8291) to a single subscription.
 * @param {{
 *   endpoint: string,
 *   jwt: string,
 *   vapidPublicKey: string,
 *   encryptedBody: Uint8Array,
 *   ttl?: number,
 * }} opts
 * @returns {Promise<Response>}
 */
async function sendPush({ endpoint, jwt, vapidPublicKey, encryptedBody, ttl = 86400 }) {
	return fetch(endpoint, {
		method: 'POST',
		redirect: 'manual',
		headers: {
			Authorization: `vapid t=${jwt}, k=${vapidPublicKey}`,
			'Content-Encoding': 'aes128gcm',
			'Content-Type': 'application/octet-stream',
			TTL: String(ttl),
			Urgency: 'normal',
		},
		body: encryptedBody,
		signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
	});
}

/**
 * Send push notifications to all subscriptions, dropping expired ones and
 * logging delivery failures instead of swallowing rejections silently.
 * @param {Array<{ endpoint: string, p256dh: string, auth: string }>} subscriptions
 * @param {{ vapidPublicKey: string, vapidPrivateKey: string, vapidContact: string, blockedOrigins?: string[] }} vapid
 * @param {(endpoint: string) => Promise<unknown>} onGone  called when subscription is gone (410/404)
 * @param {string} payload  plaintext payload to encrypt and send (JSON string)
 * @returns {Promise<{ delivered: string[], gone: string[], failed: number }>}
 */
export async function notifyAll(subscriptions, vapid, onGone, payload) {
	if (subscriptions.length === 0) {
		return { delivered: [], gone: [], failed: 0 };
	}

	const privateKey = await importVapidKey(vapid.vapidPrivateKey);
	const nowSec = Math.floor(Date.now() / 1000);
	/** @type {Map<string, Promise<string>>} */
	const inFlightJwts = new Map();
	/** @param {string} origin */
	const jwtForOrigin = (origin) => {
		const cacheKey = `${vapid.vapidPublicKey}\0${vapid.vapidContact}\0${origin}`;
		const cached = cachedVapidJwts.get(cacheKey);
		if (cached && cached.exp - nowSec > JWT_REUSE_MARGIN_SEC) {
			return Promise.resolve(cached.jwt);
		}
		let promise = inFlightJwts.get(origin);
		if (!promise) {
			promise = signVapidJwtWithKey({
				audience: origin,
				subject: vapid.vapidContact,
				privateKey,
			}).then(({ jwt, exp }) => {
				if (cachedVapidJwts.size >= MAX_CACHED_JWTS) {
					const oldest = cachedVapidJwts.keys().next().value;
					if (oldest !== undefined) { cachedVapidJwts.delete(oldest); }
				}
				cachedVapidJwts.set(cacheKey, { jwt, exp });
				return jwt;
			});
			inFlightJwts.set(origin, promise);
		}
		return promise;
	};

	const results = await Promise.allSettled(
		subscriptions.map(async (sub) => {
			if (!validPushEndpoint(sub.endpoint, vapid.blockedOrigins)) {
				console.error('Web Push delivery blocked invalid endpoint');
				return { status: /** @type {const} */ ('failed'), endpoint: sub.endpoint };
			}
			const { origin } = new URL(sub.endpoint);
			const [jwt, encryptedBody] = await Promise.all([
				jwtForOrigin(origin),
				encryptPayload(payload, sub.p256dh, sub.auth),
			]);
			const res = await sendPush({
				endpoint: sub.endpoint,
				jwt,
				vapidPublicKey: vapid.vapidPublicKey,
				encryptedBody,
			});
			await res.body?.cancel();
			if (res.status === 410 || res.status === 404) {
				await onGone(sub.endpoint);
				return { status: /** @type {const} */ ('gone'), endpoint: sub.endpoint };
			}
			if (!res.ok) {
				console.error('Web Push delivery rejected', { origin, status: res.status });
				return { status: /** @type {const} */ ('failed'), endpoint: sub.endpoint };
			}
			return { status: /** @type {const} */ ('delivered'), endpoint: sub.endpoint };
		}),
	);

	/** @type {string[]} */
	const delivered = [];
	/** @type {string[]} */
	const gone = [];
	let failed = 0;

	for (let i = 0; i < results.length; i++) {
		const result = results[i];
		if (result.status === 'rejected') {
			failed++;
			let origin = 'invalid-endpoint';
			try {
				({ origin } = new URL(subscriptions[i].endpoint));
			} catch {
				// Keep fallback origin for malformed endpoints.
			}
			console.error('Web Push delivery failed', { origin, error: result.reason });
		} else if (result.value.status === 'delivered') {
			delivered.push(result.value.endpoint);
		} else if (result.value.status === 'gone') {
			gone.push(result.value.endpoint);
		} else {
			failed++;
		}
	}

	return { delivered, gone, failed };
}
