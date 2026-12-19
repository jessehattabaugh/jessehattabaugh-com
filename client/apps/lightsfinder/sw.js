/** Offline shell only: never cache private pages, mutations, photos, or map tiles. */
export {};
const service = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const CACHE = 'lightsfinder-shell-v5';
const OFFLINE = new URL('./offline.html', service.registration.scope).href;
service.addEventListener('install', /** @param {ExtendableEvent} event */ (event) => {
	event.waitUntil(caches.open(CACHE).then((cache) => {
		return cache.addAll([
			OFFLINE,
			new URL('./icon.svg', service.registration.scope).href,
			new URL('./apple-touch-icon.png', service.registration.scope).href,
		]);
	}).then(() => { return service.skipWaiting(); }));
});
service.addEventListener('activate', /** @param {ExtendableEvent} event */ (event) => {
	event.waitUntil(caches.keys().then((keys) => { return Promise.all(keys.filter((key) => { return key.startsWith('lightsfinder-shell-') && key !== CACHE; }).map((key) => { return caches.delete(key); })); }).then(() => { return service.clients.claim(); }));
});
service.addEventListener('fetch', /** @param {FetchEvent} event */ (event) => {
	if (event.request.method !== 'GET' || event.request.mode !== 'navigate') { return; }
	event.respondWith(fetch(event.request).catch(async () => {
		const cache = await caches.open(CACHE);
		const cached = await cache.match(OFFLINE);
		// Assets can canonicalize .html to an extensionless URL. Rebuilding the
		// response prevents a cached redirected response from failing navigation.
		return cached ? new Response(cached.body, { status: 200, headers: cached.headers }) : Response.error();
	}));
});
