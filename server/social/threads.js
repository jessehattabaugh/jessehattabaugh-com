/** Shared reply-thread hydration, chunking, ancestor traversal, and redirect helpers. */

export const MAX_REPLY_DEPTH = 2;
export const HYDRATE_CHUNK_SIZE = 90;

/**
 * Split IDs into bounded chunks so IN (...) queries stay under Cloudflare D1's 100-parameter limit.
 * @param {string[]} ids
 * @param {number} [size]
 * @returns {string[][]}
 */
export function chunkIds(ids, size = HYDRATE_CHUNK_SIZE) {
	/** @type {string[][]} */
	const chunks = [];
	for (let i = 0; i < ids.length; i += size) {
		chunks.push(ids.slice(i, i + size));
	}
	return chunks;
}

/**
 * Attach a flat list of hydrated replies onto their parent records.
 * @template {{ id: string, replies?: T[] }} T
 * @param {T[]} parents
 * @param {T[]} replies
 * @param {(item: T) => string | null | undefined} parentIdOf
 * @returns {T[]}
 */
export function attachRepliesByParent(parents, replies, parentIdOf) {
	/** @type {Map<string, T[]>} */
	const byParent = new Map();
	for (const reply of replies) {
		const parentId = parentIdOf(reply);
		if (!parentId) { continue; }
		const list = byParent.get(parentId) ?? [];
		list.push(reply);
		byParent.set(parentId, list);
	}
	return parents.map((parent) => {
		return {
			...parent,
			replies: byParent.get(parent.id) ?? [],
		};
	});
}

/**
 * Walk accessible ancestor posts in chronological order (`[root, ..., parent]`).
 * Uses recursion to avoid awaiting inside a loop and tracks visited IDs to prevent cycles.
 * @template {{ id: string }} T
 * @param {string | null | undefined} startParentId
 * @param {(id: string) => Promise<T | null>} fetchById
 * @param {(item: T) => string | null | undefined} parentIdOf
 * @param {number} [maxDepth]
 * @param {Set<string>} [visited]
 * @returns {Promise<T[]>}
 */
export async function walkAncestors(startParentId, fetchById, parentIdOf, maxDepth = 10, visited = new Set()) {
	if (!startParentId || maxDepth <= 0 || visited.has(startParentId)) {
		return [];
	}
	const parent = await fetchById(startParentId);
	if (!parent || visited.has(parent.id)) {
		return [];
	}
	visited.add(parent.id);
	const earlier = await walkAncestors(parentIdOf(parent), fetchById, parentIdOf, maxDepth - 1, visited);
	return [...earlier, parent];
}

/**
 * Compute the canonical redirect destination after posting a reply.
 * Redirects to the immediate parent's permalink once depth hits `maxDepth`.
 * @param {{
 *   basePath: string,
 *   parentId: string,
 *   replyId: string,
 *   parentDepth: number | null,
 *   returnTo?: string,
 *   returnPostId?: string,
 *   postPath?: (postId: string) => string,
 *   extraParams?: Record<string, string | undefined>,
 *   maxDepth?: number,
 * }} options
 * @returns {string}
 */
export function resolveReplyRedirectPath({
	basePath,
	parentId,
	replyId,
	parentDepth,
	returnTo,
	returnPostId = '',
	postPath,
	extraParams = {},
	maxDepth = MAX_REPLY_DEPTH,
}) {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(extraParams)) {
		if (value !== undefined && value !== '') { params.set(key, value); }
	}
	let pathname = basePath;
	if (parentDepth === null || parentDepth >= maxDepth) {
		if (postPath) { pathname = postPath(parentId); }
		else { params.set('post', parentId); }
	} else if (returnTo === 'post' && returnPostId) {
		if (postPath) { pathname = postPath(returnPostId); }
		else { params.set('post', returnPostId); }
	} else if (returnTo === 'public') {
		params.set('view', 'public');
	}
	params.set('replied', '1');
	return `${pathname}?${params}#post-${encodeURIComponent(replyId)}`;
}
