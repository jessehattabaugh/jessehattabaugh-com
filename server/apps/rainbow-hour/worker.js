import { rainbowHourPage, rainbowHourFragment } from './templates.js';
import {
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAINBOW_SUN_ALT_MIN_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
	RAIN_RADIUS_DEFAULT_MI,
	RAIN_RADIUS_MIN_MI,
	RAIN_RADIUS_MAX_MI,
	MAX_SUN_CLOUD_DEFAULT_PCT,
	MAX_SUN_CLOUD_MIN_PCT,
	MAX_SUN_CLOUD_MAX_PCT,
	MIN_RAIN_PROB_DEFAULT_PCT,
	MIN_RAIN_PROB_MIN_PCT,
	MIN_RAIN_PROB_MAX_PCT,
	ALTITUDE_MIN_M,
	ALTITUDE_MAX_M,
	MAX_AUTO_TERRAIN_ALLOWANCE_DEG,
	altitudeSunAllowanceDeg,
	buildWindowSamplePoints,
	assessRainbowHour,
	parseMaxSunAngle,
	parseOptionalAltitudeM,
	parseRainRadiusMi,
	parseMaxSunCloudPct,
	parseMinRainProbPct,
} from '../../../shared/rainbow-hour/rainbow.js';
import { findCurrentOrNextRainbowHour } from '../../../shared/rainbow-hour/solar.js';
import { fetchDirectionalRainbowWeather } from '../../../shared/rainbow-hour/weather.js';
import { saveRainbowSubscription, deleteRainbowSubscription, hasRainbowSubscription } from './data.js';
import { paths } from '../../../shared/routes.js';
import { readForm } from '../../http/request.js';
import { createPageRenderer, json, redirect } from '../../http/responses.js';
import { validPushEndpoint, validPushKeys, vapidConfig } from '../../push/vapid.js';
import { loginRedirect, sessionUser } from '../../auth/service.js';
import { logError } from '../../log.js';
/** @import { RouteContext } from '../../types.js' */

const page = createPageRenderer(rainbowHourPage, rainbowHourFragment);

/**
 * Parse and validate all five Rainbow Hour tuning controls from raw strings.
 * Preserves the exact error copy required when `maxAngle` is invalid.
 * @param {{ rawMaxAngle: string | null, rawAlt: string | null, rawRainRadius: string | null, rawMaxCloud: string | null, rawMinRainProb: string | null }} raw
 */
function parseTuningParams({ rawMaxAngle, rawAlt, rawRainRadius, rawMaxCloud, rawMinRainProb }) {
	const maxAngleText = (rawMaxAngle ?? '').trim();
	const altText = (rawAlt ?? '').trim();
	const rainRadiusText = (rawRainRadius ?? '').trim();
	const maxCloudText = (rawMaxCloud ?? '').trim();
	const minRainProbText = (rawMinRainProb ?? '').trim();

	const parsedMaxAngle = maxAngleText === '' ? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG : parseMaxSunAngle(maxAngleText);
	const parsedAlt = parseOptionalAltitudeM(altText);
	const parsedRainRadius = rainRadiusText === '' ? RAIN_RADIUS_DEFAULT_MI : parseRainRadiusMi(rainRadiusText);
	const parsedMaxCloud = maxCloudText === '' ? MAX_SUN_CLOUD_DEFAULT_PCT : parseMaxSunCloudPct(maxCloudText);
	const parsedMinRainProb = minRainProbText === '' ? MIN_RAIN_PROB_DEFAULT_PCT : parseMinRainProbPct(minRainProbText);

	const errors = [];
	if (parsedMaxAngle === null) {
		errors.push(`Enter a maximum sun angle between ${RAINBOW_SUN_ALT_MIN_MAX_DEG}° and ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°.`);
	}
	if (Number.isNaN(parsedAlt)) {
		errors.push(`Enter an altitude between ${ALTITUDE_MIN_M} and ${ALTITUDE_MAX_M} meters (or leave blank for auto).`);
	}
	if (parsedRainRadius === null) {
		errors.push(`Enter a rain search radius between ${RAIN_RADIUS_MIN_MI} and ${RAIN_RADIUS_MAX_MI} miles.`);
	}
	if (parsedMaxCloud === null) {
		errors.push(`Enter a max sun-side cloud cover between ${MAX_SUN_CLOUD_MIN_PCT}% and ${MAX_SUN_CLOUD_MAX_PCT}%.`);
	}
	if (parsedMinRainProb === null) {
		errors.push(`Enter a minimum rain chance between ${MIN_RAIN_PROB_MIN_PCT}% and ${MIN_RAIN_PROB_MAX_PCT}%.`);
	}

	return {
		valid: errors.length === 0,
		error: errors.join(' '),
		maxAngle: parsedMaxAngle ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
		maxAngleValid: parsedMaxAngle !== null,
		altitudeM: parsedAlt === null || Number.isNaN(parsedAlt) ? null : parsedAlt,
		altitudeValid: !Number.isNaN(parsedAlt),
		rainRadiusMi: parsedRainRadius ?? RAIN_RADIUS_DEFAULT_MI,
		rainRadiusValid: parsedRainRadius !== null,
		maxSunCloudPct: parsedMaxCloud ?? MAX_SUN_CLOUD_DEFAULT_PCT,
		maxCloudValid: parsedMaxCloud !== null,
		minRainProbPct: parsedMinRainProb ?? MIN_RAIN_PROB_DEFAULT_PCT,
		minRainProbValid: parsedMinRainProb !== null,
	};
}

