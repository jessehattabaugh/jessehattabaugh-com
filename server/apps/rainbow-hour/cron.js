import { sunPosition } from '../../../shared/rainbow-hour/solar.js';
import {
	RAINBOW_SUN_ALT_MIN_DEG,
	normalizeMaxSunAngle,
	assessRainbowHour,
} from '../../../shared/rainbow-hour/rainbow.js';
import { fetchRainbowWeather } from '../../../shared/rainbow-hour/weather.js';
import { paths } from '../../../shared/routes.js';
import {
	listRainbowSubscriptions,
	markRainbowNotified,
	deleteRainbowSubscription,
} from './data.js';
import { notifyAll, vapidConfig } from '../../push/vapid.js';

/** At most one push notification per Rainbow Hour window (~3 hours). */
const WAKE_MIN_INTERVAL_MS = 3 * 60 * 60 * 1000;

/**
 * Rainbow Hour notification cron.
 *
 * Because browsers cannot reliably schedule future background notifications in a
 * Service Worker, the server checks subscribed users every 15 minutes. For each
 * location whose sun is currently inside the subscriber’s rainbow sun-angle band,
 * it fetches the forecast and pushes a Web Push alert only when Rainbow Hour is active
 * and rain is in the forecast.
 *
 * Runs on the production Worker only — preview versions never get cron triggers.
 * @param {import('../../types.js').Env} env
 */
export async function rainbowWakeCron(env) {
	const { DB } = env;
	const vapid = vapidConfig(env);
	if (!vapid) {
		return;
	}

	const now = Date.now();
	const subs = await listRainbowSubscriptions(DB, now - WAKE_MIN_INTERVAL_MS);
	const eligible = subs.filter((sub) => {
		const { altitudeDeg } = sunPosition(now, sub.latitude, sub.longitude);
		const maxAlt = normalizeMaxSunAngle(sub.max_sun_angle);
		return altitudeDeg >= RAINBOW_SUN_ALT_MIN_DEG && altitudeDeg <= maxAlt;
	});

	if (eligible.length === 0) {
		return;
	}

	/** @type {Map<string, import('./data.js').RainbowSubscription[]>} */
	const groups = new Map();
	for (const sub of eligible) {
		const key = `${sub.latitude},${sub.longitude}`;
		const list = groups.get(key);
		if (list) {
			list.push(sub);
		} else {
			groups.set(key, [sub]);
		}
	}

	const onGone = (/** @type {string} */ endpoint) => {
		return deleteRainbowSubscription(DB, endpoint);
	};

	const locationGroups = [...groups.values()];
	const MAX_CONCURRENT_WEATHER = 5;
	/** @type {string[]} */
	const notifiedEndpoints = [];

	for (let i = 0; i < locationGroups.length; i += MAX_CONCURRENT_WEATHER) {
		const batch = locationGroups.slice(i, i + MAX_CONCURRENT_WEATHER);
		// eslint-disable-next-line no-await-in-loop
		const batchDelivered = await Promise.all(batch.map(async (group) => {
			const [{ latitude, longitude }] = group;
			let weather;
			try {
				weather = await fetchRainbowWeather(latitude, longitude);
			} catch {
				return [];
			}
			/** @type {Map<number, import('./data.js').RainbowSubscription[]>} */
			const byAngle = new Map();
			for (const sub of group) {
				const maxAlt = normalizeMaxSunAngle(sub.max_sun_angle);
				const list = byAngle.get(maxAlt);
				if (list) {
					list.push(sub);
				} else {
					byAngle.set(maxAlt, [sub]);
				}
			}
			const deliveries = await Promise.all([...byAngle.entries()].map(async ([maxAlt, angleGroup]) => {
				const assessment = assessRainbowHour(now, latitude, longitude, weather, { maxAltitudeDeg: maxAlt });
				if (assessment.state !== 'rainbow') {
					return [];
				}
				const payload = JSON.stringify({
					type: 'rainbow-alert',
					title: '🌈 It’s Rainbow Hour!',
					body: `${assessment.message} Look ${assessment.direction}.`,
					url: `${paths.rainbow}?lat=${latitude}&lon=${longitude}&maxAngle=${maxAlt}`,
				});
				const { delivered } = await notifyAll(angleGroup, vapid, onGone, payload);
				return delivered;
			}));
			return deliveries.flat();
		}));
		notifiedEndpoints.push(...batchDelivered.flat());
	}

	if (notifiedEndpoints.length > 0) {
		await markRainbowNotified(DB, notifiedEndpoints, now);
	}
}
