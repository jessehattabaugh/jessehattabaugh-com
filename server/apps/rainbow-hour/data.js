/** @import { D1Database } from '@cloudflare/workers-types' */
import { MAX_REPLY_DEPTH, chunkIds, attachRepliesByParent } from '../../social/threads.js';
import { MILES_TO_KM, distanceMiles } from '../../../shared/rainbow-hour/geometry.js';
import { parsePhotoExif } from '../../../shared/media/exif.js';

export { MAX_REPLY_DEPTH };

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
 * @property {number | null} score_threshold
 * @property {number | null} last_notified_at
 */

export const MAX_RAINBOW_SUBSCRIPTIONS = 1000;

/**
 * @typedef {Object} NewRainbowSubscription
 * @property {string} id
 * @property {string | null} [userId]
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
 * @property {number} scoreThreshold
 */

/**
 * Save (or refresh) a Rainbow Hour push subscription. Keyed by endpoint so a
 * device re-enabling alerts or adjusting tuning preferences updates in place
 * even when the subscription table is at capacity.
 * Returns `false` when inserting a new endpoint would exceed `maxSubscriptions`.
 * @param {D1Database} db
 * @param {NewRainbowSubscription} sub
 * @param {number} [maxSubscriptions]
 * @returns {Promise<boolean>}
 */
export async function saveRainbowSubscription(db, sub, maxSubscriptions = MAX_RAINBOW_SUBSCRIPTIONS) {
	const userId = sub.userId ?? null;
	const updated = await db
		.prepare(
			`UPDATE rainbow_subscriptions
			 SET user_id = ?,
			     p256dh = ?,
			     auth = ?,
			     latitude = ?,
			     longitude = ?,
			     timezone = ?,
			     max_sun_angle = ?,
			     altitude_m = ?,
			     rain_radius_mi = ?,
			     max_sun_cloud_pct = ?,
			     min_rain_prob_pct = ?,
			     score_threshold = ?
			 WHERE endpoint = ?`,
		)
		.bind(
			userId,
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
			sub.scoreThreshold,
			sub.endpoint,
		)
		.run();
	if ((updated.meta?.changes ?? 0) > 0) {
		return true;
	}
	const inserted = await db
		.prepare(
			`INSERT INTO rainbow_subscriptions (
			   id, user_id, endpoint, p256dh, auth, latitude, longitude, timezone,
			   max_sun_angle, altitude_m, rain_radius_mi, max_sun_cloud_pct, min_rain_prob_pct, score_threshold
			 )
			 SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
			 WHERE (SELECT COUNT(*) FROM rainbow_subscriptions) < ?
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
			   min_rain_prob_pct = excluded.min_rain_prob_pct,
			   score_threshold = excluded.score_threshold`,
		)
		.bind(
			sub.id,
			userId,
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
			sub.scoreThreshold,
			maxSubscriptions,
		)
		.run();
	return (inserted.meta?.changes ?? 0) > 0;
}

/**
 * Update an existing Rainbow Hour push subscription keyed by `sub.endpoint`.
 * Never inserts a new row or clears/overwrites an existing `user_id`.
 * @param {D1Database} db
 * @param {Omit<NewRainbowSubscription, 'id'>} sub
 * @returns {Promise<boolean>}
 */
export async function updateRainbowSubscription(db, sub) {
	const result = await db
		.prepare(
			`UPDATE rainbow_subscriptions
			 SET p256dh = ?,
			     auth = ?,
			     latitude = ?,
			     longitude = ?,
			     timezone = ?,
			     max_sun_angle = ?,
			     altitude_m = ?,
			     rain_radius_mi = ?,
			     max_sun_cloud_pct = ?,
			     min_rain_prob_pct = ?,
			     score_threshold = ?
			 WHERE endpoint = ?`,
		)
		.bind(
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
			sub.scoreThreshold,
			sub.endpoint,
		)
		.run();
	return (result.meta?.changes ?? 0) > 0;
}

