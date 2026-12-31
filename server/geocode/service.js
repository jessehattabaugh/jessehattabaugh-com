import {
	parseCoordinate,
	roundGeocodeCoord,
	geocodeCoordKey,
	formatNominatimLabel,
} from '../../shared/geo-location.js';
import {
	getCachedGeocodes,
	saveCachedGeocode,
	reserveGeocodeSlot,
	extendGeocodeBackoff,
} from '../data/geocode.js';
import { logError } from '../log.js';
/** @import { ExecutionContext } from '@cloudflare/workers-types' */
/** @import { Env } from '../types.js' */

/**
 * @typedef {object} GeocodeResult
 * @property {string | null} label
 * @property {boolean} resolved
 */

/**
 * @typedef {object} UpstreamResult
 * @property {boolean} ok
 * @property {string | null} label
 * @property {boolean} [throttled]
 */

const POSITIVE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const POSITIVE_MAX_AGE_S = 2_592_000;
const NEGATIVE_MAX_AGE_S = 604_800;
const UPSTREAM_TIMEOUT_MS = 2500;
const MIN_UPSTREAM_INTERVAL_MS = 1100;
const DEFAULT_MAX_THROTTLE_WAIT_MS = 2500;
const RATE_LIMIT_BACKOFF_DEFAULT_MS = 15_000;
const SERVICE_UNAVAILABLE_BACKOFF_MS = 5000;
const MIN_BACKOFF_MS = 5000;
const MAX_BACKOFF_MS = 60_000;
const DEFAULT_GEOCODE_URL = 'https://nominatim.openstreetmap.org/reverse';

/** @type {Map<string, Promise<UpstreamResult>>} */
const inflightByCoordKey = new Map();

/**
 * Parse a numeric `Retry-After` header in seconds, clamped to safe bounds.
 * @param {string | null} header
 * @param {number} fallbackMs
 * @returns {number}
 */
