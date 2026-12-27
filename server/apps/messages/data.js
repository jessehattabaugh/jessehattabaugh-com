/** @import { D1Database } from '@cloudflare/workers-types' */
import { MAX_REPLY_DEPTH, chunkIds, attachRepliesByParent, walkAncestors } from '../../social/threads.js';
import { baseSlugForPost, pickAvailableSlug } from './slug.js';
import { parsePhotoExif } from '../../../shared/media/exif.js';

export { MAX_REPLY_DEPTH };

/**
 * @typedef {object} MessageMediaItem
 * @property {string} id
 * @property {string} messageId
 * @property {'image' | 'video'} kind
 * @property {string} mime
 * @property {number} byteSize
 * @property {string} alt
 * @property {number | null} [width]
 * @property {number | null} [height]
 * @property {import('../../../shared/media/exif.js').PhotoExif | null} [exif]
 */

/**
 * @typedef {object} MessageLinkPreview
 * @property {string} id
 * @property {string} messageId
 * @property {string} url
 * @property {string} title
 * @property {string} description
 * @property {string} siteName
 * @property {boolean} hasImage
 * @property {number | null} [imageWidth]
 * @property {number | null} [imageHeight]
 */

/**
 * @typedef {object} HydratedMessage
 * @property {string} id
 * @property {string} slug
 * @property {string} conversationId
 * @property {string} sender_user_id
 * @property {string} content
 * @property {string} senderName
 * @property {number} senderIsOwner
 * @property {string} createdAt
 * @property {string | null} publishedAt
 * @property {string | null} replyToMessageId
 * @property {number} verified
 * @property {number} isPublic
 * @property {MessageMediaItem[]} media
 * @property {MessageLinkPreview[]} previews
 * @property {number} likeCount
 * @property {boolean} likedByViewer
 * @property {number} replyCount
 * @property {HydratedMessage[]} [replies]
 * @property {boolean} [hasMoreReplies]
 * @property {{ id: string, slug: string, senderName: string, content: string, isPublic: number } | null} [replyTo]
 */

/** @typedef {Omit<HydratedMessage, 'slug' | 'media' | 'previews' | 'likeCount' | 'likedByViewer' | 'replyCount' | 'replies' | 'hasMoreReplies' | 'replyTo'> & { slug: string | null }} BaseMessageRow */

/** @param {unknown} error */
function isSlugConflictError(error) {
	return error instanceof Error && /UNIQUE constraint failed: messages\.slug/i.test(error.message);
}

/**
 * Fetch all existing slugs matching `baseSlug` or `baseSlug-%`.
 * @param {D1Database} db
 * @param {string} baseSlug
 * @returns {Promise<Set<string>>}
 */
async function findExistingSlugs(db, baseSlug) {
	// Range scan (`'-'` = 0x2D, `'.'` = 0x2E) stays within idx_messages_slug as a
	// covering index and avoids D1's 50-byte LIKE pattern length limit.
	const { results } = await db
		.prepare('SELECT slug FROM messages WHERE slug IS NOT NULL AND (slug = ? OR (slug >= ? AND slug < ?))')
		.bind(baseSlug, `${baseSlug}-`, `${baseSlug}.`)
		.all();
	return new Set(
		/** @type {Array<{ slug: string }>} */ (results).map((row) => { return row.slug; }),
	);
}

/**
 * Choose an available slug for `baseSlug`, switching to a random suffix after repeated collisions.
 * @param {D1Database} db
 * @param {string} baseSlug
 * @param {boolean} [useRandomSuffix]
 * @returns {Promise<string>}
 */
async function allocateSlug(db, baseSlug, useRandomSuffix = false) {
	if (useRandomSuffix) {
		return `${baseSlug.slice(0, 51)}-${crypto.randomUUID().slice(0, 8)}`;
	}
	const existing = await findExistingSlugs(db, baseSlug);
	return pickAvailableSlug(baseSlug, existing);
}

/**
 * Persist a generated slug for a legacy message row whose `slug` is still NULL.
 * Concurrent requests converge on whichever writer wins the conditional update.
 * @param {D1Database} db
 * @param {{ id: string, content: string, alt?: string, mediaKind?: 'image' | 'video' | null }} post
 * @param {number} [attempt]
 * @returns {Promise<string>}
 */
async function assignMissingSlug(db, post, attempt = 0) {
	const baseSlug = baseSlugForPost(post);
	const candidate = await allocateSlug(db, baseSlug, attempt >= 4);
	try {
		const result = await db
			.prepare('UPDATE messages SET slug = ? WHERE id = ? AND slug IS NULL')
			.bind(candidate, post.id)
			.run();
		if ((result.meta?.changes ?? 0) > 0) {
			return candidate;
		}
		const existing = /** @type {{ slug: string | null } | null} */ (
			await db.prepare('SELECT slug FROM messages WHERE id = ?').bind(post.id).first()
		);
		if (existing?.slug) {
			return existing.slug;
		}
	} catch (error) {
		if (!isSlugConflictError(error) || attempt >= 5) {
			throw error;
		}
		return assignMissingSlug(db, post, attempt + 1);
	}
	if (attempt >= 5) {
		throw new Error(`Could not assign slug for message ${post.id}`);
	}
	return assignMissingSlug(db, post, attempt + 1);
}

/**
 * Assign slugs sequentially in chronological order so older posts claim unsuffixed base slugs.
 * @param {D1Database} db
 * @param {Array<{ id: string, content: string, alt?: string, mediaKind?: 'image' | 'video' | null }>} items
 * @param {number} [index]
 * @param {Map<string, string>} [assigned]
 * @returns {Promise<Map<string, string>>}
 */
async function assignSlugsSequentially(db, items, index = 0, assigned = new Map()) {
	if (index >= items.length) { return assigned; }
	const item = items[index];
	assigned.set(item.id, await assignMissingSlug(db, item));
	return assignSlugsSequentially(db, items, index + 1, assigned);
}

/**
 * Backfill NULL slugs in chronological batches so older legacy posts resolve reliably by slug.
 * @param {D1Database} db
 * @param {number} [batchesRemaining]
 * @returns {Promise<number>}
 */