/**
 * @param {D1Database} db
 * @param {string} endpoint
 */
export async function deleteRainbowSubscription(db, endpoint) {
	await db.prepare('DELETE FROM rainbow_subscriptions WHERE endpoint = ?').bind(endpoint).run();
}

/**
 * @param {D1Database} db
 * @param {string} endpoint
 */
export async function hasRainbowSubscription(db, endpoint) {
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
	const columns = 'id, user_id, endpoint, p256dh, auth, latitude, longitude, timezone, max_sun_angle, altitude_m, rain_radius_mi, max_sun_cloud_pct, min_rain_prob_pct, score_threshold, last_notified_at';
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

/**
 * @typedef {object} RainbowPost
 * @property {string} id
 * @property {string} userId
 * @property {string} senderName
 * @property {number} senderIsOwner
 * @property {string | null} replyToPostId
 * @property {string} content
 * @property {number | null} latitude
 * @property {number | null} longitude
 * @property {string | null} takenAt
 * @property {string | null} photoMime
 * @property {number | null} photoByteSize
 * @property {string} photoAlt
 * @property {number | null} photoWidth
 * @property {number | null} photoHeight
 * @property {import('../../../shared/media/exif.js').PhotoExif | null} [photoExif]
 * @property {string} createdAt
 * @property {number} likeCount
 * @property {boolean} likedByViewer
 * @property {number} replyCount
 * @property {RainbowPost[]} [replies]
 * @property {boolean} [hasMoreReplies]
 * @property {number} [distanceMi]
 * @property {Array<{ id: string, kind: 'image', alt: string, width: number | null, height: number | null }>} [media]
 */

/** @typedef {Omit<RainbowPost, 'likeCount' | 'likedByViewer' | 'replyCount' | 'replies' | 'hasMoreReplies' | 'media' | 'photoExif'> & { photoExifJson?: string | null }} BaseRainbowPostRow */

const POST_SELECT = `p.id, p.user_id AS userId, u.display_name AS senderName, u.is_owner AS senderIsOwner,
	p.reply_to_post_id AS replyToPostId, p.content, p.latitude, p.longitude, p.taken_at AS takenAt,
	p.photo_mime AS photoMime, p.photo_byte_size AS photoByteSize, p.photo_alt AS photoAlt,
	p.photo_width AS photoWidth, p.photo_height AS photoHeight, p.photo_exif_json AS photoExifJson,
	strftime('%Y-%m-%dT%H:%M:%fZ', p.created_at) AS createdAt`;

/**
 * Attach like counts, viewer like state, reply counts, and normalized media descriptors in chunked batches.
 * @param {D1Database} db
 * @param {BaseRainbowPostRow[]} rows
 * @param {string | null} [viewerUserId]
 * @returns {Promise<RainbowPost[]>}
 */
async function hydrateRainbowPosts(db, rows, viewerUserId = null) {
	if (rows.length === 0) { return []; }
	const ids = rows.map((row) => { return row.id; });
	/** @type {Array<ReturnType<D1Database['prepare']>>} */
	const statements = [];
	for (const chunk of chunkIds(ids)) {
		const placeholders = chunk.map(() => { return '?'; }).join(', ');
		statements.push(
			db.prepare(
				`SELECT post_id AS postId,
				        COUNT(*) AS likeCount,
				        MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS likedByViewer
				 FROM rainbow_post_likes
				 WHERE post_id IN (${placeholders})
				 GROUP BY post_id`,
			).bind(viewerUserId ?? '', ...chunk),
			db.prepare(
				`SELECT reply_to_post_id AS postId, COUNT(*) AS replyCount
				 FROM rainbow_posts
				 WHERE reply_to_post_id IN (${placeholders})
				 GROUP BY reply_to_post_id`,
			).bind(...chunk),
		);
	}
	const results = await db.batch(statements);
	/** @type {Map<string, { likeCount: number, likedByViewer: boolean }>} */
	const likesByPost = new Map();
	/** @type {Map<string, number>} */
	const replyCountsByPost = new Map();
	for (let i = 0; i < results.length; i += 2) {
		for (const raw of /** @type {Array<{ postId: string, likeCount: number, likedByViewer: number }>} */ (results[i].results)) {
			likesByPost.set(raw.postId, {
				likeCount: Number(raw.likeCount),
				likedByViewer: Boolean(raw.likedByViewer),
			});
		}
		for (const raw of /** @type {Array<{ postId: string, replyCount: number }>} */ (results[i + 1].results)) {
			replyCountsByPost.set(raw.postId, Number(raw.replyCount));
		}
	}
	return rows.map((row) => {
		const { photoExifJson, ...postRow } = row;
		const likes = likesByPost.get(postRow.id);
		return {
			...postRow,
			photoExif: parsePhotoExif(photoExifJson),
			likeCount: likes?.likeCount ?? 0,
			likedByViewer: likes?.likedByViewer ?? false,
			replyCount: replyCountsByPost.get(postRow.id) ?? 0,
			media: postRow.photoMime
				? [{ id: postRow.id, kind: /** @type {const} */ ('image'), alt: postRow.photoAlt, width: postRow.photoWidth, height: postRow.photoHeight }]
				: [],
		};
	});
}

/**
 * Fetch all descendant replies up to `maxDepth` levels beneath `rootIds` in one batched recursive CTE round trip.
 * @param {D1Database} db
 * @param {string[]} rootIds
 * @param {number} [maxDepth]
 * @returns {Promise<Array<BaseRainbowPostRow & { depth: number }>>}
 */
async function fetchDescendantReplies(db, rootIds, maxDepth = MAX_REPLY_DEPTH) {
	if (rootIds.length === 0 || maxDepth <= 0) { return []; }
	const statements = chunkIds(rootIds).map((chunk) => {
		const placeholders = chunk.map(() => { return '?'; }).join(', ');
		return db.prepare(
			`WITH RECURSIVE tree(id, depth) AS (
				SELECT id, 1
				FROM rainbow_posts
				WHERE reply_to_post_id IN (${placeholders})
				UNION ALL
				SELECT p.id, t.depth + 1
				FROM rainbow_posts p
				JOIN tree t ON p.reply_to_post_id = t.id
				WHERE t.depth < ?
			)
			SELECT ${POST_SELECT}, t.depth AS depth
			FROM tree t
			JOIN rainbow_posts p ON p.id = t.id
			JOIN users u ON u.id = p.user_id
			ORDER BY t.depth ASC, p.created_at ASC, p.rowid ASC`,
		).bind(...chunk, maxDepth);
	});
	const results = await db.batch(statements);
	/** @type {Array<BaseRainbowPostRow & { depth: number }>} */
	const replyRows = [];
	for (const result of results) {
		replyRows.push(.../** @type {Array<BaseRainbowPostRow & { depth: number }>} */ (result.results));
	}
	return replyRows;
}

/**
 * Assemble a flat depth-annotated list of hydrated replies into nested `replies` arrays beneath `roots`.
 * @param {RainbowPost[]} roots
 * @param {Array<RainbowPost & { depth: number }>} flatReplies
 * @param {number} [maxDepth]
 * @returns {RainbowPost[]}
 */
function buildReplyTree(roots, flatReplies, maxDepth = MAX_REPLY_DEPTH) {
	if (flatReplies.length === 0) {
		return roots.map((root) => { return { ...root, replies: [] }; });
	}
	/** @type {Set<string>} */
	const seen = new Set(roots.map((root) => { return root.id; }));
	/** @type {Map<number, RainbowPost[]>} */
	const byDepth = new Map();
	for (const item of flatReplies) {
		if (seen.has(item.id)) { continue; }
		seen.add(item.id);
		const { depth, ...reply } = item;
		/** @type {RainbowPost} */
		const node = depth >= maxDepth
			? { ...reply, replies: [], hasMoreReplies: reply.replyCount > 0 }
			: { ...reply, replies: [] };
		const bucket = byDepth.get(depth) ?? [];
		bucket.push(node);
		byDepth.set(depth, bucket);
	}
	let current = byDepth.get(maxDepth) ?? [];
	for (let depth = maxDepth; depth >= 2; depth -= 1) {
		current = attachRepliesByParent(byDepth.get(depth - 1) ?? [], current, (reply) => { return reply.replyToPostId; });
	}
	return attachRepliesByParent(roots, current, (reply) => { return reply.replyToPostId; });
}

export const MAX_DAILY_POSTS = 5;

/**
 * Count rainbow photo posts and replies created by `userId` in the last 24 hours.
 * Uses `idx_rainbow_posts_user(user_id, created_at DESC)`.
 * @param {D1Database} db
 * @param {string} userId
 * @returns {Promise<number>}
 */
export async function countRecentRainbowPosts(db, userId) {
	const row = /** @type {{ count: number } | null} */ (
		await db.prepare(
			`SELECT COUNT(*) AS count
			 FROM rainbow_posts
			 WHERE user_id = ? AND created_at > datetime('now', '-1 day')`,
		).bind(userId).first()
	);
	return Number(row?.count ?? 0);
}

/**
 * Create a new rainbow photo post or reply atomically if the user is under the daily limit.
 * @param {D1Database} db
 * @param {{
 *   id: string,
 *   userId: string,
 *   replyToPostId?: string | null,
 *   content: string,
 *   latitude?: number | null,
 *   longitude?: number | null,
 *   takenAt?: string | null,
 *   photo?: { mime: string, byteSize: number, alt: string, width: number | null, height: number | null, r2Key: string, exifJson?: string | null } | null,
 * }} post
 * @returns {Promise<boolean>}
 */
export async function createRainbowPost(db, {
	id,
	userId,
	replyToPostId = null,
	content,
	latitude = null,
	longitude = null,
	takenAt = null,
	photo = null,
}) {
	const result = await db.prepare(
		`INSERT INTO rainbow_posts (
		   id, user_id, reply_to_post_id, content, latitude, longitude, taken_at,
		   photo_mime, photo_byte_size, photo_alt, photo_width, photo_height, photo_r2_key, photo_exif_json
		 )
		 SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
		 WHERE (SELECT COUNT(*) FROM rainbow_posts WHERE user_id = ? AND created_at > datetime('now', '-1 day')) < ?`,
	).bind(
		id,
		userId,
		replyToPostId,
		content,
		latitude,
		longitude,
		takenAt,
		photo?.mime ?? null,
		photo?.byteSize ?? null,
		photo?.alt ?? '',
		photo?.width ?? null,
		photo?.height ?? null,
		photo?.r2Key ?? null,
		photo?.exifJson ?? null,
		userId,
		MAX_DAILY_POSTS,
	).run();
	return (result.meta?.changes ?? 0) === 1;
}

export const PHOTOS_PAGE_SIZE = 30;

/**
 * Parse a feed pagination cursor (`<ISO-or-SQLite-datetime>[_<rowid>]`) into SQLite UTC bounds.
 * Returns `null` when absent or malformed so callers fall back cleanly to the newest page.
 * @param {string | null | undefined} raw
 * @returns {{ createdAt: string, rowid: number | null } | null}
 */
export function parseBeforeCursor(raw) {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) { return null; }
	const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?Z?(?:_(\d+))?$/.exec(trimmed);
	if (!match) { return null; }
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const hour = Number(match[4]);
	const minute = Number(match[5]);
	const second = Number(match[6]);
	const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
	if (
		check.getUTCFullYear() !== year
		|| check.getUTCMonth() !== month - 1
		|| check.getUTCDate() !== day
		|| check.getUTCHours() !== hour
		|| check.getUTCMinutes() !== minute
		|| check.getUTCSeconds() !== second
	) {
		return null;
	}
	let rowid = null;
	if (match[7] !== undefined) {
		const parsedRowid = Number(match[7]);
		if (!Number.isSafeInteger(parsedRowid) || parsedRowid <= 0) { return null; }
		rowid = parsedRowid;
	}
	return {
		createdAt: `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}:${match[6]}`,
		rowid,
	};
}