function parseRetryAfterMs(header, fallbackMs) {
	if (!header) { return fallbackMs; }
	const trimmed = header.trim();
	if (!/^\d+$/.test(trimmed)) { return fallbackMs; }
	const ms = Number(trimmed) * 1000;
	if (!Number.isFinite(ms)) { return fallbackMs; }
	return Math.max(MIN_BACKOFF_MS, Math.min(MAX_BACKOFF_MS, ms));
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function delay(ms) {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

/**
 * @param {string} origin
 * @param {string} coordKey
 */
function edgeCacheKey(origin, coordKey) {
	return new Request(new URL(`/_cache/geocode/v1/${encodeURIComponent(coordKey)}`, origin));
}

/**
 * @param {{ label: string | null, updatedAt: number } | undefined} entry
 * @param {number} nowMs
 */
function isFresh(entry, nowMs) {
	if (!entry || !Number.isFinite(entry.updatedAt)) { return false; }
	const ttl = entry.label ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS;
	return nowMs - entry.updatedAt < ttl;
}

/**
 * @param {string} origin
 * @param {string} coordKey
 * @param {string | null} label
 * @returns {Promise<void>}
 */
function putEdgeCache(origin, coordKey, label) {
	const maxAge = label ? POSITIVE_MAX_AGE_S : NEGATIVE_MAX_AGE_S;
	return caches.default.put(
		edgeCacheKey(origin, coordKey),
		Response.json({ label }, {
			headers: { 'Cache-Control': `public, max-age=${maxAge}` },
		}),
	).catch((error) => {
		logError(error, { feature: 'geocode', operation: 'cacheWrite', coordKey });
	});
}

/**
 * @param {string} origin
 * @param {string} coordKey
 * @returns {Promise<{ hit: true, label: string | null } | { hit: false }>}
 */
async function readEdgeCache(origin, coordKey) {
	try {
		const cached = await caches.default.match(edgeCacheKey(origin, coordKey));
		if (!cached) { return { hit: false }; }
		const data = /** @type {{ label?: unknown }} */ (await cached.json());
		const label = typeof data?.label === 'string' && data.label ? data.label : null;
		return { hit: true, label };
	} catch (error) {
		logError(error, { feature: 'geocode', operation: 'cacheRead', coordKey });
		return { hit: false };
	}
}

/**
 * Fetch a concise reverse-geocoded place name from Nominatim (or configured `GEOCODE_URL`)
 * behind an application-wide D1 rate-limit lease and in-isolate request deduplication.
 * Fails closed on throttle/DB errors so callers never bypass the 1 req/sec upstream cap.
 * @param {number} latitude
 * @param {number} longitude
 * @param {{ env: Env, ctx: ExecutionContext, origin: string, maxWaitMs?: number }} options
 * @returns {Promise<UpstreamResult>}
 */
async function fetchUpstreamGeocode(latitude, longitude, { env, ctx, origin, maxWaitMs = DEFAULT_MAX_THROTTLE_WAIT_MS }) {
	const roundedLat = roundGeocodeCoord(latitude);
	const roundedLon = roundGeocodeCoord(longitude);
	const coordKey = geocodeCoordKey(roundedLat, roundedLon);

	/** @type {URL} */
	let endpoint;
	try {
		endpoint = new URL(env.GEOCODE_URL || DEFAULT_GEOCODE_URL);
	} catch (error) {
		logError(error, { feature: 'geocode', operation: 'invalidEndpoint', coordKey });
		return { ok: false, label: null };
	}

	const rateKey = endpoint.origin;
	const dedupeKey = `${rateKey}|${coordKey}`;
	const existing = inflightByCoordKey.get(dedupeKey);
	if (existing) { return existing; }

	endpoint.searchParams.set('format', 'jsonv2');
	endpoint.searchParams.set('lat', String(roundedLat));
	endpoint.searchParams.set('lon', String(roundedLon));
	endpoint.searchParams.set('zoom', '10');
	endpoint.searchParams.set('addressdetails', '1');
	endpoint.searchParams.set('accept-language', 'en');

	const promise = (async () => {
		/** @type {{ allowed: boolean, waitMs: number }} */
		let slot;
		try {
			slot = await reserveGeocodeSlot(env.DB, {
				key: rateKey,
				intervalMs: MIN_UPSTREAM_INTERVAL_MS,
				maxWaitMs,
			});
		} catch (error) {
			logError(error, { feature: 'geocode', operation: 'rateLimitReserve', coordKey });
			return { ok: false, label: null, throttled: true };
		}

		if (!slot.allowed) {
			return { ok: false, label: null, throttled: true };
		}

		if (slot.waitMs > 0) {
			await delay(slot.waitMs);
			try {
				const rows = await getCachedGeocodes(env.DB, [coordKey]);
				const fresh = rows.get(coordKey);
				if (fresh && isFresh(fresh, Date.now())) {
					ctx.waitUntil(putEdgeCache(origin, coordKey, fresh.label));
					return { ok: true, label: fresh.label };
				}
			} catch (error) {
				logError(error, { feature: 'geocode', operation: 'dbRecheck', coordKey });
			}
		}

		try {
			const siteOrigin = env.SITE_ORIGIN || 'https://jessehattabaugh.com';
			const response = await fetch(endpoint.href, {
				headers: {
					'User-Agent': `jessehattabaugh-com/1.0 (+${siteOrigin})`,
					Accept: 'application/json',
					'Accept-Language': 'en',
				},
				signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
			});
			if (response.status === 429 || response.status === 503) {
				const fallbackMs = response.status === 429 ? RATE_LIMIT_BACKOFF_DEFAULT_MS : SERVICE_UNAVAILABLE_BACKOFF_MS;
				const backoffMs = parseRetryAfterMs(response.headers.get('Retry-After'), fallbackMs);
				ctx.waitUntil(extendGeocodeBackoff(env.DB, { key: rateKey, backoffMs }).catch((error) => {
					logError(error, { feature: 'geocode', operation: 'rateLimitBackoff', coordKey });
				}));
				logError(new Error(`Geocoder returned HTTP ${response.status}`), { feature: 'geocode', coordKey, status: response.status, backoffMs });
				return { ok: false, label: null, throttled: true };
			}
			if (!response.ok) {
				logError(new Error(`Geocoder returned HTTP ${response.status}`), { feature: 'geocode', coordKey, status: response.status });
				return { ok: false, label: null };
			}
			const payload = await response.json();
			const label = formatNominatimLabel(payload);
			await saveCachedGeocode(env.DB, coordKey, label, Date.now()).catch((error) => {
				logError(error, { feature: 'geocode', operation: 'dbWrite', coordKey });
			});
			ctx.waitUntil(putEdgeCache(origin, coordKey, label));
			return { ok: true, label };
		} catch (error) {
			logError(error, { feature: 'geocode', operation: 'upstreamFetch', coordKey });
			return { ok: false, label: null };
		}
	})().finally(() => {
		inflightByCoordKey.delete(dedupeKey);
	});

	inflightByCoordKey.set(dedupeKey, promise);
	return promise;
}

/**
 * Reverse-geocode a single coordinate pair using edge cache, D1 cache, and throttled Nominatim upstream.
 * @param {{ latitude: number, longitude: number }} coords
 * @param {{ env: Env, ctx: ExecutionContext, origin: string, awaitPersist?: boolean }} options
 * @returns {Promise<GeocodeResult>}
 */
export async function reverseGeocode({ latitude, longitude }, { env, ctx, origin }) {
	const lat = parseCoordinate(latitude, 90);
	const lon = parseCoordinate(longitude, 180);
	if (lat === null || lon === null) { return { label: null, resolved: false }; }

	const coordKey = geocodeCoordKey(lat, lon);
	const edge = await readEdgeCache(origin, coordKey);
	if (edge.hit) { return { label: edge.label, resolved: true }; }

	const nowMs = Date.now();
	/** @type {{ label: string | null, updatedAt: number } | undefined} */
	let stale;
	try {
		const rows = await getCachedGeocodes(env.DB, [coordKey]);
		const cached = rows.get(coordKey);
		if (cached) {
			if (isFresh(cached, nowMs)) {
				ctx.waitUntil(putEdgeCache(origin, coordKey, cached.label));
				return { label: cached.label, resolved: true };
			}
			stale = cached;
		}
	} catch (error) {
		logError(error, { feature: 'geocode', operation: 'dbRead', coordKey });
	}

	const upstream = await fetchUpstreamGeocode(lat, lon, { env, ctx, origin });
	if (!upstream.ok) {
		if (stale) { return { label: stale.label, resolved: true }; }
		return { label: null, resolved: false };
	}

	return { label: upstream.label, resolved: true };
}

/**
 * Reverse-geocode many coordinates with deduplication, one batched D1 lookup, and a globally throttled sequential upstream pass.
 * Keys exceeding `maxUpstream` or encountering a saturated global throttle return stale data or `{ label: null, resolved: false }`.
 * @param {Array<{ latitude: number, longitude: number }>} coordsList
 * @param {{ env: Env, ctx: ExecutionContext, origin: string, maxUpstream?: number }} options
 * @returns {Promise<Map<string, GeocodeResult>>}
 */
export async function reverseGeocodeBatch(coordsList, { env, ctx, origin, maxUpstream = 3 }) {
	/** @type {Map<string, { latitude: number, longitude: number }>} */
	const unique = new Map();
	for (const item of coordsList) {
		const lat = parseCoordinate(item.latitude, 90);
		const lon = parseCoordinate(item.longitude, 180);
		if (lat === null || lon === null) { continue; }
		const key = geocodeCoordKey(lat, lon);
		if (!unique.has(key)) {
			unique.set(key, { latitude: lat, longitude: lon });
		}
	}

	/** @type {Map<string, GeocodeResult>} */
	const results = new Map();
	if (unique.size === 0) { return results; }

	const allKeys = [...unique.keys()];
	const edgeEntries = await Promise.all(allKeys.map(async (key) => {
		return /** @type {const} */ ([key, await readEdgeCache(origin, key)]);
	}));

	/** @type {string[]} */
	const edgeMissKeys = [];
	for (const [key, entry] of edgeEntries) {
		if (entry.hit) {
			results.set(key, { label: entry.label, resolved: true });
		} else {
			edgeMissKeys.push(key);
		}
	}
	if (edgeMissKeys.length === 0) { return results; }

	const nowMs = Date.now();
	/** @type {Map<string, { label: string | null, updatedAt: number }>} */
	let dbRows = new Map();
	try {
		dbRows = await getCachedGeocodes(env.DB, edgeMissKeys);
	} catch (error) {
		logError(error, { feature: 'geocode', operation: 'dbBatchRead' });
	}

	/** @type {string[]} */
	const upstreamKeys = [];
	for (const key of edgeMissKeys) {
		const cached = dbRows.get(key);
		if (cached && isFresh(cached, nowMs)) {
			results.set(key, { label: cached.label, resolved: true });
			ctx.waitUntil(putEdgeCache(origin, key, cached.label));
		} else {
			upstreamKeys.push(key);
		}
	}

	const toFetch = upstreamKeys.slice(0, Math.max(0, maxUpstream));
	const skipped = upstreamKeys.slice(toFetch.length);

	// Sequential upstream lookups honor the per-page cap and short-circuit if the global throttle saturates.
	await toFetch.reduce(async (previous, key) => {
		const isThrottled = await previous;
		const stale = dbRows.get(key);
		if (isThrottled) {
			results.set(key, stale ? { label: stale.label, resolved: true } : { label: null, resolved: false });
			return true;
		}
		const coords = unique.get(key);
		if (!coords) { return false; }
		const upstream = await fetchUpstreamGeocode(coords.latitude, coords.longitude, { env, ctx, origin });
		if (!upstream.ok) {
			results.set(key, stale ? { label: stale.label, resolved: true } : { label: null, resolved: false });
			return Boolean(upstream.throttled);
		}
		results.set(key, { label: upstream.label, resolved: true });
		return false;
	}, Promise.resolve(false));

	for (const key of skipped) {
		const stale = dbRows.get(key);
		results.set(key, stale ? { label: stale.label, resolved: true } : { label: null, resolved: false });
	}

	return results;
}