async function backfillLegacySlugs(db, batchesRemaining = 20) {
	if (batchesRemaining <= 0) { return 0; }
	const { results } = await db
		.prepare(
			`SELECT m.id, m.content,
			        COALESCE((SELECT mm.alt FROM message_media mm WHERE mm.message_id = m.id ORDER BY mm.created_at ASC, mm.rowid ASC LIMIT 1), '') AS alt,
			        (SELECT mm.kind FROM message_media mm WHERE mm.message_id = m.id ORDER BY mm.created_at ASC, mm.rowid ASC LIMIT 1) AS mediaKind
			 FROM messages m
			 WHERE m.slug IS NULL
			 ORDER BY m.created_at ASC, m.rowid ASC
			 LIMIT 100`,
		)
		.all();
	const rows = /** @type {Array<{ id: string, content: string, alt: string, mediaKind: 'image' | 'video' | null }>} */ (results);
	if (rows.length === 0) { return 0; }
	await assignSlugsSequentially(db, rows);
	if (rows.length < 100) { return rows.length; }
	return rows.length + await backfillLegacySlugs(db, batchesRemaining - 1);
}

/**
 * Attach media, OpenGraph link previews, like counts, and public reply counts to a list of message rows
 * in chunked queries to stay under Cloudflare D1's 100-bound-parameter limit.
 * @param {D1Database} db
 * @param {BaseMessageRow[]} rows
 * @param {string | null} [viewerUserId]
 * @returns {Promise<HydratedMessage[]>}
 */
async function hydrateMessages(db, rows, viewerUserId = null) {
	if (rows.length === 0) { return []; }
	const ids = rows.map((row) => { return row.id; });
	/** @type {Array<ReturnType<D1Database['prepare']>>} */
	const statements = [];
	for (const chunk of chunkIds(ids)) {
		const placeholders = chunk.map(() => { return '?'; }).join(', ');
		statements.push(
			db.prepare(
				`SELECT id, message_id AS messageId, kind, mime, byte_size AS byteSize, alt, width, height, exif_json AS exifJson
				 FROM message_media
				 WHERE message_id IN (${placeholders})
				 ORDER BY created_at ASC, rowid ASC`,
			).bind(...chunk),
			db.prepare(
				`SELECT id, message_id AS messageId, url, title, description, site_name AS siteName,
				   (image_blob IS NOT NULL OR image_r2_key IS NOT NULL) AS hasImage, image_width AS imageWidth, image_height AS imageHeight
				 FROM message_link_previews
				 WHERE message_id IN (${placeholders})
				 ORDER BY created_at ASC, rowid ASC`,
			).bind(...chunk),
			db.prepare(
				`SELECT message_id AS messageId,
				        COUNT(*) AS likeCount,
				        MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS likedByViewer
				 FROM message_likes
				 WHERE message_id IN (${placeholders})
				 GROUP BY message_id`,
			).bind(viewerUserId ?? '', ...chunk),
			db.prepare(
				`SELECT reply_to_message_id AS messageId, COUNT(*) AS replyCount
				 FROM messages
				 WHERE reply_to_message_id IN (${placeholders})
				   AND is_public = 1
				 GROUP BY reply_to_message_id`,
			).bind(...chunk),
		);
	}
	const results = await db.batch(statements);

	/** @type {Map<string, MessageMediaItem[]>} */
	const mediaByMessage = new Map();
	/** @type {Map<string, MessageLinkPreview[]>} */
	const previewsByMessage = new Map();
	/** @type {Map<string, { likeCount: number, likedByViewer: boolean }>} */
	const likesByMessage = new Map();
	/** @type {Map<string, number>} */
	const replyCountsByMessage = new Map();
	for (let i = 0; i < results.length; i += 4) {
		for (const raw of /** @type {Array<Omit<MessageMediaItem, 'exif'> & { exifJson?: string | null }>} */ (results[i].results)) {
			const { exifJson, ...item } = raw;
			const list = mediaByMessage.get(item.messageId) ?? [];
			list.push({ ...item, exif: parsePhotoExif(exifJson) });
			mediaByMessage.set(item.messageId, list);
		}
		for (const raw of /** @type {Array<Omit<MessageLinkPreview, 'hasImage'> & { hasImage: number }>} */ (results[i + 1].results)) {
			const list = previewsByMessage.get(raw.messageId) ?? [];
			list.push({ ...raw, hasImage: Boolean(raw.hasImage) });
			previewsByMessage.set(raw.messageId, list);
		}
		for (const raw of /** @type {Array<{ messageId: string, likeCount: number, likedByViewer: number }>} */ (results[i + 2].results)) {
			likesByMessage.set(raw.messageId, {
				likeCount: Number(raw.likeCount),
				likedByViewer: Boolean(raw.likedByViewer),
			});
		}
		for (const raw of /** @type {Array<{ messageId: string, replyCount: number }>} */ (results[i + 3].results)) {
			replyCountsByMessage.set(raw.messageId, Number(raw.replyCount));
		}
	}

	const missingSlugRows = rows
		.filter((row) => { return !row.slug; })
		.sort((a, b) => { return a.createdAt.localeCompare(b.createdAt); })
		.map((row) => {
			const firstMedia = mediaByMessage.get(row.id)?.[0];
			return {
				id: row.id,
				content: row.content,
				alt: firstMedia?.alt ?? '',
				mediaKind: firstMedia?.kind ?? null,
			};
		});
	const assignedSlugs = missingSlugRows.length
		? await assignSlugsSequentially(db, missingSlugRows)
		: new Map();

	return rows.map((row) => {
		const likes = likesByMessage.get(row.id);
		const slug = row.slug || assignedSlugs.get(row.id) || '';
		return {
			...row,
			slug,
			media: mediaByMessage.get(row.id) ?? [],
			previews: previewsByMessage.get(row.id) ?? [],
			likeCount: likes?.likeCount ?? 0,
			likedByViewer: likes?.likedByViewer ?? false,
			replyCount: replyCountsByMessage.get(row.id) ?? 0,
		};
	});
}

/**
 * @param {D1Database} db
 * @param {string} visitorUserId
 * @returns {Promise<{ id: string, visitor_user_id: string, created_at: string }>}
 */
export async function getOrCreateConversation(db, visitorUserId) {
	const row = await db
		.prepare(
			`INSERT INTO conversations (id, visitor_user_id) VALUES (?, ?)
			 ON CONFLICT(visitor_user_id) DO UPDATE SET visitor_user_id = excluded.visitor_user_id
			 RETURNING id, visitor_user_id, created_at`,
		)
		.bind(crypto.randomUUID(), visitorUserId)
		.first();
	if (!row) {
		throw new Error('Failed to get or create conversation');
	}
	return /** @type {{ id: string, visitor_user_id: string, created_at: string }} */ (row);
}