/**
 * Fetch a page of top-level rainbow photo posts (newest first) with hydrated likes and nested replies.
 * @param {D1Database} db
 * @param {{ limit?: number, viewerUserId?: string | null, before?: string }} [options]
 * @returns {Promise<{ posts: RainbowPost[], hasOlder: boolean, olderCursor: string | null, isPaginated: boolean }>}
 */
export async function getRainbowPosts(db, { limit = PHOTOS_PAGE_SIZE, viewerUserId = null, before } = {}) {
	const bounded = Math.max(1, Math.min(limit, 100));
	const cursor = parseBeforeCursor(before);
	let whereSql = 'WHERE p.reply_to_post_id IS NULL';
	/** @type {Array<string | number>} */
	const params = [];
	if (cursor && cursor.rowid !== null) {
		whereSql += ' AND (p.created_at, p.rowid) < (?, ?)';
		params.push(cursor.createdAt, cursor.rowid);
	} else if (cursor) {
		whereSql += ' AND p.created_at < ?';
		params.push(cursor.createdAt);
	}
	params.push(bounded + 1);
	const { results } = await db.prepare(
		`SELECT ${POST_SELECT}, p.rowid AS rid
		 FROM rainbow_posts p
		 JOIN users u ON u.id = p.user_id
		 ${whereSql}
		 ORDER BY p.created_at DESC, p.rowid DESC
		 LIMIT ?`,
	).bind(...params).all();
	const allRows = /** @type {Array<BaseRainbowPostRow & { rid: number }>} */ (results);
	const hasOlder = allRows.length > bounded;
	const pageRows = hasOlder ? allRows.slice(0, bounded) : allRows;
	const lastRow = pageRows[pageRows.length - 1];
	const olderCursor = hasOlder && lastRow
		? `${lastRow.createdAt.replace(/\.000Z$/, 'Z')}_${lastRow.rid}`
		: null;
	if (pageRows.length === 0) {
		return { posts: [], hasOlder: false, olderCursor: null, isPaginated: Boolean(cursor) };
	}
	const rootRows = pageRows.map((entry) => {
		/** @type {Omit<typeof entry, 'rid'> & { rid?: number }} */
		const copy = { ...entry };
		delete copy.rid;
		return /** @type {BaseRainbowPostRow} */ (copy);
	});
	const replyRows = await fetchDescendantReplies(
		db,
		rootRows.map((row) => { return row.id; }),
		MAX_REPLY_DEPTH,
	);
	const hydratedAll = await hydrateRainbowPosts(db, [...rootRows, ...replyRows], viewerUserId);
	const hydratedRoots = hydratedAll.slice(0, rootRows.length);
	const hydratedReplies = hydratedAll.slice(rootRows.length).map((reply, index) => {
		return { ...reply, depth: Number(replyRows[index].depth) };
	});
	return {
		posts: buildReplyTree(hydratedRoots, hydratedReplies, MAX_REPLY_DEPTH),
		hasOlder,
		olderCursor,
		isPaginated: Boolean(cursor),
	};
}

