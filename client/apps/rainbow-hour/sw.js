/**
 * Rainbow Hour service worker.
 *
 * The Cloudflare Worker cron checks subscribed users every 5 minutes and sends
 * a Web Push notification when directional rain and sun-side sky breaks line up
 * during Rainbow Hour.
 */

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

const APP_URL = sw.registration.scope;
const ICON_URL = new URL('./icon.svg', APP_URL).pathname;

// ── Install / activate: take over promptly ───────────────────────────────────

sw.addEventListener('install', /** @param {ExtendableEvent} event */ (event) => {
	event.waitUntil(sw.skipWaiting());
});

sw.addEventListener('activate', /** @param {ExtendableEvent} event */ (event) => {
	event.waitUntil(sw.clients.claim());
});

// ── Push: display server-scheduled rainbow alerts ────────────────────────────

/** @param {string | undefined} rawPayload */
async function handlePush(rawPayload) {
	/** @type {{ type?: string, title?: string, body?: string, url?: string } | null} */
	let payload = null;
	if (rawPayload) {
		try {
			payload = JSON.parse(rawPayload);
		} catch {
			// Malformed payload — falls through to the generic notification.
		}
	}

	if (payload?.type === 'rainbow-alert') {
		let targetUrl = APP_URL;
		if (typeof payload.url === 'string' && payload.url) {
			try {
				const candidate = new URL(payload.url, sw.location.origin);
				if (candidate.origin === sw.location.origin && candidate.href.startsWith(APP_URL)) {
					targetUrl = candidate.href;
				}
			} catch {
				// Fall back to APP_URL on malformed notification URLs.
			}
		}
		await sw.registration.showNotification(payload.title || '🌈 It’s Rainbow Hour!', {
			body: payload.body || 'Rainbow Hour is active and rain is in the forecast.',
			icon: ICON_URL,
			badge: ICON_URL,
			tag: 'rainbow-hour',
			data: { url: targetUrl },
		});
		return;
	}

	// Unknown/missing payload — still show something benign (userVisibleOnly).
	await sw.registration.showNotification('Rainbow Hour', {
		body: 'Tap to check the sky for rainbow conditions.',
		icon: ICON_URL,
		badge: ICON_URL,
		data: { url: APP_URL },
	});
}

sw.addEventListener(
	'push',
	/** @param {PushEvent} event */ (event) => {
		event.waitUntil(handlePush(event.data?.text()));
	},
);

// ── Notification click: focus or open the app ────────────────────────────────

sw.addEventListener(
	'notificationclick',
	/** @param {NotificationEvent} event */ (event) => {
		event.notification.close();
		const targetUrl = event.notification.data?.url || APP_URL;
		event.waitUntil(
			sw.clients
				.matchAll({ type: 'window', includeUncontrolled: true })
				.then(async (clientList) => {
					for (const client of clientList) {
						if (client.url.startsWith(APP_URL)) {
							if (client.url !== targetUrl && 'navigate' in client) {
								// eslint-disable-next-line no-await-in-loop
								await client.navigate(targetUrl).catch(() => { return undefined; });
							}
							return client.focus();
						}
					}
					return sw.clients.openWindow(targetUrl);
				}),
		);
	},
);
