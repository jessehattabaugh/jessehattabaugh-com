import { sunPosition } from '../../../shared/rainbow-hour/solar.js';
import {
	RAINBOW_SUN_ALT_MIN_DEG,
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAIN_RADIUS_DEFAULT_MI,
	MAX_SUN_CLOUD_DEFAULT_PCT,
	MIN_RAIN_PROB_DEFAULT_PCT,
	MAX_AUTO_TERRAIN_ALLOWANCE_DEG,
	altitudeSunAllowanceDeg,
	normalizeMaxSunAngle,
	normalizeAltitudeM,
	normalizeRainRadiusMi,
	normalizeMaxSunCloudPct,
	normalizeMinRainProbPct,
	assessRainbowHour,
} from '../../../shared/rainbow-hour/rainbow.js';
import {
	SCORE_THRESHOLD_DEFAULT,
	normalizeScoreThreshold,
} from '../../../shared/rainbow-hour/threshold.js';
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

/** Look ahead 15 minutes so alerts can catch the opening edge of a rainbow window. */
const ENTERING_LOOKAHEAD_MS = 15 * 60 * 1000;

/**
 * Gate Rainbow Hour push alerts so dry forecasts or rain hidden behind Earth's
 * curve never send misleading alerts or consume the 3-hour cooldown.
 * @param {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} assessment
 * @param {number | null} scoreThreshold
 * @returns {boolean}
 */
export function shouldSendRainbowAlert(assessment, scoreThreshold) {
	if (scoreThreshold !== null) {
		return Boolean(assessment.isActive && assessment.rainCurtain?.hasVisibleRain && assessment.score >= scoreThreshold);
	}
	return assessment.state === 'rainbow';
}

/**
 * Format the push alert body with observed rain location and distinct copy for
 * borderline cloudy-sun conditions triggered by a low score threshold.
 * @param {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} assessment
 * @returns {string}
 */
export function formatRainbowAlertBody(assessment) {
	const rainDistanceMi = assessment.rainCurtain?.distanceMi ?? 0;
	const rainPhrase = assessment.rainCurtain?.sourceRole !== 'observer' && rainDistanceMi > 0
		? `Rain ~${rainDistanceMi} mi ${assessment.direction}`
		: 'Local rain';
	const sunCloudPct = assessment.sunCorridor?.blockingCloudPct ?? 0;
	const skyPhrase = assessment.sunCorridor?.isClear
		? `with ${sunCloudPct}% clouds toward the sun.`
		: `with ${sunCloudPct}% clouds toward the sun — watch for sunbreaks.`;
	return `${assessment.score}% Rainbow Score! ${rainPhrase} ${skyPhrase} Look ${assessment.direction}!`;
}

/**
 * Rainbow Hour notification cron.
 *
 * Runs every 5 minutes on the production Worker only. For each subscribed
 * location whose sun is inside (or entering within 15 minutes) the subscriber's
 * rainbow band, fetches one batched 5-point Open-Meteo directional forecast and
 * sends a Web Push alert only when visible antisolar rain and clear/partly-cloudy
 * skies toward the sun line up right now.
 * @param {import('../../types.js').Env} env
 */