export const NEARBY_POST_MAX_AGE_DAYS = 7;
export const NEARBY_POSTS_LIMIT = 10;

/**
 * Fetch recent top-level rainbow photo posts within `radiusMi` miles of `(latitude, longitude)`,
 * ordered newest first, with hydrated likes, replies, and great-circle `distanceMi`.
 * @param {D1Database} db
 * @param {{ latitude: number, longitude: number, radiusMi: number, limit?: number, viewerUserId?: string | null }} options
 * @returns {Promise<RainbowPost[]>}
 */
export async function getNearbyRainbowPosts(db, {
	latitude,
	longitude,
	radiusMi,
	limit = NEARBY_POSTS_LIMIT,
	viewerUserId = null,
}) {
	const dyDeg = (radiusMi * MILES_TO_KM) / 111;
	const cosLat = Math.max(0.05, Math.cos((latitude * Math.PI) / 180));
	const dxDeg = Math.min(180, dyDeg / cosLat);
	const { results } = await db.prepare(
		`SELECT ${POST_SELECT}
		 FROM rainbow_posts p
		 JOIN users u ON u.id = p.user_id
		 WHERE p.reply_to_post_id IS NULL
		   AND p.latitude IS NOT NULL
		   AND p.longitude IS NOT NULL
		   AND p.created_at > datetime('now', '-${NEARBY_POST_MAX_AGE_DAYS} days')
		   AND p.latitude BETWEEN ? AND ?
		   AND (ABS(p.longitude - ?) <= ? OR ABS(p.longitude - ?) >= 360 - ?)
		 ORDER BY p.created_at DESC, p.rowid DESC
		 LIMIT 100`,
	).bind(
		latitude - dyDeg,
		latitude + dyDeg,
		longitude,
		dxDeg,
		longitude,
		dxDeg,
	).all();

	/** @type {Array<{ row: BaseRainbowPostRow, distanceMi: number }>} */
	const matched = [];
	for (const row of /** @type {BaseRainbowPostRow[]} */ (results)) {
		if (row.latitude === null || row.longitude === null) { continue; }
		const dist = distanceMiles(latitude, longitude, row.latitude, row.longitude);
		if (dist <= radiusMi) {
			matched.push({ row, distanceMi: Math.round(dist * 10) / 10 });
			if (matched.length >= limit) { break; }
		}
	}
	if (matched.length === 0) { return []; }

	const rootRows = matched.map((item) => { return item.row; });
	const replyRows = await fetchDescendantReplies(
		db,
		rootRows.map((row) => { return row.id; }),
		MAX_REPLY_DEPTH,
	);
	const hydratedAll = await hydrateRainbowPosts(db, [...rootRows, ...replyRows], viewerUserId);
	const hydratedRoots = hydratedAll.slice(0, rootRows.length).map((post, index) => {
		return { ...post, distanceMi: matched[index].distanceMi };
	});
	const hydratedReplies = hydratedAll.slice(rootRows.length).map((reply, index) => {
		return { ...reply, depth: Number(replyRows[index].depth) };
	});
	return buildReplyTree(hydratedRoots, hydratedReplies, MAX_REPLY_DEPTH);
}

