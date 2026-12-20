/** D1 Sessions API wrapper for global read replication with read-your-own-writes bookmarks. */
/** @import { D1DatabaseSession } from '@cloudflare/workers-types' */
/** @import { Env } from '../types.js' */

const BOOKMARK_COOKIE = '__Host-d1bookmark';
const BOOKMARK_PATTERN = /^[a-zA-Z0-9._:-]{1,256}$/;

/**
 * Read and validate the D1 bookmark cookie from a request.
 * @param {Request} request
 * @returns {string | null}
 */
function readBookmark(request) {
	const cookie = request.headers.get('Cookie');
	if (!cookie) { return null; }
	for (const part of cookie.split(';')) {
		const trimmed = part.trim();
		if (trimmed.startsWith(`${BOOKMARK_COOKIE}=`)) {
			const value = trimmed.slice(BOOKMARK_COOKIE.length + 1);
			return BOOKMARK_PATTERN.test(value) ? value : null;
		}
	}
	return null;
}

/**
 * Wrap `env.DB` with a D1 Session scoped to this request so read-only queries can hit
 * the nearest global read replica while mutations and post-write reads stay consistent.
 * @param {Request} request
 * @param {Env} env
 * @returns {{ env: Env, session: D1DatabaseSession | null }}
 */
export function createRequestEnv(request, env) {
	if (typeof env.DB?.withSession !== 'function') {
		return { env, session: null };
	}
	const isRead = request.method === 'GET' || request.method === 'HEAD';
	const bookmark = readBookmark(request);
	const constraint = bookmark ?? (isRead ? 'first-unconstrained' : 'first-primary');
	const session = env.DB.withSession(constraint);
	const proxiedEnv = new Proxy(env, {
		get(target, prop, receiver) {
			if (prop === 'DB') { return session; }
			const value = Reflect.get(target, prop, receiver);
			return typeof value === 'function' ? value.bind(target) : value;
		},
	});
	return { env: proxiedEnv, session };
}

/**
 * Persist the latest D1 bookmark cookie after mutating requests so the subsequent
 * redirect-after-POST lands on a replica at least as fresh as the write.
 * @param {Response} response
 * @param {Request} request
 * @param {D1DatabaseSession | null} session
 * @returns {Response}
 */
export function attachBookmarkCookie(response, request, session) {
	if (request.method === 'GET' || request.method === 'HEAD' || !session) {
		return response;
	}
	const bookmark = session.getBookmark();
	if (!bookmark || !BOOKMARK_PATTERN.test(bookmark)) {
		return response;
	}
	const headers = new Headers(response.headers);
	headers.append('Set-Cookie', `${BOOKMARK_COOKIE}=${bookmark}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=60`);
	return new Response(response.body, { status: response.status, headers });
}