/**
 * @param {D1Database} db
 * @param {number} [limit]
 * @param {number} [offset]
 * @returns {Promise<{ items: Array<{ id: string, visitor_user_id: string, display_name: string, last_at: string | null }>, hasMore: boolean }>}
 */
export async function getAllConversations(db, limit = 100, offset = 0) {
	const boundedLimit = Math.max(1, Math.min(limit, 100));
	const boundedOffset = Math.max(0, offset);
	const { results } = await db
		.prepare(
			`SELECT c.id, c.visitor_user_id, u.display_name,
			   (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id) AS last_at
			 FROM conversations c
			 JOIN users u ON c.visitor_user_id = u.id
			 WHERE u.is_owner = 0
			 ORDER BY last_at DESC, c.created_at DESC, c.id ASC
			 LIMIT ? OFFSET ?`,
		)
		.bind(boundedLimit + 1, boundedOffset)
		.all();
	const rows = /** @type {Array<{ id: string, visitor_user_id: string, display_name: string, last_at: string | null }>} */ (
		results
	);
	return {
		items: rows.slice(0, boundedLimit),
		hasMore: rows.length > boundedLimit,
	};
}

const MESSAGE_SELECT = `m.id, m.slug, m.conversation_id AS conversationId, m.sender_user_id, m.content,
			   m.reply_to_message_id AS replyToMessageId,
			   (m.verified_at IS NOT NULL) AS verified, m.is_public AS isPublic,
			   u.display_name AS senderName, u.is_owner AS senderIsOwner,
			   strftime('%Y-%m-%dT%H:%M:%fZ', m.created_at) AS createdAt,
			   CASE WHEN m.published_at IS NOT NULL THEN strftime('%Y-%m-%dT%H:%M:%fZ', m.published_at) ELSE NULL END AS publishedAt`;

/**
 * Fetch one chronological page of messages in a conversation using optional cursor IDs.
 * @param {D1Database} db
 * @param {string} conversationId
 * @param {{ limit?: number, before?: string, after?: string }} [options]
 * @returns {Promise<{ items: HydratedMessage[], hasOlder: boolean, hasNewer: boolean, olderCursor: string | null, newerCursor: string | null }>}
 */
export async function getMessages(db, conversationId, { limit = 100, before, after } = {}) {
	const bounded = Math.max(1, Math.min(limit, 500));
	const cursorId = before ?? after;
	/** @type {{ created_at: string, rid: number } | null} */
	let cursor = null;
	if (cursorId) {
		cursor = await db
			.prepare('SELECT created_at, rowid AS rid FROM messages WHERE id = ? AND conversation_id = ?')
			.bind(cursorId, conversationId)
			.first();
	}

	// An unknown cursor falls back to the latest page. The extra row is on
	// the far side of the requested page, which is always displayed oldest first.
	const forward = Boolean(cursor && after && !before);
	const direction = forward ? 'ASC' : 'DESC';
	const compare = forward ? '>' : '<';
	const boundary = cursor ? `AND (created_at ${compare} ? OR (created_at = ? AND rowid ${compare} ?))` : '';
	const params = cursor ? [cursor.created_at, cursor.created_at, cursor.rid] : [];
	const { results } = await db
		.prepare(
			`SELECT ${MESSAGE_SELECT}
			 FROM (
			   SELECT *, rowid AS rid FROM messages
			   WHERE conversation_id = ? ${boundary}
			   ORDER BY created_at ${direction}, rowid ${direction}
			   LIMIT ?
			 ) m
			 JOIN users u ON u.id = m.sender_user_id
			 ORDER BY m.created_at ASC, m.rid ASC`,
		)
		.bind(conversationId, ...params, bounded + 1)
		.all();
	const hasExtra = results.length > bounded;
	const hasOlder = forward || hasExtra;
	const hasNewer = forward ? hasExtra : Boolean(cursor);
	const pageRows = forward ? results.slice(0, bounded) : results.slice(-bounded);
	const items = await hydrateMessages(db, /** @type {BaseMessageRow[]} */ (pageRows));
	return {
		items,
		hasOlder,
		hasNewer,
		olderCursor: hasOlder && items.length ? items[0].id : null,
		newerCursor: hasNewer && items.length ? items[items.length - 1].id : null,
	};
}

/**
 * Fetch chronological public posts (newest first) for the microblog feed and RSS.
 * @param {D1Database} db
 * @param {number} [limit]
 * @param {string | null} [viewerUserId]
 * @param {{ topLevelOnly?: boolean }} [options]
 * @returns {Promise<HydratedMessage[]>}
 */
export async function getPublicPosts(db, limit = 50, viewerUserId = null, { topLevelOnly = false } = {}) {
	const topLevelClause = topLevelOnly ? ' AND m.reply_to_message_id IS NULL' : '';
	const { results } = await db
		.prepare(
			`SELECT ${MESSAGE_SELECT}
			 FROM messages m
			 JOIN users u ON u.id = m.sender_user_id
			 WHERE m.is_public = 1${topLevelClause}
			 ORDER BY m.published_at DESC, m.created_at DESC, m.rowid DESC
			 LIMIT ?`,
		)
		.bind(limit)
		.all();
	return hydrateMessages(db, /** @type {BaseMessageRow[]} */ (results), viewerUserId);
}

/**
 * Fetch every message (public and private) newest first. Owner-only: callers must authorize first.
 * @param {D1Database} db
 * @param {number} [limit]
 * @param {string | null} [viewerUserId]
 * @param {{ topLevelOnly?: boolean }} [options]
 * @returns {Promise<HydratedMessage[]>}
 */
export async function getAllMessagesFeed(db, limit = 50, viewerUserId = null, { topLevelOnly = false } = {}) {
	const topLevelClause = topLevelOnly ? ' WHERE m.reply_to_message_id IS NULL' : '';
	const { results } = await db
		.prepare(
			`SELECT ${MESSAGE_SELECT}
			 FROM messages m
			 JOIN users u ON u.id = m.sender_user_id${topLevelClause}
			 ORDER BY COALESCE(m.published_at, m.created_at) DESC, m.rowid DESC
			 LIMIT ?`,
		)
		.bind(limit)
		.all();
	return hydrateMessages(db, /** @type {BaseMessageRow[]} */ (results), viewerUserId);
}

/**
 * Fetch a single public post by ID regardless of viewer.
 * @param {D1Database} db
 * @param {string} postId
 * @param {string | null} [viewerUserId]
 * @returns {Promise<HydratedMessage | null>}
 */