/**
 * Fetch a single rainbow post or reply by ID.
 * @param {D1Database} db
 * @param {string} postId
 * @param {string | null} [viewerUserId]
 * @returns {Promise<RainbowPost | null>}
 */
export async function getRainbowPostById(db, postId, viewerUserId = null) {
	const row = await db.prepare(
		`SELECT ${POST_SELECT}
		 FROM rainbow_posts p
		 JOIN users u ON u.id = p.user_id
		 WHERE p.id = ?`,
	).bind(postId).first();
	if (!row) { return null; }
	const [hydrated] = await hydrateRainbowPosts(db, [/** @type {BaseRainbowPostRow} */ (row)], viewerUserId);
	return hydrated ?? null;
}

/**
 * Walk ancestor posts in chronological order (`[root, ..., parent]`).
 * @param {D1Database} db
 * @param {RainbowPost} post
 * @param {string | null} [viewerUserId]
 * @returns {Promise<RainbowPost[]>}
 */
export async function getRainbowPostAncestors(db, post, viewerUserId = null) {
	if (!post.replyToPostId) { return []; }
	const { results } = await db.prepare(
		`WITH RECURSIVE ancestors(id, reply_to_post_id, depth) AS (
			SELECT id, reply_to_post_id, 1
			FROM rainbow_posts
			WHERE id = ?
			UNION ALL
			SELECT p.id, p.reply_to_post_id, a.depth + 1
			FROM rainbow_posts p
			JOIN ancestors a ON p.id = a.reply_to_post_id
			WHERE a.depth < 10 AND p.id != ?
		)
		SELECT ${POST_SELECT}
		FROM ancestors a
		JOIN rainbow_posts p ON p.id = a.id
		JOIN users u ON u.id = p.user_id
		ORDER BY a.depth DESC`,
	).bind(post.replyToPostId, post.id).all();
	/** @type {Set<string>} */
	const seen = new Set();
	/** @type {BaseRainbowPostRow[]} */
	const uniqueRows = [];
	for (const row of /** @type {BaseRainbowPostRow[]} */ (results)) {
		if (seen.has(row.id)) { continue; }
		seen.add(row.id);
		uniqueRows.push(row);
	}
	return hydrateRainbowPosts(db, uniqueRows, viewerUserId);
}

