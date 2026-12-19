/** Shared helpers for module Service Workers: precache lifecycle, SWR caching, and offline fallback. */

/**
 * Register install/activate handlers that precache public shell URLs and prune older cache versions.
 * @param {ServiceWorkerGlobalScope} sw
 * @param {{ cacheName: string, cachePrefix: string, assets: string[] }} options
 */
export function registerPrecacheLifecycle(sw, { cacheName, cachePrefix, assets }) {
	sw.addEventListener('install', /** @param {ExtendableEvent} event */ (event) => {
		event.waitUntil(
			caches.open(cacheName)
				.then((cache) => { return cache.addAll(assets); })
				.then(() => { return sw.skipWaiting(); }),
		);
	});
	sw.addEventListener('activate', /** @param {ExtendableEvent} event */ (event) => {
		event.waitUntil(
			caches.keys()
				.then((keys) => {
					return Promise.all(
						keys
							.filter((key) => { return key.startsWith(cachePrefix) && key !== cacheName; })
							.map((key) => { return caches.delete(key); }),
					);
				})
				.then(() => { return sw.clients.claim(); }),
		);
	});
}

/**
 * Serve a cached public asset immediately while refreshing it in Cache Storage.
 * @param {FetchEvent} event
 * @param {string} cacheName
 */
export function staleWhileRevalidate(event, cacheName) {
	event.respondWith(
		caches.open(cacheName).then(async (cache) => {
			const cached = await cache.match(event.request);
			const refreshed = fetch(event.request)
				.then(async (response) => {
					if (response.ok) { await cache.put(event.request, response.clone()); }
					return response;
				})
				.catch(() => { return cached; });
			if (cached) {
				event.waitUntil(refreshed);
				return cached;
			}
			return refreshed.then((response) => { return response ?? Response.error(); });
		}),
	);
}

/**
 * Attempt a live navigation fetch and fall back to a redirect-stripped cached offline page.
 * @param {FetchEvent} event
 * @param {string} cacheName
 * @param {string} offlineUrl
 */
export function offlineNavigate(event, cacheName, offlineUrl) {
	event.respondWith(
		fetch(event.request).catch(async () => {
			const cache = await caches.open(cacheName);
			const cached = await cache.match(offlineUrl);
			// Assets can canonicalize .html to an extensionless URL. Rebuilding the
			// response prevents a cached redirected response from failing navigation.
			return cached ? new Response(cached.body, { status: 200, headers: cached.headers }) : Response.error();
		}),
	);
}
