/** @import { D1Database } from '@cloudflare/workers-types' */

/**
 * @typedef {Object} RainbowSubscription
 * @property {string} id
 * @property {string | null} user_id
 * @property {string} endpoint
 * @property {string} p256dh
 * @property {string} auth
 * @property {number} latitude
 * @property {number} longitude
 * @property {string} timezone
 * @property {number | null} max_sun_angle
 * @property {number | null} altitude_m
 * @property {number | null} rain_radius_mi
 * @property {number | null} max_sun_cloud_pct
 * @property {number | null} min_rain_prob_pct
 * @property {number | null} last_notified_at
 */

/**
 * @typedef {Object} NewRainbowSubscription
 * @property {string} id
 * @property {string} userId
 * @property {string} endpoint
 * @property {string} p256dh
 * @property {string} auth
 * @property {number} latitude
 * @property {number} longitude
 * @property {string} timezone
 * @property {number} maxSunAngle
 * @property {number | null} altitudeM
 * @property {number} rainRadiusMi
 * @property {number} maxSunCloudPct
 * @property {number} minRainProbPct
 */

/**
 * Save (or refresh) a Rainbow Hour push subscription. Keyed by endpoint so a
 * device re-enabling alerts or adjusting tuning preferences updates in place.
 * @param {D1Database} db
 * @param {NewRainbowSubscription} sub
 */
export async function saveRainbowSubscription(db, sub) {
	await db
		.prepare(
			`INSERT INTO rainbow_subscriptions (
			   id, user_id, endpoint, p256dh, auth, latitude, longitude, timezone,
			   max_sun_angle, altitude_m, rain_radius_mi, max_sun_cloud_pct, min_rain_prob_pct
			 )
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT(endpoint) DO UPDATE SET
			   user_id = excluded.user_id,
			   p256dh = excluded.p256dh,
			   auth = excluded.auth,
			   latitude = excluded.latitude,
			   longitude = excluded.longitude,
			   timezone = excluded.timezone,
			   max_sun_angle = excluded.max_sun_angle,
			   altitude_m = excluded.altitude_m,
			   rain_radius_mi = excluded.rain_radius_mi,
			   max_sun_cloud_pct = excluded.max_sun_cloud_pct,
			   min_rain_prob_pct = excluded.min_rain_prob_pct`,
		)
		.bind(
			sub.id,
			sub.userId,
			sub.endpoint,
			sub.p256dh,
			sub.auth,
			sub.latitude,
			sub.longitude,
			sub.timezone,
			sub.maxSunAngle,
			sub.altitudeM,
			sub.rainRadiusMi,
			sub.maxSunCloudPct,
			sub.minRainProbPct,
		)
		.run();
}

/**
 * @param {D1Database} db
 * @param {string} endpoint
 * @param {string} [userId]
 */
export async function deleteRainbowSubscription(db, endpoint, userId) {
	if (userId) {
		await db.prepare('DELETE FROM rainbow_subscriptions WHERE endpoint = ? AND user_id = ?').bind(endpoint, userId).run();
		return;
	}
	await db.prepare('DELETE FROM rainbow_subscriptions WHERE endpoint = ?').bind(endpoint).run();
}

/**
 * @param {D1Database} db
 * @param {string} endpoint
 * @param {string} [userId]
 */
export async function hasRainbowSubscription(db, endpoint, userId) {
	if (userId) {
		return !!(await db.prepare('SELECT 1 FROM rainbow_subscriptions WHERE endpoint = ? AND user_id = ?').bind(endpoint, userId).first());
	}
	return !!(await db.prepare('SELECT 1 FROM rainbow_subscriptions WHERE endpoint = ?').bind(endpoint).first());
}

/**
 * Subscriptions eligible for a wake check (never notified, or last notified
 * at or before `notifiedBeforeMs`), for the cron to filter by sun position and forecast.
 * @param {D1Database} db
 * @param {number} [notifiedBeforeMs]
 * @returns {Promise<RainbowSubscription[]>}
 */
export function listRainbowSubscriptions(db, notifiedBeforeMs) {
	const columns = 'id, user_id, endpoint, p256dh, auth, latitude, longitude, timezone, max_sun_angle, altitude_m, rain_radius_mi, max_sun_cloud_pct, min_rain_prob_pct, last_notified_at';
	const statement = notifiedBeforeMs === undefined
		? db.prepare(`SELECT ${columns} FROM rainbow_subscriptions`)
		: db.prepare(`SELECT ${columns} FROM rainbow_subscriptions WHERE last_notified_at IS NULL OR last_notified_at <= ?`).bind(notifiedBeforeMs);
	return statement
		.all()
		.then((result) => {
			return /** @type {RainbowSubscription[]} */ (/** @type {unknown} */ (result.results ?? []));
		});
}

/**
 * @param {D1Database} db
 * @param {string[]} endpoints
 * @param {number} atMs Unix epoch milliseconds
 */
export async function markRainbowNotified(db, endpoints, atMs) {
	if (endpoints.length === 0) {
		return;
	}
	const statement = db.prepare(
		'UPDATE rainbow_subscriptions SET last_notified_at = ? WHERE endpoint = ?',
	);
	await db.batch(
		endpoints.map((endpoint) => {
			return statement.bind(atMs, endpoint);
		}),
	);
}