export async function getPublicPostById(db, postId, viewerUserId = null) {
	const row = await db
		.prepare(
			`SELECT ${MESSAGE_SELECT}
			 FROM messages m
			 JOIN users u ON u.id = m.sender_user_id
			 WHERE m.id = ?
			   AND m.is_public = 1`,
		)
		.bind(postId)
		.first();
	if (!row) { return null; }
	const [hydrated] = await hydrateMessages(db, [/** @type {BaseMessageRow} */ (row)], viewerUserId);
	return hydrated ?? null;
}

/**
 * Fetch a single post by ID if it is public or visible to the requesting user.
 * @param {D1Database} db
 * @param {string} postId
 * @param {{ id: string, is_owner: number } | null} viewer
 * @returns {Promise<HydratedMessage | null>}
 */
export async function getPostById(db, postId, viewer) {
	const row = await db
		.prepare(
			`SELECT ${MESSAGE_SELECT}
			 FROM messages m
			 JOIN users u ON u.id = m.sender_user_id
			 JOIN conversations c ON c.id = m.conversation_id
			 WHERE m.id = ?
			   AND (m.is_public = 1 OR ? = 1 OR c.visitor_user_id = ?)`,
		)
		.bind(postId, viewer?.is_owner ? 1 : 0, viewer?.id ?? '')
		.first();
	if (!row) { return null; }
	const [hydrated] = await hydrateMessages(db, [/** @type {BaseMessageRow} */ (row)], viewer?.id ?? null);
	return hydrated ?? null;
}

/**
 * Fetch a single post by slug if it is public or visible to the requesting user.
 * Backfills legacy NULL slugs once on a miss so older posts resolve at their pretty URLs.
 * @param {D1Database} db
 * @param {string} slug
 * @param {{ id: string, is_owner: number } | null} viewer
 * @returns {Promise<HydratedMessage | null>}
 */
export async function getPostBySlug(db, slug, viewer) {
	const find = () => {
		return db
			.prepare(
				`SELECT ${MESSAGE_SELECT}
				 FROM messages m
				 JOIN users u ON u.id = m.sender_user_id
				 JOIN conversations c ON c.id = m.conversation_id
				 WHERE m.slug = ?
				   AND (m.is_public = 1 OR ? = 1 OR c.visitor_user_id = ?)`,
			)
			.bind(slug, viewer?.is_owner ? 1 : 0, viewer?.id ?? '')
			.first();
	};
	let row = await find();
	if (!row && await backfillLegacySlugs(db) > 0) {
		row = await find();
	}
	if (!row) { return null; }
	const [hydrated] = await hydrateMessages(db, [/** @type {BaseMessageRow} */ (row)], viewer?.id ?? null);
	return hydrated ?? null;
}

/**
 * Return the subset of parent message IDs that have at least one reply visible to `viewer`.
 * @param {D1Database} db
 * @param {string[]} parentIds
 * @param {{ id: string, is_owner: number } | null} viewer
 * @param {{ includePrivate?: boolean }} [options]
 * @returns {Promise<Set<string>>}
 */
async function findParentsWithVisibleReplies(db, parentIds, viewer, { includePrivate = true } = {}) {
	if (parentIds.length === 0) { return new Set(); }
	const showAll = Boolean(includePrivate && viewer?.is_owner);
	const showOwnPrivate = Boolean(includePrivate && viewer && !viewer.is_owner);
	/** @type {Array<ReturnType<D1Database['prepare']>>} */
	const statements = [];
	for (const chunk of chunkIds(parentIds)) {
		const placeholders = chunk.map(() => { return '?'; }).join(', ');
		if (showAll) {
			statements.push(
				db.prepare(
					`SELECT DISTINCT m.reply_to_message_id AS messageId
					 FROM messages m
					 WHERE m.reply_to_message_id IN (${placeholders})`,
				).bind(...chunk),
			);
		} else if (showOwnPrivate && viewer) {
			statements.push(
				db.prepare(
					`SELECT DISTINCT m.reply_to_message_id AS messageId
					 FROM messages m
					 WHERE m.reply_to_message_id IN (${placeholders})
					   AND (m.is_public = 1 OR m.sender_user_id = ?)`,
				).bind(...chunk, viewer.id),
			);
		} else {
			statements.push(
				db.prepare(
					`SELECT DISTINCT m.reply_to_message_id AS messageId
					 FROM messages m
					 WHERE m.reply_to_message_id IN (${placeholders})
					   AND m.is_public = 1`,
				).bind(...chunk),
			);
		}
	}
	const results = await db.batch(statements);
	/** @type {Set<string>} */
	const withReplies = new Set();
	for (const result of results) {
		for (const row of /** @type {Array<{ messageId: string }>} */ (result.results)) {
			withReplies.add(row.messageId);
		}
	}
	return withReplies;
}

/**
 * Attach visible replies to a list of posts recursively up to `maxDepth` levels.
 * Private replies are visible only to their author and the owner when `includePrivate` is true.
 * Leaf replies at the depth cutoff receive `hasMoreReplies: true` when deeper visible replies exist.
 * @param {D1Database} db
 * @param {HydratedMessage[]} posts
 * @param {{ id: string, is_owner: number } | null} viewer
 * @param {{ includePrivate?: boolean, maxDepth?: number }} [options]
 * @returns {Promise<HydratedMessage[]>}
 */
