export {};
const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const APP_URL = sw.registration.scope;
const ICON_URL = new URL('./icon.svg', APP_URL).pathname;

const CACHE = 'messages-v7';
const PRECACHE = ['./icon.svg', './icons.svg', '/styles/base.css', '/styles/app.css', '/components/web-counter/styles.css', './styles.css'].map((asset) => { return new URL(asset, APP_URL).href; });

// ── Install: pre-cache app shell ──────────────────────────────────────────────

sw.addEventListener(
	'install',
	/** @param {ExtendableEvent} event */ (event) => {
		event.waitUntil(
			caches
				.open(CACHE)
				.then((c) => {
					return c.addAll(PRECACHE);
				})
				.then(() => {
					return sw.skipWaiting();
				}),
		);
	},
);

// ── Activate: claim clients ───────────────────────────────────────────────────

sw.addEventListener(
	'activate',
	/** @param {ExtendableEvent} event */ (event) => {
		event.waitUntil(
			caches
				.keys()
				.then((keys) => {
					return Promise.all(
						keys
							.filter((k) => {
								return k.startsWith('messages-') && k !== CACHE;
							})
							.map((k) => {
								return caches.delete(k);
							}),
					);
				})
				.then(() => {
					return sw.clients.claim();
				}),
		);
	},
);

// ── Fetch: pass-through for dynamic/HTML, stale-while-revalidate for shell assets ──

sw.addEventListener(
	'fetch',
	/** @param {FetchEvent} event */ (event) => {
		const url = new URL(event.request.url);

		// Documents, fragments and mutations bypass the service worker completely.
		if (event.request.method !== 'GET' || event.request.mode === 'navigate' || event.request.headers.get('X-Fragment')) {
			return;
		}

		// App shell and unhashed shared CSS: serve cached copy immediately and revalidate in the background.
		if (
			url.origin === sw.location.origin &&
			PRECACHE.includes(url.href)
		) {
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
	},
);

// ── Push: show notification ───────────────────────────────────────────────────

sw.addEventListener(
	'push',
	/** @param {PushEvent} event */ (event) => {
		event.waitUntil(
			(async () => {
				const title = 'Jessages';
				let body = 'You have a new message';
				let destination = APP_URL;

				// Read the encrypted payload the server delivered (RFC 8291). The
				// browser decrypts it before firing 'push', so event.data holds our
				// JSON. No follow-up fetch is needed — and iOS drops empty payloads.
				try {
					const raw = event.data?.text();
					if (raw) {
						const data = JSON.parse(raw);
						if (data?.senderName && data?.content) {
							if (data.kind === 'post') {
								body = `${data.senderName}: ${data.content.slice(0, 120)}`;
							} else {
								body = `${data.senderName}${data.verified ? ' verified their email and sent you a message' : ''}: ${data.content.slice(0, 100)}`;
							}
						}
						if (data?.url) {
							const target = new URL(data.url, APP_URL);
							if (target.origin === sw.location.origin && target.href.startsWith(APP_URL)) { destination = target.href; }
						}
					}
				} catch {
					// Fall back to generic message if the payload is missing/malformed.
				}

				await sw.registration.showNotification(title, /** @type {NotificationOptions} */ ({
					body,
					icon: ICON_URL,
					badge: ICON_URL,
					vibrate: [200, 100, 200],
					data: { url: destination },
					actions: [{ action: 'open', title: 'Open' }],
				}));

				// Let any open clients refresh immediately (the app listens for this message).
				const clientList = await sw.clients.matchAll({
					type: 'window',
					includeUncontrolled: true,
				});
				for (const client of clientList) {
					client.postMessage({ type: 'PUSH_RECEIVED' });
				}
			})(),
		);
	},
);

// ── Notification click: focus or open the app ────────────────────────────────

sw.addEventListener(
	'notificationclick',
	/** @param {NotificationEvent} event */ (event) => {
		event.notification.close();
		const target = new URL(event.notification.data?.url ?? APP_URL, APP_URL);
		const destination = target.origin === sw.location.origin && target.href.startsWith(APP_URL) ? target.href : APP_URL;
		event.waitUntil(
			sw.clients
				.matchAll({ type: 'window', includeUncontrolled: true })
				.then(async (clientList) => {
					const client = clientList.find((item) => { return item.url.startsWith(APP_URL); });
					if (client) {
						await client.navigate(destination);
						return client.focus();
					}
					return sw.clients.openWindow(destination);
				}),
		);
	},
);

// ── Message from app: trigger refresh ────────────────────────────────────────

sw.addEventListener(
	'message',
	/** @param {ExtendableMessageEvent} event */ (event) => {
		if (event.data?.type === 'SKIP_WAITING') {
			sw.skipWaiting();
		}
	},
);
