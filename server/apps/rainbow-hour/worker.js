import { rainbowHourPage, rainbowHourFragment } from './templates.js';
import {
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAINBOW_SUN_ALT_MIN_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
	assessRainbowHour,
	parseMaxSunAngle,
} from '../../../shared/rainbow-hour/rainbow.js';
import { fetchRainbowWeather } from '../../../shared/rainbow-hour/weather.js';
import { saveRainbowSubscription, deleteRainbowSubscription, hasRainbowSubscription } from './data.js';
import { paths } from '../../../shared/routes.js';
import { readForm } from '../../http/request.js';
import { createPageRenderer, json, redirect } from '../../http/responses.js';
import { validPushEndpoint, validPushKeys, vapidConfig } from '../../push/vapid.js';
import { loginRedirect, sessionUser } from '../../auth/service.js';
/** @import { RouteContext } from '../../types.js' */

const page = createPageRenderer(rainbowHourPage, rainbowHourFragment);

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
		const parsedMaxAngle = rawMaxAngle === null || rawMaxAngle.trim() === ''
			? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG
			: parseMaxSunAngle(rawMaxAngle);
		const maxAngleValid = parsedMaxAngle !== null;
		const maxAngle = parsedMaxAngle ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG;
		const angleError = `Enter a maximum sun angle between ${RAINBOW_SUN_ALT_MIN_MAX_DEG}° and ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°.`;
		const values = { lat: lat ?? '', lon: lon ?? '', maxAngle: rawMaxAngle ?? '' };
		if (lat === null && lon === null) {
			if (!maxAngleValid) {
				return page(request, { user, values, vapidPublicKey, error: angleError }, 422);
			}
			return page(request, { user, values, maxAngle, vapidPublicKey });
		}
		const latitude = Number(lat);
		const longitude = Number(lon);
		if (!lat?.trim() || !lon?.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
			return page(request, {
				user,
				values,
				maxAngle: maxAngleValid ? maxAngle : undefined,
				openManual: true,
				vapidPublicKey,
				error: 'Enter latitude within ±90 and longitude within ±180.',
			}, 422);
		}
		const coords = { latitude, longitude };
		if (!maxAngleValid) {
			return page(request, { user, values, coords, vapidPublicKey, error: angleError }, 422);
		}
		try {
			const roundedLat = Math.round(latitude * 100) / 100;
			const roundedLon = Math.round(longitude * 100) / 100;
			const cacheKey = new Request(new URL(`/_cache/rainbow-weather/${roundedLat}/${roundedLon}`, url.origin));
			let weather = null;
			try {
				const cached = await caches.default.match(cacheKey);
				if (cached) { weather = /** @type {import('../../../shared/rainbow-hour/weather.js').RainbowForecast} */ (await cached.json()); }
			} catch (cacheError) {
				console.error('Rainbow weather cache read failed', cacheError);
			}
			if (!weather) {
				weather = await fetchRainbowWeather(latitude, longitude);
				ctx.waitUntil(caches.default.put(cacheKey, Response.json(weather, {
					headers: { 'Cache-Control': 'public, max-age=300' },
				})).catch((cacheError) => { console.error('Rainbow weather cache write failed', cacheError); }));
			}
			const assessment = assessRainbowHour(nowMs, latitude, longitude, weather, { maxAltitudeDeg: maxAngle });
			return page(request, { user, values, coords, assessment, maxAngle, vapidPublicKey });
		} catch (error) {
			console.error('Weather forecast check failed', error);
			const assessment = assessRainbowHour(nowMs, latitude, longitude, null, { maxAltitudeDeg: maxAngle });
			return page(request, {
				user,
				values,
				coords,
				assessment,
				maxAngle,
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
		const rawMaxAngle = form.get('maxAngle');
		const maxAngleText = rawMaxAngle === null ? '' : String(rawMaxAngle).trim();
		const values = { lat: latRaw, lon: lonRaw, maxAngle: maxAngleText };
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
			const maxSunAngle = maxAngleText === '' ? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG : parseMaxSunAngle(maxAngleText);
			const p256dh = String(form.get('p256dh') ?? '');
			const auth = String(form.get('auth') ?? '');
			if (!latRaw || !lonRaw || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || !timezoneValid || maxSunAngle === null || !validPushKeys(p256dh, auth)) {
				const coords = latRaw && lonRaw && Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
					? { latitude, longitude }
					: undefined;
				return page(request, {
					user,
					values,
					coords,
					maxAngle: maxSunAngle ?? undefined,
					vapidPublicKey,
					error: `Valid coordinates, timezone, maximum sun angle (${RAINBOW_SUN_ALT_MIN_MAX_DEG}°–${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°), and subscription keys are required.`,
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
				maxSunAngle,
			});
		}
		const redirectParams = new URLSearchParams();
		if (latRaw && lonRaw) {
			redirectParams.set('lat', latRaw);
			redirectParams.set('lon', lonRaw);
		}
		if (maxAngleText) { redirectParams.set('maxAngle', maxAngleText); }
		const qs = redirectParams.toString();
		return redirect(qs ? `${paths.rainbow}?${qs}` : paths.rainbow);
	},
};