/**
 * Fetch nested replies for a single rainbow post permalink.
 * @param {D1Database} db
 * @param {string} postId
 * @param {string | null} [viewerUserId]
 * @returns {Promise<RainbowPost[]>}
 */
export async function getRainbowRepliesForPost(db, postId, viewerUserId = null) {
	const replyRows = await fetchDescendantReplies(db, [postId], MAX_REPLY_DEPTH);
	if (replyRows.length === 0) { return []; }
	const hydratedReplies = (await hydrateRainbowPosts(db, replyRows, viewerUserId)).map((reply, index) => {
		return { ...reply, depth: Number(replyRows[index].depth) };
	});
	return buildReplyTree([/** @type {RainbowPost} */ ({ id: postId })], hydratedReplies, MAX_REPLY_DEPTH)[0]?.replies ?? [];
}

/**
 * Return how many reply hops `postId` sits below `rootId` (or below a top-level post when `rootId` is null).
 * Returns `null` if missing, cyclic, or deeper than `maxDepth`.
 * @param {D1Database} db
 * @param {string} postId
 * @param {string | null} rootId
 * @param {{ maxDepth?: number }} [options]
 * @returns {Promise<number | null>}
 */
export async function getRainbowReplyDepthFromRoot(db, postId, rootId, { maxDepth = MAX_REPLY_DEPTH } = {}) {
	if (!postId) { return null; }
	if (rootId !== null && postId === rootId) { return 0; }
	const { results } = await db.prepare(
		`WITH RECURSIVE chain(id, reply_to_post_id, depth) AS (
			SELECT id, reply_to_post_id, 0
			FROM rainbow_posts
			WHERE id = ?
			UNION ALL
			SELECT p.id, p.reply_to_post_id, c.depth + 1
			FROM rainbow_posts p
			JOIN chain c ON p.id = c.reply_to_post_id
			WHERE c.depth < ?
		)
		SELECT id, reply_to_post_id AS replyToPostId, depth
		FROM chain
		ORDER BY depth ASC`,
	).bind(postId, maxDepth).all();
	/** @type {Set<string>} */
	const visited = new Set();
	for (const row of /** @type {Array<{ id: string, replyToPostId: string | null, depth: number }>} */ (results)) {
		if (visited.has(row.id)) { return null; }
		visited.add(row.id);
		if (rootId !== null && row.id === rootId) { return Number(row.depth); }
		if (rootId === null && !row.replyToPostId) { return Number(row.depth); }
		if (!row.replyToPostId) { return null; }
	}
	return null;
}

