/**
 * Rainbow Hour service worker (module type — imports shared solar, weather, and rainbow assessment).
 *
 * The Cloudflare Worker cron checks subscribed users every 15 minutes and sends
 * a Web Push notification when Rainbow Hour is active and rain is in the forecast.
 */

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

const APP_URL = sw.registration.scope;
const ICON_URL = new URL('./icon.svg', APP_URL).pathname;

import { assessRainbowHour, normalizeMaxSunAngle } from '../../../shared/rainbow-hour/rainbow.js';
import { fetchRainbowWeather } from '../../../shared/rainbow-hour/weather.js';
import { loadLocation } from './storage.js';

// ── Install / activate: take over promptly ───────────────────────────────────

sw.addEventListener('install', /** @param {ExtendableEvent} event */ (event) => {
	event.waitUntil(sw.skipWaiting());
});

sw.addEventListener('activate', /** @param {ExtendableEvent} event */ (event) => {
	event.waitUntil(sw.clients.claim());
});

// ── Push: display server-scheduled rainbow alerts ────────────────────────────

/** Fallback device-side check for legacy wake pushes during rollout. */
async function handleLegacyWakeCheck() {
	const location = await loadLocation().catch(() => {
		return null;
	});
	if (!location) {
		await sw.registration.showNotification('Rainbow Hour', {
			body: 'Tap to set your location for rainbow alerts.',
			icon: ICON_URL,
			badge: ICON_URL,
			data: { url: APP_URL },
		});
		return;
	}

	let assessment;
	try {
		const weather = await fetchRainbowWeather(location.latitude, location.longitude);
		assessment = assessRainbowHour(
			Date.now(),
			location.latitude,
			location.longitude,
			weather,
			{ maxAltitudeDeg: normalizeMaxSunAngle(location.maxSunAngle) },
		);
	} catch {
		return;
	}

	if (assessment.state !== 'rainbow') {
		return;
	}

	await sw.registration.showNotification('🌈 It’s Rainbow Hour!', {
		body: `${assessment.message} Look ${assessment.direction}.`,
		icon: ICON_URL,
		badge: ICON_URL,
		tag: 'rainbow-hour',
		data: { url: APP_URL },
	});
}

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

	if (payload?.type === 'rainbow-check') {
		await handleLegacyWakeCheck();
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

// ── Message from page ─────────────────────────────────────────────────────────

sw.addEventListener(
	'message',
	/** @param {ExtendableMessageEvent} event */ (event) => {
		if (event.data?.type === 'SKIP_WAITING') {
			sw.skipWaiting();
		}
	},
);