export async function hydrateRepliesForPosts(db, posts, viewer, { includePrivate = true, maxDepth = MAX_REPLY_DEPTH } = {}) {
	if (posts.length === 0 || maxDepth <= 0) { return posts; }
	const parentIds = posts.map((post) => { return post.id; });
	const showAll = Boolean(includePrivate && viewer?.is_owner);
	const showOwnPrivate = Boolean(includePrivate && viewer && !viewer.is_owner);
	/** @type {Array<ReturnType<D1Database['prepare']>>} */
	const statements = [];
	for (const chunk of chunkIds(parentIds)) {
		const placeholders = chunk.map(() => { return '?'; }).join(', ');
		if (showAll) {
			statements.push(
				db.prepare(
					`SELECT ${MESSAGE_SELECT}
					 FROM messages m
					 JOIN users u ON u.id = m.sender_user_id
					 WHERE m.reply_to_message_id IN (${placeholders})
					 ORDER BY m.created_at ASC, m.rowid ASC`,
				).bind(...chunk),
			);
		} else if (showOwnPrivate && viewer) {
			statements.push(
				db.prepare(
					`SELECT ${MESSAGE_SELECT}
					 FROM messages m
					 JOIN users u ON u.id = m.sender_user_id
					 WHERE m.reply_to_message_id IN (${placeholders})
					   AND (m.is_public = 1 OR m.sender_user_id = ?)
					 ORDER BY m.created_at ASC, m.rowid ASC`,
				).bind(...chunk, viewer.id),
			);
		} else {
			statements.push(
				db.prepare(
					`SELECT ${MESSAGE_SELECT}
					 FROM messages m
					 JOIN users u ON u.id = m.sender_user_id
					 WHERE m.reply_to_message_id IN (${placeholders})
					   AND m.is_public = 1
					 ORDER BY m.created_at ASC, m.rowid ASC`,
				).bind(...chunk),
			);
		}
	}
	const results = await db.batch(statements);
	/** @type {BaseMessageRow[]} */
	const replyRows = [];
	for (const result of results) {
		replyRows.push(.../** @type {BaseMessageRow[]} */ (result.results));
	}
	if (replyRows.length === 0) {
		return posts.map((post) => { return { ...post, replies: [] }; });
	}
	let hydratedReplies = await hydrateMessages(db, replyRows, viewer?.id ?? null);
	if (maxDepth > 1) {
		hydratedReplies = await hydrateRepliesForPosts(db, hydratedReplies, viewer, { includePrivate, maxDepth: maxDepth - 1 });
	} else {
		const moreParents = await findParentsWithVisibleReplies(
			db,
			hydratedReplies.map((reply) => { return reply.id; }),
			viewer,
			{ includePrivate },
		);
		hydratedReplies = hydratedReplies.map((reply) => {
			return {
				...reply,
				replies: [],
				hasMoreReplies: moreParents.has(reply.id),
			};
		});
	}
	return attachRepliesByParent(posts, hydratedReplies, (reply) => { return reply.replyToMessageId; });
}

/**
 * Fetch visible replies (with nested replies) for a single post.
 * @param {D1Database} db
 * @param {string} postId
 * @param {{ id: string, is_owner: number } | null} viewer
 * @param {{ includePrivate?: boolean }} [options]
 * @returns {Promise<HydratedMessage[]>}
 */
export async function getRepliesForPost(db, postId, viewer, { includePrivate = true } = {}) {
	const [withReplies] = await hydrateRepliesForPosts(
		db,
		[/** @type {HydratedMessage} */ ({ id: postId })],
		viewer,
		{ includePrivate, maxDepth: MAX_REPLY_DEPTH },
	);
	return withReplies?.replies ?? [];
}

/**
 * Determine how many reply hops `messageId` sits below `rootId` (or below a visible top-level
 * feed post when `rootId` is null). Returns `null` if the ancestor chain is hidden, broken, or
 * exceeds `maxDepth` hops.
 * @param {D1Database} db
 * @param {string} messageId
 * @param {string | null} rootId
 * @param {{ id: string, is_owner: number } | null} viewer
 * @param {{ includePrivate?: boolean, maxDepth?: number, depth?: number, visited?: Set<string> }} [options]
 * @returns {Promise<number | null>}
 */
export async function getReplyDepthFromRoot(db, messageId, rootId, viewer, { includePrivate = true, maxDepth = MAX_REPLY_DEPTH, depth = 0, visited = new Set() } = {}) {
	if (!messageId || visited.has(messageId)) { return null; }
	if (rootId !== null && messageId === rootId) { return depth; }
	visited.add(messageId);
	const row = /** @type {{ id: string, replyToMessageId: string | null, isPublic: number, senderUserId: string } | null} */ (
		await db
			.prepare(
				`SELECT id, reply_to_message_id AS replyToMessageId, is_public AS isPublic, sender_user_id AS senderUserId
				 FROM messages
				 WHERE id = ?`,
			)
			.bind(messageId)
			.first()
	);
	if (!row) { return null; }
	const isOwner = Boolean(viewer?.is_owner);
	const isAuthor = Boolean(viewer && row.senderUserId === viewer.id);
	if (rootId === null) {
		if (!row.replyToMessageId) {
			const rootVisible = row.isPublic === 1 || (includePrivate && isOwner);
			return rootVisible ? depth : null;
		}
		const replyVisible = row.isPublic === 1 || (includePrivate && (isOwner || isAuthor));
		if (!replyVisible) { return null; }
	} else {
		const replyVisible = row.isPublic === 1 || (includePrivate && (isOwner || isAuthor));
		if (!replyVisible || !row.replyToMessageId) { return null; }
	}
	if (depth >= maxDepth) { return null; }
	return getReplyDepthFromRoot(db, row.replyToMessageId, rootId, viewer, {
		includePrivate,
		maxDepth,
		depth: depth + 1,
		visited,
	});
}

/**
 * Walk accessible ancestor posts in chronological order (`[root, ..., parent]`) for a reply permalink.
 * Uses recursion to avoid awaiting inside a loop and tracks visited IDs to prevent cycles.
 * @param {D1Database} db
 * @param {HydratedMessage} post
 * @param {{ id: string, is_owner: number } | null} viewer
 * @param {number} [maxDepth]
 * @param {Set<string>} [visited]
 * @returns {Promise<HydratedMessage[]>}
 */
export function getPostAncestors(db, post, viewer, maxDepth = 10, visited = new Set([post.id])) {
	return walkAncestors(
		post.replyToMessageId,
		(id) => { return getPostById(db, id, viewer); },
		(item) => { return item.replyToMessageId; },
		maxDepth,
		visited,
	);
}

/**
 * Attach accessible parent post summaries (`replyTo`) to conversation messages that reply to a post.
 * @param {D1Database} db
 * @param {HydratedMessage[]} messages
 * @param {{ id: string, is_owner: number } | null} viewer
 * @returns {Promise<HydratedMessage[]>}
 */