/**
 * Toggle a signed-in user's like on a rainbow photo post or reply.
 * @param {D1Database} db
 * @param {string} postId
 * @param {string} userId
 * @param {boolean} liked
 * @returns {Promise<{ id: string, likeCount: number, liked: boolean } | null>}
 */
export async function setRainbowPostLike(db, postId, userId, liked) {
	const existing = await db.prepare('SELECT id FROM rainbow_posts WHERE id = ?').bind(postId).first();
	if (!existing) { return null; }
	const writeStmt = liked
		? db.prepare('INSERT OR IGNORE INTO rainbow_post_likes (post_id, user_id) VALUES (?, ?)').bind(postId, userId)
		: db.prepare('DELETE FROM rainbow_post_likes WHERE post_id = ? AND user_id = ?').bind(postId, userId);
	const countStmt = db.prepare(
		`SELECT COUNT(*) AS likeCount,
		        MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS likedByViewer
		 FROM rainbow_post_likes
		 WHERE post_id = ?`,
	).bind(userId, postId);
	const [, countRes] = await db.batch([writeStmt, countStmt]);
	const [countRow] = /** @type {Array<{ likeCount: number, likedByViewer: number }>} */ (countRes.results);
	return {
		id: postId,
		likeCount: Number(countRow?.likeCount ?? 0),
		liked: Boolean(countRow?.likedByViewer),
	};
}