/** Per-route handlers for Rainbow Hour. */
export const rainbowHandlers = {
	/** @param {RouteContext} context */
	async rainbow({ request, env, ctx, url }) {
		const user = await sessionUser(request, env);
		const vapidPublicKey = vapidConfig(env)?.vapidPublicKey;
		const nowMs = Date.now();
		const lat = url.searchParams.get('lat');
		const lon = url.searchParams.get('lon');
		const rawMaxAngle = url.searchParams.get('maxAngle');
		const rawAlt = url.searchParams.get('alt');
		const rawRainRadius = url.searchParams.get('rainRadius');
		const rawMaxCloud = url.searchParams.get('maxCloud');
		const rawMinRainProb = url.searchParams.get('minRainProb');

		const tuning = parseTuningParams({
			rawMaxAngle,
			rawAlt,
			rawRainRadius,
			rawMaxCloud,
			rawMinRainProb,
		});
		const values = {
			lat: lat ?? '',
			lon: lon ?? '',
			maxAngle: rawMaxAngle ?? '',
			alt: rawAlt ?? '',
			rainRadius: rawRainRadius ?? '',
			maxCloud: rawMaxCloud ?? '',
			minRainProb: rawMinRainProb ?? '',
		};
		const tuningProps = {
			maxAngle: tuning.maxAngleValid ? tuning.maxAngle : undefined,
			altitudeM: tuning.altitudeValid ? tuning.altitudeM : null,
			rainRadiusMi: tuning.rainRadiusValid ? tuning.rainRadiusMi : undefined,
			maxSunCloudPct: tuning.maxCloudValid ? tuning.maxSunCloudPct : undefined,
			minRainProbPct: tuning.minRainProbValid ? tuning.minRainProbPct : undefined,
		};

		if (lat === null && lon === null) {
			if (!tuning.valid) {
				return page(request, { user, values, ...tuningProps, vapidPublicKey, error: tuning.error }, 422);
			}
			return page(request, { user, values, ...tuningProps, vapidPublicKey });
		}

		const latitude = Number(lat);
		const longitude = Number(lon);
		if (!lat?.trim() || !lon?.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
			return page(request, {
				user,
				values,
				...tuningProps,
				openManual: true,
				vapidPublicKey,
				error: 'Enter latitude within ±90 and longitude within ±180.',
			}, 422);
		}

		const coords = { latitude, longitude };
		if (!tuning.valid) {
			return page(request, { user, values, coords, ...tuningProps, vapidPublicKey, error: tuning.error }, 422);
		}

		const assessmentOpts = {
			maxAltitudeDeg: tuning.maxAngle,
			altitudeM: tuning.altitudeM,
			rainRadiusMi: tuning.rainRadiusMi,
			maxSunCloudPct: tuning.maxSunCloudPct,
			minRainProbPct: tuning.minRainProbPct,
		};
		let timing;
		if (tuning.altitudeM !== null) {
			const preliminaryMaxAlt = tuning.maxAngle + altitudeSunAllowanceDeg(tuning.altitudeM, 0);
			timing = findCurrentOrNextRainbowHour(nowMs, latitude, longitude, { maxAltitudeDeg: preliminaryMaxAlt });
			if (!timing.window) {
				const assessment = assessRainbowHour(nowMs, latitude, longitude, null, assessmentOpts);
				return page(request, { user, values, coords, assessment, ...tuningProps, vapidPublicKey });
			}
		} else {
			const baseTiming = findCurrentOrNextRainbowHour(nowMs, latitude, longitude, { maxAltitudeDeg: tuning.maxAngle });
			const elevatedTiming = findCurrentOrNextRainbowHour(nowMs, latitude, longitude, {
				maxAltitudeDeg: tuning.maxAngle + MAX_AUTO_TERRAIN_ALLOWANCE_DEG,
			});
			if (!baseTiming.window && !elevatedTiming.window) {
				const assessment = assessRainbowHour(nowMs, latitude, longitude, null, assessmentOpts);
				return page(request, { user, values, coords, assessment, ...tuningProps, vapidPublicKey });
			}
			timing = !baseTiming.window || elevatedTiming.isActive ? elevatedTiming : baseTiming;
		}

		if (!timing.window) {
			const assessment = assessRainbowHour(nowMs, latitude, longitude, null, assessmentOpts);
			return page(request, { user, values, coords, assessment, ...tuningProps, vapidPublicKey });
		}
		const activeWindow = timing.window;

		try {
			const roundedLat = Math.round(latitude * 100) / 100;
			const roundedLon = Math.round(longitude * 100) / 100;
			const evalStartMs = timing.isActive ? nowMs : activeWindow.startMs;
			const evalEndMs = activeWindow.endMs;
			const samplePoints = buildWindowSamplePoints(evalStartMs, evalEndMs, latitude, longitude, {
				rainRadiusMi: tuning.rainRadiusMi,
			});
			const bearingSig = [...new Set(samplePoints.filter((p) => { return p.distanceKm > 0; }).map((p) => { return p.bearingDeg; }))]
				.sort((a, b) => { return a - b; })
				.join('-') || 'local';
			const cacheKey = new Request(
				new URL(`/_cache/rainbow-weather/v3/${roundedLat}/${roundedLon}/${bearingSig}/${tuning.rainRadiusMi}`, url.origin),
			);
			let weather = null;
			try {
				const cached = await caches.default.match(cacheKey);
				if (cached) {
					weather = /** @type {import('../../../shared/rainbow-hour/weather.js').DirectionalRainbowForecast} */ (await cached.json());
				}
			} catch (cacheError) {
				logError(cacheError, { app: 'rainbow-hour', operation: 'cacheRead' });
			}
			if (!weather) {
				weather = await fetchDirectionalRainbowWeather(samplePoints);
				ctx.waitUntil(caches.default.put(cacheKey, Response.json(weather, {
					headers: { 'Cache-Control': 'public, max-age=300' },
				})).catch((cacheError) => { logError(cacheError, { app: 'rainbow-hour', operation: 'cacheWrite' }); }));
			}
			const assessment = assessRainbowHour(nowMs, latitude, longitude, weather, assessmentOpts);
			return page(request, { user, values, coords, assessment, ...tuningProps, vapidPublicKey });
		} catch (error) {
			logError(error, { app: 'rainbow-hour', operation: 'weatherFetch' });
			const assessment = assessRainbowHour(nowMs, latitude, longitude, null, assessmentOpts);
			return page(request, {
				user,
				values,
				coords,
				assessment,
				...tuningProps,
				vapidPublicKey,
				error: 'Weather forecast is unavailable right now. Your Rainbow Hour timing is still shown; try again later.',
			}, 503);
		}
	},
	/** @param {RouteContext} context */
	async rainbowPush({ request, env, url }) {
		const user = await sessionUser(request, env);
		if (!user) {
			return loginRedirect(paths.rainbow);
		}
		const vapidPublicKey = vapidConfig(env)?.vapidPublicKey;
		const form = await readForm(request);
		const latRaw = String(form.get('latitude') ?? '').trim();
		const lonRaw = String(form.get('longitude') ?? '').trim();
		const maxAngleText = form.get('maxAngle') === null ? '' : String(form.get('maxAngle')).trim();
		const altText = form.get('alt') === null ? '' : String(form.get('alt')).trim();
		const rainRadiusText = form.get('rainRadius') === null ? '' : String(form.get('rainRadius')).trim();
		const maxCloudText = form.get('maxCloud') === null ? '' : String(form.get('maxCloud')).trim();
		const minRainProbText = form.get('minRainProb') === null ? '' : String(form.get('minRainProb')).trim();

		const values = {
			lat: latRaw,
			lon: lonRaw,
			maxAngle: maxAngleText,
			alt: altText,
			rainRadius: rainRadiusText,
			maxCloud: maxCloudText,
			minRainProb: minRainProbText,
		};
		const endpoint = String(form.get('endpoint') ?? '');
		if (!validPushEndpoint(endpoint, [url.origin, env.SITE_ORIGIN])) {
			return page(request, { user, values, vapidPublicKey, error: 'A valid push subscription is required.' }, 422);
		}
		if (form.get('operation') === 'status') {
			return json({ enabled: await hasRainbowSubscription(env.DB, endpoint, user.id) });
		}
		if (form.get('operation') === 'unsubscribe') {
			await deleteRainbowSubscription(env.DB, endpoint, user.id);
		} else {
			const latitude = Number(latRaw);
			const longitude = Number(lonRaw);
			const timezone = String(form.get('timezone') ?? '').trim();
			let timezoneValid = Boolean(timezone) && timezone.length <= 100;
			if (timezoneValid) {
				try {
					Intl.DateTimeFormat(undefined, { timeZone: timezone });
				} catch {
					timezoneValid = false;
				}
			}
			const tuning = parseTuningParams({
				rawMaxAngle: maxAngleText,
				rawAlt: altText,
				rawRainRadius: rainRadiusText,
				rawMaxCloud: maxCloudText,
				rawMinRainProb: minRainProbText,
			});
			const p256dh = String(form.get('p256dh') ?? '');
			const auth = String(form.get('auth') ?? '');
			const coordsValid =
				Boolean(latRaw) &&
				Boolean(lonRaw) &&
				Number.isFinite(latitude) &&
				Number.isFinite(longitude) &&
				Math.abs(latitude) <= 90 &&
				Math.abs(longitude) <= 180;
			if (!coordsValid || !timezoneValid || !tuning.valid || !validPushKeys(p256dh, auth)) {
				const coords = coordsValid ? { latitude, longitude } : undefined;
				return page(request, {
					user,
					values,
					coords,
					maxAngle: tuning.maxAngleValid ? tuning.maxAngle : undefined,
					altitudeM: tuning.altitudeValid ? tuning.altitudeM : null,
					rainRadiusMi: tuning.rainRadiusValid ? tuning.rainRadiusMi : undefined,
					maxSunCloudPct: tuning.maxCloudValid ? tuning.maxSunCloudPct : undefined,
					minRainProbPct: tuning.minRainProbValid ? tuning.minRainProbPct : undefined,
					vapidPublicKey,
					error: `Valid coordinates, timezone, forecast tuning settings, and subscription keys are required. ${tuning.error}`.trim(),
				}, 422);
			}
			await saveRainbowSubscription(env.DB, {
				id: crypto.randomUUID(),
				userId: user.id,
				endpoint,
				p256dh,
				auth,
				latitude: Math.round(latitude * 100) / 100,
				longitude: Math.round(longitude * 100) / 100,
				timezone,
				maxSunAngle: tuning.maxAngle,
				altitudeM: tuning.altitudeM,
				rainRadiusMi: tuning.rainRadiusMi,
				maxSunCloudPct: tuning.maxSunCloudPct,
				minRainProbPct: tuning.minRainProbPct,
			});
		}

		const redirectParams = new URLSearchParams();
		if (latRaw && lonRaw) {
			redirectParams.set('lat', latRaw);
			redirectParams.set('lon', lonRaw);
		}
		if (maxAngleText) { redirectParams.set('maxAngle', maxAngleText); }
		if (altText) { redirectParams.set('alt', altText); }
		if (rainRadiusText) { redirectParams.set('rainRadius', rainRadiusText); }
		if (maxCloudText) { redirectParams.set('maxCloud', maxCloudText); }
		if (minRainProbText) { redirectParams.set('minRainProb', minRainProbText); }
		const qs = redirectParams.toString();
		return redirect(qs ? `${paths.rainbow}?${qs}` : paths.rainbow);
	},
};