export async function hydrateReplyTargets(db, messages, viewer) {
	const targetIds = [...new Set(
		messages
			.map((message) => { return message.replyToMessageId; })
			.filter(/** @returns {id is string} */ (id) => { return Boolean(id); }),
	)];
	if (targetIds.length === 0) { return messages; }
	const isOwner = viewer?.is_owner ? 1 : 0;
	const viewerId = viewer?.id ?? '';
	/** @type {Array<ReturnType<D1Database['prepare']>>} */
	const statements = [];
	for (const chunk of chunkIds(targetIds)) {
		const placeholders = chunk.map(() => { return '?'; }).join(', ');
		statements.push(
			db.prepare(
				`SELECT m.id, m.slug, u.display_name AS senderName, m.content, m.is_public AS isPublic,
				        COALESCE((SELECT mm.alt FROM message_media mm WHERE mm.message_id = m.id ORDER BY mm.created_at ASC, mm.rowid ASC LIMIT 1), '') AS alt,
				        (SELECT mm.kind FROM message_media mm WHERE mm.message_id = m.id ORDER BY mm.created_at ASC, mm.rowid ASC LIMIT 1) AS mediaKind
				 FROM messages m
				 JOIN users u ON u.id = m.sender_user_id
				 JOIN conversations c ON c.id = m.conversation_id
				 WHERE m.id IN (${placeholders})
				   AND (m.is_public = 1 OR ? = 1 OR c.visitor_user_id = ?)`,
			).bind(...chunk, isOwner, viewerId),
		);
	}
	const results = await db.batch(statements);
	/** @type {Array<{ id: string, slug: string | null, senderName: string, content: string, isPublic: number, alt: string, mediaKind: 'image' | 'video' | null }>} */
	const targetRows = [];
	for (const result of results) {
		targetRows.push(.../** @type {typeof targetRows} */ (result.results));
	}
	const missingSlugs = targetRows.filter((raw) => { return !raw.slug; });
	const assignedSlugs = missingSlugs.length
		? await assignSlugsSequentially(db, missingSlugs)
		: new Map();
	/** @type {Map<string, { id: string, slug: string, senderName: string, content: string, isPublic: number }>} */
	const targetsById = new Map();
	for (const raw of targetRows) {
		targetsById.set(raw.id, {
			id: raw.id,
			slug: raw.slug || assignedSlugs.get(raw.id) || '',
			senderName: raw.senderName,
			content: raw.content,
			isPublic: raw.isPublic,
		});
	}
	return messages.map((message) => {
		if (!message.replyToMessageId) { return message; }
		return {
			...message,
			replyTo: targetsById.get(message.replyToMessageId) ?? null,
		};
	});
}

/**
 * Toggle a user's like on a message if the user is authorized to view it.
 * @param {D1Database} db
 * @param {string} messageId
 * @param {string} userId
 * @param {boolean} viewerIsOwner
 * @param {boolean} liked
 * @returns {Promise<{ id: string, slug: string, likeCount: number, liked: boolean } | null>}
 */
export async function setMessageLike(db, messageId, userId, viewerIsOwner, liked) {
	const accessible = /** @type {{ id: string, slug: string | null, content: string } | null} */ (
		await db
			.prepare(
				`SELECT m.id, m.slug, m.content
				 FROM messages m
				 JOIN conversations c ON c.id = m.conversation_id
				 WHERE m.id = ?
				   AND (m.is_public = 1 OR ? = 1 OR c.visitor_user_id = ?)`,
			)
			.bind(messageId, viewerIsOwner ? 1 : 0, userId)
			.first()
	);
	if (!accessible) { return null; }

	let slug = accessible.slug ?? '';
	if (!slug) {
		const firstMedia = /** @type {{ alt: string, kind: 'image' | 'video' } | null} */ (
			await db
				.prepare('SELECT alt, kind FROM message_media WHERE message_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 1')
				.bind(messageId)
				.first()
		);
		slug = await assignMissingSlug(db, {
			id: messageId,
			content: accessible.content,
			alt: firstMedia?.alt ?? '',
			mediaKind: firstMedia?.kind ?? null,
		});
	}

	const writeStmt = liked
		? db.prepare('INSERT OR IGNORE INTO message_likes (message_id, user_id) VALUES (?, ?)').bind(messageId, userId)
		: db.prepare('DELETE FROM message_likes WHERE message_id = ? AND user_id = ?').bind(messageId, userId);
	const countStmt = db.prepare(
		`SELECT COUNT(*) AS likeCount,
		        MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS likedByViewer
		 FROM message_likes
		 WHERE message_id = ?`,
	).bind(userId, messageId);
	const [, countRes] = await db.batch([writeStmt, countStmt]);
	const [countRow] = /** @type {Array<{ likeCount: number, likedByViewer: number }>} */ (countRes.results);
	return {
		id: messageId,
		slug,
		likeCount: Number(countRow?.likeCount ?? 0),
		liked: Boolean(countRow?.likedByViewer),
	};
}

/**
 * Flag a message public or private (owner moderation action).
 * @param {D1Database} db
 * @param {string} messageId
 * @param {boolean} isPublic
 * @returns {Promise<{ id: string, slug: string | null, conversationId: string } | null>}
 */
export async function setMessageVisibility(db, messageId, isPublic) {
	const row = await db
		.prepare(
			`UPDATE messages
			 SET is_public = ?,
			     published_at = CASE WHEN ? = 1 THEN COALESCE(published_at, datetime('now')) ELSE NULL END
			 WHERE id = ?
			 RETURNING id, slug, conversation_id AS conversationId`,
		)
		.bind(isPublic ? 1 : 0, isPublic ? 1 : 0, messageId)
		.first();
	return /** @type {{ id: string, slug: string | null, conversationId: string } | null} */ (row ?? null);
}

/** @param {D1Database} db @param {string} id @returns {Promise<{ id: string, visitor_user_id: string } | null>} */
export function getConversation(db, id) {
	return db.prepare('SELECT id, visitor_user_id FROM conversations WHERE id = ?').bind(id)
		.first();
}

/**
 * Look up a non-owner conversation by ID independently of the paginated inbox list.
 * @param {D1Database} db
 * @param {string} id
 * @returns {Promise<{ id: string, visitor_user_id: string, display_name: string } | null>}
 */
export function getVisitorConversation(db, id) {
	return db
		.prepare(
			`SELECT c.id, c.visitor_user_id, u.display_name
			 FROM conversations c
			 JOIN users u ON c.visitor_user_id = u.id
			 WHERE c.id = ? AND u.is_owner = 0`,
		)
		.bind(id)
		.first();
}

/** @param {D1Database} db @param {string} userId @returns {Promise<{ id: string, visitor_user_id: string } | null>} */
export function getUserConversation(db, userId) {
	return db.prepare('SELECT id, visitor_user_id FROM conversations WHERE visitor_user_id = ?').bind(userId).first();
}