/**
 * Look up stored R2 photo metadata for a rainbow post.
 * @param {D1Database} db
 * @param {string} postId
 * @returns {Promise<{ id: string, mime: string, byteSize: number, r2Key: string } | null>}
 */
export async function getRainbowPhotoMetadata(db, postId) {
	const row = await db.prepare(
		`SELECT id, photo_mime AS mime, photo_byte_size AS byteSize, photo_r2_key AS r2Key
		 FROM rainbow_posts
		 WHERE id = ? AND photo_r2_key IS NOT NULL AND photo_mime IS NOT NULL`,
	).bind(postId).first();
	return /** @type {{ id: string, mime: string, byteSize: number, r2Key: string } | null} */ (row ?? null);
}

/**
 * Delete a rainbow photo post or reply (author or site owner only) and collect
 * IDs and R2 keys for the post and all cascaded descendant replies.
 * @param {D1Database} db
 * @param {string} postId
 * @param {{ userId: string, isOwner: boolean }} actor
 * @returns {Promise<
 *   | { status: 'not_found' }
 *   | { status: 'forbidden' }
 *   | { status: 'deleted', deletedIds: string[], r2Keys: string[], replyToPostId: string | null }
 * >}
 */
export async function deleteRainbowPost(db, postId, { userId, isOwner }) {
	const existing = /** @type {{ id: string, userId: string, replyToPostId: string | null } | null} */ (
		await db.prepare('SELECT id, user_id AS userId, reply_to_post_id AS replyToPostId FROM rainbow_posts WHERE id = ?').bind(postId).first()
	);
	if (!existing) { return { status: 'not_found' }; }
	if (!isOwner && existing.userId !== userId) { return { status: 'forbidden' }; }

	const subtreeStmt = db.prepare(
		`WITH RECURSIVE subtree(id, r2Key) AS (
			SELECT id, photo_r2_key FROM rainbow_posts WHERE id = ?
			UNION ALL
			SELECT p.id, p.photo_r2_key
			FROM rainbow_posts p
			JOIN subtree s ON p.reply_to_post_id = s.id
		)
		SELECT id, r2Key FROM subtree`,
	).bind(postId);
	const deleteStmt = isOwner
		? db.prepare('DELETE FROM rainbow_posts WHERE id = ?').bind(postId)
		: db.prepare('DELETE FROM rainbow_posts WHERE id = ? AND user_id = ?').bind(postId, userId);

	const [subtreeRes, deleteRes] = await db.batch([subtreeStmt, deleteStmt]);
	if ((deleteRes.meta?.changes ?? 0) === 0) {
		return { status: 'not_found' };
	}
	const rows = /** @type {Array<{ id: string, r2Key: string | null }>} */ (subtreeRes.results ?? []);
	return {
		status: 'deleted',
		deletedIds: rows.map((row) => { return row.id; }),
		r2Keys: rows.flatMap((row) => { return row.r2Key ? [row.r2Key] : []; }),
		replyToPostId: existing.replyToPostId,
	};
}