export async function rainbowWakeCron(env) {
	const { DB } = env;
	const vapid = vapidConfig(env);
	if (!vapid) {
		return;
	}

	const now = Date.now();
	const soon = now + ENTERING_LOOKAHEAD_MS;
	const subs = await listRainbowSubscriptions(DB, now - WAKE_MIN_INTERVAL_MS);

	/** @type {Array<{ sub: import('./data.js').RainbowSubscription, sun: { altitudeDeg: number, azimuthDeg: number }, rainRadiusMi: number, maxAlt: number, altitudeM: number | null, maxCloud: number, minRainProb: number, scoreThreshold: number | null }>} */
	const eligible = [];
	for (const sub of subs) {
		const maxAlt = normalizeMaxSunAngle(sub.max_sun_angle);
		const altitudeM = normalizeAltitudeM(sub.altitude_m);
		const upperAllowance = altitudeM !== null
			? altitudeSunAllowanceDeg(altitudeM, 0)
			: MAX_AUTO_TERRAIN_ALLOWANCE_DEG;
		const upperLimit = maxAlt + upperAllowance;
		const sunNow = sunPosition(now, sub.latitude, sub.longitude);
		const sunSoon = sunPosition(soon, sub.latitude, sub.longitude);
		const inNow = sunNow.altitudeDeg >= RAINBOW_SUN_ALT_MIN_DEG && sunNow.altitudeDeg <= upperLimit;
		const inSoon = sunSoon.altitudeDeg >= RAINBOW_SUN_ALT_MIN_DEG && sunSoon.altitudeDeg <= upperLimit;
		if (!inNow && !inSoon) {
			continue;
		}
		eligible.push({
			sub,
			sun: inNow ? sunNow : sunSoon,
			rainRadiusMi: normalizeRainRadiusMi(sub.rain_radius_mi),
			maxAlt,
			altitudeM,
			maxCloud: normalizeMaxSunCloudPct(sub.max_sun_cloud_pct),
			minRainProb: normalizeMinRainProbPct(sub.min_rain_prob_pct),
			scoreThreshold: sub.score_threshold !== null && sub.score_threshold !== undefined
				? normalizeScoreThreshold(sub.score_threshold)
				: null,
		});
	}

	if (eligible.length === 0) {
		return;
	}

	/** @type {Map<string, typeof eligible>} */
	const groups = new Map();
	for (const item of eligible) {
		const azimuthBucket = Math.round(item.sun.azimuthDeg / 15) * 15;
		const key = `${item.sub.latitude},${item.sub.longitude},${azimuthBucket},${item.rainRadiusMi}`;
		const list = groups.get(key);
		if (list) {
			list.push(item);
		} else {
			groups.set(key, [item]);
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
			const [first] = group;
			const { latitude, longitude } = first.sub;
			const azimuthBucket = Math.round(first.sun.azimuthDeg / 15) * 15;
			let weather;
			try {
				weather = await fetchRainbowWeather(
					latitude,
					longitude,
					azimuthBucket,
					first.sun.altitudeDeg,
					{ rainRadiusMi: first.rainRadiusMi },
				);
			} catch {
				return [];
			}

			/** @type {Map<string, typeof group>} */
			const byPrefs = new Map();
			for (const item of group) {
				const prefKey = `${item.maxAlt}|${item.altitudeM ?? ''}|${item.rainRadiusMi}|${item.maxCloud}|${item.minRainProb}|${item.scoreThreshold ?? 'legacy'}`;
				const list = byPrefs.get(prefKey);
				if (list) {
					list.push(item);
				} else {
					byPrefs.set(prefKey, [item]);
				}
			}

			const deliveries = await Promise.all([...byPrefs.values()].map(async (prefGroup) => {
				const [sample] = prefGroup;
				const assessment = assessRainbowHour(now, latitude, longitude, weather, {
					maxAltitudeDeg: sample.maxAlt,
					altitudeM: sample.altitudeM,
					rainRadiusMi: sample.rainRadiusMi,
					maxSunCloudPct: sample.maxCloud,
					minRainProbPct: sample.minRainProb,
					imminentOnly: true,
				});
				if (!shouldSendRainbowAlert(assessment, sample.scoreThreshold)) {
					return [];
				}

				const body = formatRainbowAlertBody(assessment);

				const linkParams = new URLSearchParams({
					lat: String(latitude),
					lon: String(longitude),
				});
				if (sample.scoreThreshold !== null && sample.scoreThreshold !== SCORE_THRESHOLD_DEFAULT) {
					linkParams.set('threshold', String(sample.scoreThreshold));
				}
				if (sample.maxAlt !== RAINBOW_SUN_ALT_DEFAULT_MAX_DEG) {
					linkParams.set('maxAngle', String(sample.maxAlt));
				}
				if (sample.altitudeM !== null) {
					linkParams.set('alt', String(sample.altitudeM));
				}
				if (sample.rainRadiusMi !== RAIN_RADIUS_DEFAULT_MI) {
					linkParams.set('rainRadius', String(sample.rainRadiusMi));
				}
				if (sample.maxCloud !== MAX_SUN_CLOUD_DEFAULT_PCT) {
					linkParams.set('maxCloud', String(sample.maxCloud));
				}
				if (sample.minRainProb !== MIN_RAIN_PROB_DEFAULT_PCT) {
					linkParams.set('minRainProb', String(sample.minRainProb));
				}

				const payload = JSON.stringify({
					type: 'rainbow-alert',
					title: '🌈 It’s Rainbow Hour!',
					body,
					url: `${paths.rainbow}?${linkParams.toString()}`,
				});
				const { delivered } = await notifyAll(
					prefGroup.map((item) => { return item.sub; }),
					vapid,
					onGone,
					payload,
				);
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