/**
 * Persist a message along with its optional media attachment and OpenGraph link previews atomically.
 * @param {D1Database} db
 * @param {{
 *   id: string,
 *   conversationId: string,
 *   senderUserId: string,
 *   content: string,
 *   verified?: boolean,
 *   verificationId?: string | null,
 *   isPublic?: boolean,
 *   replyToMessageId?: string | null,
 *   media?: { id: string, kind: 'image' | 'video', mime: string, byteSize: number, alt: string, width?: number | null, height?: number | null, r2Key?: string | null, exifJson?: string | null, chunks?: Uint8Array[] } | null,
 *   previews?: Array<{ id?: string, url: string, title: string, description: string, siteName: string, imageMime: string | null, imageBlob: Uint8Array | null, imageR2Key?: string | null, imageWidth?: number | null, imageHeight?: number | null }>,
 * }} opts
 */
export async function createMessage(db, { id, conversationId, senderUserId, content, verified = true, verificationId = null, isPublic = false, replyToMessageId = null, media = null, previews = [] }) {
	const baseSlug = baseSlugForPost({ content, alt: media?.alt ?? '', mediaKind: media?.kind ?? null });
	/** @type {Array<ReturnType<D1Database['prepare']>>} */
	const childStatements = [];
	if (media) {
		childStatements.push(
			db.prepare(
				'INSERT INTO message_media (id, message_id, kind, mime, byte_size, alt, width, height, r2_key, exif_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
			).bind(media.id, id, media.kind, media.mime, media.byteSize, media.alt, media.width ?? null, media.height ?? null, media.r2Key ?? null, media.exifJson ?? null),
		);
		if (!media.r2Key && media.chunks?.length) {
			childStatements.push(
				...media.chunks.map((chunk, index) => {
					return db.prepare(
						'INSERT INTO message_media_chunks (media_id, chunk_index, data) VALUES (?, ?, ?)',
					).bind(media.id, index, chunk);
				}),
			);
		}
	}
	for (const preview of previews) {
		childStatements.push(
			db.prepare(
				`INSERT INTO message_link_previews (id, message_id, url, title, description, site_name, image_mime, image_blob, image_r2_key, image_width, image_height)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			).bind(
				preview.id ?? crypto.randomUUID(),
				id,
				preview.url,
				preview.title,
				preview.description,
				preview.siteName,
				preview.imageMime,
				preview.imageR2Key ? null : preview.imageBlob,
				preview.imageR2Key ?? null,
				preview.imageWidth ?? null,
				preview.imageHeight ?? null,
			),
		);
	}

	/** @param {number} [attempt] @returns {Promise<{ slug: string }>} */
	const attemptInsert = async (attempt = 0) => {
		const slug = await allocateSlug(db, baseSlug, attempt >= 4);
		const insertMessage = db.prepare(
			`INSERT INTO messages (id, slug, conversation_id, sender_user_id, content, verified_at, verification_id, is_public, published_at, reply_to_message_id)
			 VALUES (?, ?, ?, ?, ?, CASE WHEN ? THEN datetime('now') ELSE NULL END, ?, ?, CASE WHEN ? THEN datetime('now') ELSE NULL END, ?)`,
		).bind(id, slug, conversationId, senderUserId, content, verified ? 1 : 0, verificationId, isPublic ? 1 : 0, isPublic ? 1 : 0, replyToMessageId);
		try {
			if (childStatements.length === 0) {
				await insertMessage.run();
			} else {
				await db.batch([insertMessage, ...childStatements]);
			}
			return { slug };
		} catch (error) {
			if (!isSlugConflictError(error) || attempt >= 5) {
				throw error;
			}
			return attemptInsert(attempt + 1);
		}
	};

	return attemptInsert();
}

/**
 * Look up media metadata if the viewer is authorized to access its parent message.
 * @param {D1Database} db
 * @param {string} mediaId
 * @param {string | null} viewerUserId
 * @param {boolean} viewerIsOwner
 * @returns {Promise<{ id: string, kind: string, mime: string, byteSize: number, r2Key: string | null, isPublic: number } | null>}
 */
export async function getMediaMetadata(db, mediaId, viewerUserId, viewerIsOwner) {
	const row = await db
		.prepare(
			`SELECT mm.id, mm.kind, mm.mime, mm.byte_size AS byteSize, mm.r2_key AS r2Key, m.is_public AS isPublic
			 FROM message_media mm
			 JOIN messages m ON m.id = mm.message_id
			 JOIN conversations c ON c.id = m.conversation_id
			 WHERE mm.id = ?
			   AND (m.is_public = 1 OR ? = 1 OR c.visitor_user_id = ?)`,
		)
		.bind(mediaId, viewerIsOwner ? 1 : 0, viewerUserId ?? '')
		.first();
	return /** @type {{ id: string, kind: string, mime: string, byteSize: number, r2Key: string | null, isPublic: number } | null} */ (row ?? null);
}

/**
 * Fetch a range of chunks for a media item.
 * @param {D1Database} db
 * @param {string} mediaId
 * @param {number} startChunk
 * @param {number} endChunk
 * @returns {Promise<Array<{ chunkIndex: number, data: ArrayBuffer | number[] }>>}
 */
export async function getMediaChunks(db, mediaId, startChunk, endChunk) {
	const { results } = await db
		.prepare(
			`SELECT chunk_index AS chunkIndex, data
			 FROM message_media_chunks
			 WHERE media_id = ? AND chunk_index BETWEEN ? AND ?
			 ORDER BY chunk_index ASC`,
		)
		.bind(mediaId, startChunk, endChunk)
		.all();
	return /** @type {Array<{ chunkIndex: number, data: ArrayBuffer | number[] }>} */ (results);
}

/**
 * Look up OpenGraph preview metadata (without its blob) if the viewer can access its parent message.
 * @param {D1Database} db
 * @param {string} previewId
 * @param {string | null} viewerUserId
 * @param {boolean} viewerIsOwner
 * @returns {Promise<{ mime: string, imageR2Key: string | null, isPublic: number } | null>}
 */
export async function getPreviewMetadata(db, previewId, viewerUserId, viewerIsOwner) {
	const row = await db
		.prepare(
			`SELECT lp.image_mime AS mime, lp.image_r2_key AS imageR2Key, m.is_public AS isPublic
			 FROM message_link_previews lp
			 JOIN messages m ON m.id = lp.message_id
			 JOIN conversations c ON c.id = m.conversation_id
			 WHERE lp.id = ? AND (lp.image_blob IS NOT NULL OR lp.image_r2_key IS NOT NULL) AND lp.image_mime IS NOT NULL
			   AND (m.is_public = 1 OR ? = 1 OR c.visitor_user_id = ?)`,
		)
		.bind(previewId, viewerIsOwner ? 1 : 0, viewerUserId ?? '')
		.first();
	return /** @type {{ mime: string, imageR2Key: string | null, isPublic: number } | null} */ (row ?? null);
}

/**
 * Look up a cached OpenGraph preview image if the viewer can access its parent message.
 * @param {D1Database} db
 * @param {string} previewId
 * @param {string | null} viewerUserId
 * @param {boolean} viewerIsOwner
 * @returns {Promise<{ mime: string, image: ArrayBuffer | number[] | null, imageR2Key: string | null, isPublic: number } | null>}
 */
export async function getPreviewImage(db, previewId, viewerUserId, viewerIsOwner) {
	const row = await db
		.prepare(
			`SELECT lp.image_mime AS mime, lp.image_blob AS image, lp.image_r2_key AS imageR2Key, m.is_public AS isPublic
			 FROM message_link_previews lp
			 JOIN messages m ON m.id = lp.message_id
			 JOIN conversations c ON c.id = m.conversation_id
			 WHERE lp.id = ? AND (lp.image_blob IS NOT NULL OR lp.image_r2_key IS NOT NULL) AND lp.image_mime IS NOT NULL
			   AND (m.is_public = 1 OR ? = 1 OR c.visitor_user_id = ?)`,
		)
		.bind(previewId, viewerIsOwner ? 1 : 0, viewerUserId ?? '')
		.first();
	return /** @type {{ mime: string, image: ArrayBuffer | number[] | null, imageR2Key: string | null, isPublic: number } | null} */ (row ?? null);
}

/**
 * Return media and preview asset IDs attached to a message so visibility changes can purge edge cache.
 * @param {D1Database} db
 * @param {string} messageId
 * @returns {Promise<{ mediaIds: string[], previewIds: string[] }>}
 */
export async function getMessageAssetIds(db, messageId) {
	const [mediaRes, previewRes] = await db.batch([
		db.prepare('SELECT id FROM message_media WHERE message_id = ?').bind(messageId),
		db.prepare('SELECT id FROM message_link_previews WHERE message_id = ? AND (image_blob IS NOT NULL OR image_r2_key IS NOT NULL)').bind(messageId),
	]);
	return {
		mediaIds: /** @type {Array<{ id: string }>} */ (mediaRes.results).map((row) => { return row.id; }),
		previewIds: /** @type {Array<{ id: string }>} */ (previewRes.results).map((row) => { return row.id; }),
	};
}

/** @param {D1Database} db @param {string} endpoint @param {string} userId */
export function deleteUserPushSubscription(db, endpoint, userId) {
	return db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(endpoint, userId).run();
}

/** @param {D1Database} db @param {string} endpoint @param {string} userId */
export async function hasUserPushSubscription(db, endpoint, userId) {
	return !!(await db.prepare('SELECT 1 FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').bind(endpoint, userId).first());
}

/**
 * @param {D1Database} db
 * @param {{ id: string, userId: string, endpoint: string, p256dh: string, auth: string }} opts
 */
export async function savePushSubscription(db, { id, userId, endpoint, p256dh, auth }) {
	await db
		.prepare(
			`INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         user_id = excluded.user_id,
         p256dh  = excluded.p256dh,
         auth    = excluded.auth`,
		)
		.bind(id, userId, endpoint, p256dh, auth)
		.run();
}

/**
 * @param {D1Database} db
 * @param {{ id: string, endpoint: string, p256dh: string, auth: string }} opts
 */
export async function saveFeedPushSubscription(db, { id, endpoint, p256dh, auth }) {
	await db
		.prepare(
			`INSERT INTO jessages_feed_subscriptions (id, endpoint, p256dh, auth)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         p256dh = excluded.p256dh,
         auth   = excluded.auth`,
		)
		.bind(id, endpoint, p256dh, auth)
		.run();
}

/** @param {D1Database} db @param {string} endpoint */
export function deleteFeedPushSubscription(db, endpoint) {
	return db.prepare('DELETE FROM jessages_feed_subscriptions WHERE endpoint = ?').bind(endpoint).run();
}

/** @param {D1Database} db @param {string} endpoint */
export async function hasFeedPushSubscription(db, endpoint) {
	return !!(await db.prepare('SELECT 1 FROM jessages_feed_subscriptions WHERE endpoint = ?').bind(endpoint).first());
}

/**
 * @param {D1Database} db
 * @param {string} userId
 * @returns {Promise<Array<{ id: string, endpoint: string, p256dh: string, auth: string }>>}
 */
export async function getPushSubscriptionsByUser(db, userId) {
	const { results } = await db
		.prepare('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?')
		.bind(userId)
		.all();
	return /** @type {Array<{ id: string, endpoint: string, p256dh: string, auth: string }>} */ (
		results
	);
}

/**
 * @param {D1Database} db
 * @returns {Promise<Array<{ id: string, endpoint: string, p256dh: string, auth: string }>>}
 */
export async function getOwnerPushSubscriptions(db) {
	const { results } = await db
		.prepare(
			`SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
       FROM push_subscriptions ps
       JOIN users u ON ps.user_id = u.id
       WHERE u.is_owner = 1`,
		)
		.all();
	return /** @type {Array<{ id: string, endpoint: string, p256dh: string, auth: string }>} */ (
		results
	);
}

/**
 * Fetch all devices subscribed to Jessages (authenticated non-owner users plus
 * anonymous feed subscribers), deduplicated by endpoint.
 * @param {D1Database} db
 * @returns {Promise<Array<{ endpoint: string, p256dh: string, auth: string }>>}
 */
export async function getAllFeedPushSubscriptions(db) {
	const [userSubs, anonSubs] = await db.batch([
		db.prepare(
			`SELECT ps.endpoint, ps.p256dh, ps.auth
			 FROM push_subscriptions ps
			 JOIN users u ON ps.user_id = u.id
			 WHERE u.is_owner = 0`,
		),
		db.prepare('SELECT endpoint, p256dh, auth FROM jessages_feed_subscriptions'),
	]);
	/** @type {Map<string, { endpoint: string, p256dh: string, auth: string }>} */
	const byEndpoint = new Map();
	for (const sub of /** @type {Array<{ endpoint: string, p256dh: string, auth: string }>} */ ([...userSubs.results, ...anonSubs.results])) {
		byEndpoint.set(sub.endpoint, sub);
	}
	return [...byEndpoint.values()];
}

/**
 * @param {D1Database} db
 * @param {string} endpoint
 */
export async function deletePushSubscription(db, endpoint) {
	await db.batch([
		db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint),
		db.prepare('DELETE FROM jessages_feed_subscriptions WHERE endpoint = ?').bind(endpoint),
	]);
}
