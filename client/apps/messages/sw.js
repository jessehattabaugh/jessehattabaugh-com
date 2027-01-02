import { registerPrecacheLifecycle, staleWhileRevalidate } from '../../enhance/sw.js';

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const APP_URL = sw.registration.scope;
const ICON_URL = new URL('./icon.svg', APP_URL).pathname;

const CACHE_PREFIX = 'messages-';
const CACHE = 'messages-v29';
const PRECACHE = ['./icon.svg', './icons.svg', '/styles/base.css', '/components/app-install/styles.css', '/components/app-install/icons.svg', '/components/push-subscription/styles.css', '/components/site-account/styles.css', '/components/site-account/icons.svg', '/styles/app.css', '/components/web-counter/styles.css', './styles.css'].map((asset) => { return new URL(asset, APP_URL).href; });

registerPrecacheLifecycle(sw, { cacheName: CACHE, cachePrefix: CACHE_PREFIX, assets: PRECACHE });

// ── Fetch: pass-through for dynamic/HTML, stale-while-revalidate for shell assets ──

sw.addEventListener(
	'fetch',
	/** @param {FetchEvent} event */ (event) => {
		const url = new URL(event.request.url);

		// Documents, fragments and mutations bypass the service worker completely.
		if (event.request.method !== 'GET' || event.request.mode === 'navigate' || event.request.headers.get('X-Fragment')) {
			return;
		}

		if (url.origin === sw.location.origin && PRECACHE.includes(url.href)) {
			staleWhileRevalidate(event, CACHE);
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
