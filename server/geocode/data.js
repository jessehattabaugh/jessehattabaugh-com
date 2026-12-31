/** @import { DbClient } from '../types.js' */

/**
 * @typedef {object} CachedGeocodeRow
 * @property {string | null} label
 * @property {number} updatedAt
 */

const MAX_LOOKUP_CHUNK = 50;

/**
 * Load cached reverse-geocoding entries for the given 2-decimal coordinate keys.
 * @param {DbClient} db
 * @param {string[]} coordKeys
 * @returns {Promise<Map<string, CachedGeocodeRow>>}
 */
export async function getCachedGeocodes(db, coordKeys) {
	const unique = [...new Set(coordKeys.filter(Boolean))];
	/** @type {Map<string, CachedGeocodeRow>} */
	const result = new Map();
	if (unique.length === 0) { return result; }

	const statements = [];
	for (let i = 0; i < unique.length; i += MAX_LOOKUP_CHUNK) {
		const chunk = unique.slice(i, i + MAX_LOOKUP_CHUNK);
		const placeholders = chunk.map(() => { return '?'; }).join(', ');
		statements.push(
			db.prepare(
				`SELECT coord_key AS coordKey, label, updated_at AS updatedAt
				 FROM geocode_cache
				 WHERE coord_key IN (${placeholders})`,
			).bind(...chunk),
		);
	}

	const batches = await db.batch(statements);
	for (const batch of batches) {
		for (const raw of /** @type {Array<{ coordKey: string, label: string | null, updatedAt: number }>} */ (batch.results ?? [])) {
			result.set(raw.coordKey, {
				label: typeof raw.label === 'string' && raw.label ? raw.label : null,
				updatedAt: Number(raw.updatedAt),
			});
		}
	}
	return result;
}

/**
 * Persist a reverse-geocoding result (including `null` negative cache entries) in D1.
 * @param {DbClient} db
 * @param {string} coordKey
 * @param {string | null} label
 * @param {number} updatedAt
 */
export async function saveCachedGeocode(db, coordKey, label, updatedAt) {
	await db.prepare(
		`INSERT INTO geocode_cache (coord_key, label, updated_at)
		 VALUES (?, ?, ?)
		 ON CONFLICT(coord_key) DO UPDATE SET
		   label = excluded.label,
		   updated_at = excluded.updated_at`,
	).bind(coordKey, label, updatedAt).run();
}

/**
 * Atomically reserve the next upstream reverse-geocoding slot serialized on the D1 primary clock.
 * Returns `{ allowed: false, waitMs: 0 }` when the queue already exceeds `maxWaitMs`.
 * @param {DbClient} db
 * @param {{ key: string, intervalMs: number, maxWaitMs: number }} options
 * @returns {Promise<{ allowed: boolean, waitMs: number }>}
 */
export async function reserveGeocodeSlot(db, { key, intervalMs, maxWaitMs }) {
	const row = /** @type {{ nextAllowed: number, nowMs: number } | null} */ (
		await db.prepare(
			`INSERT INTO geocode_rate_limit (key, next_allowed)
			 VALUES (?1, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + ?2)
			 ON CONFLICT(key) DO UPDATE SET
			   next_allowed = CASE
			     WHEN geocode_rate_limit.next_allowed <= CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER)
			       THEN CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + ?2
			     ELSE geocode_rate_limit.next_allowed + ?2
			   END
			 WHERE geocode_rate_limit.next_allowed <= CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + ?3
			 RETURNING next_allowed AS nextAllowed, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) AS nowMs`,
		).bind(key, intervalMs, maxWaitMs).first()
	);
	if (!row) {
		return { allowed: false, waitMs: 0 };
	}
	const slotStart = Number(row.nextAllowed) - intervalMs;
	const waitMs = Math.max(0, slotStart - Number(row.nowMs));
	return { allowed: true, waitMs };
}

/**
 * Push the global upstream throttle forward after a `429` or `503` response.
 * @param {DbClient} db
 * @param {{ key: string, backoffMs: number }} options
 */
export async function extendGeocodeBackoff(db, { key, backoffMs }) {
	await db.prepare(
		`INSERT INTO geocode_rate_limit (key, next_allowed)
		 VALUES (?1, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + ?2)
		 ON CONFLICT(key) DO UPDATE SET
		   next_allowed = MAX(geocode_rate_limit.next_allowed, CAST(unixepoch('now', 'subsec') * 1000 AS INTEGER) + ?2)`,
	).bind(key, backoffMs).run();
}
