import { rpgActor, rpgActorFragment } from '../../shared/templates/pages/rpg-actor.js';
import { loadLanguages } from '../../shared/code-highlight.js';
import { loadSocial, emptySocial, readBoundedBytes } from '../../shared/data/atproto.js';
import { render } from '../../shared/html.js';
import { home, homeFragment } from '../../shared/templates/pages/home.js';
import { about, aboutFragment } from '../../shared/templates/pages/about.js';
/** @import { Social } from '../../shared/data/atproto.js' */

/** @param {import('../../shared/html.js').Raw} page */
function pageResponse(page) {
	return new Response(render(page), { headers: { 'Content-Type': 'text/html;charset=utf-8', Vary: 'X-Fragment', 'Cache-Control': 'public, max-age=60' } });
}

/** @param {URL} url @param {import('../types.js').Env} env @param {ExecutionContext} ctx @param {Social} [preloadedSnapshot] */
async function socialData(url, env, ctx, preloadedSnapshot) {
	const handle = env.ATPROTO_HANDLE?.trim();
	if (!handle) { throw new Error('ATPROTO_HANDLE must be configured'); }
	// A version-specific namespace keeps cached records out of other previews and
	// avoids reusing an old snapshot when a new build is uploaded to the same alias.
	let saved = preloadedSnapshot;
	if (!saved) {
		const snapshot = await env.ASSETS.fetch(new URL('/atproto/snapshot.json', url));
		saved = snapshot.ok ? /** @type {Social} */ (await snapshot.json()) : emptySocial(handle);
	}
	const key = new Request(new URL(`/atproto/cache/${encodeURIComponent(handle)}/${encodeURIComponent(saved.updatedAt)}`, url));
	const cache = caches.default;
	const cached = await cache.match(key);
	if (cached) { return /** @type {Promise<Social>} */ (cached.json()); }
	const fresh = await loadSocial(handle);
	const sameIdentity = saved.did === fresh.did || (!fresh.did && saved.handle === handle);
	for (const field of /** @type {const} */ (['profile', 'posts', 'actor'])) {
		if (fresh[field] === null && sameIdentity && saved[field] !== null) {
			// Each source can fail independently; retain the build's known data.
			Object.assign(fresh, { [field]: saved[field] }); fresh.stale = true;
		}
	}
	if (!fresh.did && sameIdentity) { fresh.did = saved.did; fresh.pds = saved.pds; fresh.profileUrl = saved.profileUrl; }
	if (!fresh.pds && sameIdentity) { fresh.pds = saved.pds; }
	if (fresh.stale) { fresh.updatedAt = saved.updatedAt; }
	ctx.waitUntil(cache.put(key, new Response(JSON.stringify(fresh), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${fresh.stale ? 60 : 300}` } })).catch((error) => { return console.error('AT Protocol cache write failed', error); }));
	return fresh;
}

/** @param {Social} data */
function allowedIds(data) {
	const spriteIds = new Set([data.actor?.sprite?.cid,
		...Object.values(data.actor?.sprite?.emotes ?? {}).flatMap((variant) => { return [variant.emoteSheet, variant.talkSheet]; }),
	]);
	const allowed = new Set([
		...spriteIds,
		...(data.posts ?? []).flatMap((post) => { return post.images.map((item) => { return item.cid; }); }),
	]);
	return { spriteIds, allowed };
}

/** Only owner-repository CIDs and the validated Bluesky avatar can be fetched.
 * @param {URL} url @param {boolean} avatar @param {Social} data @param {ExecutionContext} ctx */
async function image(url, avatar, data, ctx) {
	const id = url.searchParams.get('cid') ?? '';
	const { spriteIds, allowed } = allowedIds(data);
	if ((!avatar && (!/^b[a-z2-7]{20,120}$/.test(id) || !allowed.has(id) || !data.pds)) || (avatar && !data.profile?.avatar)) {
		return new Response(null, { status: 404 });
	}
	// Keep the sprite's exact pixel sheet; use the public Bluesky image CDN's
	// thumbnails for photos and the small navigation avatar.
	let source = `https://cdn.bsky.app/img/feed_thumbnail/plain/${data.did}/${id}@jpeg`;
	if (avatar) {
		source = (data.profile?.avatar ?? '').replace('/img/avatar/plain/', '/img/avatar_thumbnail/plain/');
	} else if (spriteIds.has(id)) {
		source = `${data.pds}/xrpc/com.atproto.sync.getBlob?${new URLSearchParams({ did: data.did, cid: id })}`;
	}
	const key = new Request(new URL(`/atproto/image-cache/${encodeURIComponent(source)}`, url));
	const cached = await caches.default.match(key); if (cached) { return cached; }
	try {
		const upstream = await fetch(source, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
		const type = upstream.headers.get('Content-Type')?.split(';')[0] ?? '';
		if (
			!upstream.ok ||
			!upstream.body ||
			!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(type) ||
			Number(upstream.headers.get('Content-Length')) > 4_000_000
		) {
			await upstream.body?.cancel();
			return new Response(null, { status: 502 });
		}
		const bytes = await readBoundedBytes(upstream.body, 4_000_000);
		if (!bytes) { return new Response(null, { status: 502 }); }
		const headers = { 'Content-Type': type, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' };
		ctx.waitUntil(caches.default.put(key, new Response(bytes, { headers })).catch((error) => { return console.error('AT Protocol image cache failed', error); }));
		return new Response(bytes, { headers });
	} catch (error) { console.error('AT Protocol image unavailable', error); return new Response(null, { status: 503, headers: { 'Retry-After': '60' } }); }
}

/** @param {URL} url @param {boolean} avatar @param {import('../types.js').Env} env @param {ExecutionContext} ctx */
async function proxyImage(url, avatar, env, ctx) {
	const snapshot = await env.ASSETS.fetch(new URL('/atproto/snapshot.json', url));
	const saved = snapshot.ok ? /** @type {Social} */ (await snapshot.json()) : undefined;
	const id = url.searchParams.get('cid') ?? '';
	if (saved && ((avatar && saved.profile?.avatar) || (!avatar && saved.pds && allowedIds(saved).allowed.has(id)))) {
		return image(url, avatar, saved, ctx);
	}
	return image(url, avatar, await socialData(url, env, ctx, saved), ctx);
}

/** @typedef {{ request: Request, env: import('../types.js').Env, ctx: ExecutionContext, url: URL }} RouteContext */

/** Per-route handlers for public AT Protocol pages and media proxies. */
export const socialHandlers = {
	/** @param {RouteContext} context */
	async home({ request, env, url }) {
		const fragment = request.headers.get('X-Fragment') === 'true';
		// Use the build snapshot for the home sprite without adding upstream latency.
		const snapshot = await env.ASSETS.fetch(new URL('/atproto/snapshot.json', url));
		const saved = snapshot.ok ? /** @type {Social} */ (await snapshot.json()) : undefined;
		return pageResponse(fragment ? homeFragment(saved) : home({ social: saved }));
	},
	/** @param {RouteContext} context */
	async about({ request, env, ctx, url }) {
		const fragment = request.headers.get('X-Fragment') === 'true';
		const data = await socialData(url, env, ctx);
		return pageResponse(fragment ? aboutFragment(data) : about({ social: data }));
	},
	/** @param {RouteContext} context */
	async rpgActor({ request, env, ctx, url }) {
		const fragment = request.headers.get('X-Fragment') === 'true';
		const [data] = await Promise.all([socialData(url, env, ctx), loadLanguages(['html', 'javascript'])]);
		return pageResponse(fragment ? rpgActorFragment(data, url.searchParams) : rpgActor({ social: data, query: url.searchParams, origin: url.origin }));
	},
	/** @param {RouteContext} context */
	async bluesky({ env }) {
		const handle = env.ATPROTO_HANDLE?.trim();
		if (!handle) { throw new Error('ATPROTO_HANDLE must be configured'); }
		return new Response(null, { status: 302, headers: { Location: `https://bsky.app/profile/${encodeURIComponent(handle)}` } });
	},
	/** @param {RouteContext} context */
	atAvatar({ env, ctx, url }) {
		return proxyImage(url, true, env, ctx);
	},
	/** @param {RouteContext} context */
	atBlob({ env, ctx, url }) {
		return proxyImage(url, false, env, ctx);
	},
};
