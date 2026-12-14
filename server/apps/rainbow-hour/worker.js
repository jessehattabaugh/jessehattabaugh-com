import { rainbowHourPage, rainbowHourFragment } from './templates.js';
import { assessRainbowHour } from '../../../shared/rainbow-hour/rainbow.js';
import { fetchRainbowWeather } from '../../../shared/rainbow-hour/weather.js';
import { saveRainbowSubscription, deleteRainbowSubscription, hasRainbowSubscription } from './data.js';
import { paths } from '../../../shared/routes.js';
import { readForm } from '../../http/request.js';
import { htmlResponse, redirect } from '../../http/responses.js';
import { validPushEndpoint, validPushKeys } from '../../push/vapid.js';
import { sessionUser } from '../../auth/service.js';

/** @param {Request} request @param {import('./templates.js').RainbowData} data @param {number} [status] */
function page(request, data, status = 200) {
	return htmlResponse(request, () => { return rainbowHourPage(data); }, () => { return rainbowHourFragment(data); }, { status });
}

/** @typedef {{ request: Request, env: import('../../types.js').Env, ctx: ExecutionContext, url: URL }} RouteContext */

/** Per-route handlers for Rainbow Hour. */
export const rainbowHandlers = {
	/** @param {RouteContext} context */
	async rainbow({ request, env, url }) {
		const user = await sessionUser(request, env);
		const vapidPublicKey = env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY : undefined;
		const nowMs = Date.now();
		const lat = url.searchParams.get('lat');
		const lon = url.searchParams.get('lon');
		const values = { lat: lat ?? '', lon: lon ?? '' };
		if (lat === null && lon === null) {
			return page(request, { user, vapidPublicKey, nowMs });
		}
		const latitude = Number(lat);
		const longitude = Number(lon);
		if (!lat?.trim() || !lon?.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
			return page(request, {
				user,
				values,
				openManual: true,
				vapidPublicKey,
				nowMs,
				error: 'Enter latitude within ±90 and longitude within ±180.',
			}, 422);
		}
		const coords = { latitude, longitude };
		try {
			const weather = await fetchRainbowWeather(latitude, longitude);
			const assessment = assessRainbowHour(nowMs, latitude, longitude, weather);
			return page(request, { user, values, coords, assessment, vapidPublicKey, nowMs });
		} catch (error) {
			console.error('Weather forecast check failed', error);
			const assessment = assessRainbowHour(nowMs, latitude, longitude, null);
			return page(request, {
				user,
				values,
				coords,
				assessment,
				vapidPublicKey,
				nowMs,
				error: 'Weather forecast is unavailable right now. Your Rainbow Hour timing is still shown; try again later.',
			}, 503);
		}
	},
	/** @param {RouteContext} context */
	async rainbowPush({ request, env, url }) {
		const user = await sessionUser(request, env);
		if (!user) {
			return redirect(`${paths.login}?returnTo=${encodeURIComponent(paths.rainbow)}`, {}, 302);
		}
		const form = await readForm(request);
		const endpoint = String(form.get('endpoint') ?? '');
		if (!validPushEndpoint(endpoint, [url.origin, env.SITE_ORIGIN])) {
			return page(request, { user, error: 'A valid push subscription is required.' }, 422);
		}
		if (form.get('operation') === 'status') {
			return Response.json({ enabled: await hasRainbowSubscription(env.DB, endpoint, user.id) });
		}
		if (form.get('operation') === 'unsubscribe') {
			await deleteRainbowSubscription(env.DB, endpoint, user.id);
		} else {
			const latitude = Number(form.get('latitude'));
			const longitude = Number(form.get('longitude'));
			const timezone = String(form.get('timezone') ?? '');
			const p256dh = String(form.get('p256dh') ?? '');
			const auth = String(form.get('auth') ?? '');
			if (!form.get('latitude') || !form.get('longitude') || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || !timezone || timezone.length > 100 || !validPushKeys(p256dh, auth)) {
				return page(request, { user, error: 'Valid coordinates, timezone, and subscription keys are required.' }, 422);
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
			});
		}
		return redirect(paths.rainbow);
	},
};
