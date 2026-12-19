/** Cache only public assets and a fixed offline page, never device history. */
export {};
const service = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const CACHE = 'crunch-time-public-v5';
const offline = new URL('./offline.html', service.registration.scope).href;
const assets = [offline, '/styles/app.css', '/styles/base.css', '/components/web-counter/styles.css', './styles.css', './mochi.svg', './icon.svg', './apple-touch-icon.png'].map((asset) => { return new URL(asset, service.registration.scope).href; });
service.addEventListener('install', /** @param {ExtendableEvent} event */ (event) => { event.waitUntil(caches.open(CACHE).then((cache) => { return cache.addAll(assets); }).then(() => { return service.skipWaiting(); })); });
service.addEventListener('activate', /** @param {ExtendableEvent} event */ (event) => { event.waitUntil(caches.keys().then((keys) => { return Promise.all(keys.filter((key) => { return key.startsWith('crunch-time-public-') && key !== CACHE; }).map((key) => { return caches.delete(key); })); }).then(() => { return service.clients.claim(); })); });
service.addEventListener('fetch', /** @param {FetchEvent} event */ (event) => {
	if (event.request.method !== 'GET') { return; }
	const url = new URL(event.request.url);
	if (url.origin !== service.location.origin) { return; }
	if (event.request.mode === 'navigate' && url.href.startsWith(service.registration.scope)) {
		event.respondWith(fetch(event.request).catch(async () => { const cache = await caches.open(CACHE); const cached = await cache.match(offline); return cached ? new Response(cached.body, { headers: cached.headers }) : Response.error(); }));
	} else if (assets.includes(url.href)) {
		event.respondWith(
			caches.open(CACHE).then(async (cache) => {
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
});
