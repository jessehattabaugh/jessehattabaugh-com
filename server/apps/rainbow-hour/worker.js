import { rainbowHourPage, rainbowHourFragment, rainbowHref } from './templates.js';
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
import {
	SCORE_THRESHOLD_DEFAULT,
	SCORE_THRESHOLD_MIN,
	SCORE_THRESHOLD_MAX,
	parseScoreThreshold,
} from '../../../shared/rainbow-hour/threshold.js';
import { readForecastValues } from '../../../shared/rainbow-hour/params.js';
import { findCurrentOrNextRainbowHour } from '../../../shared/rainbow-hour/solar.js';
import { fetchDirectionalRainbowWeather } from '../../../shared/rainbow-hour/weather.js';
import {
	saveRainbowSubscription,
	updateRainbowSubscription,
	deleteRainbowSubscription,
	hasRainbowSubscription,
	PHOTOS_PAGE_SIZE,
} from './data.js';
import { loadPostsContext, createRainbowPostHandlers } from './posts.js';
import { paths } from '../../../shared/routes.js';
import { readForm, requestTimeZone } from '../../http/request.js';
import { createPageRenderer, json, redirect } from '../../http/responses.js';
import { validPushEndpoint, validPushKeys, vapidConfig } from '../../push/vapid.js';
import { loginRedirect, sessionUser } from '../../auth/service.js';
import { reverseGeocodeBatch } from '../../geocode/service.js';
import { logError } from '../../log.js';
/** @import { ExecutionContext } from '@cloudflare/workers-types' */
/** @import { Env, RouteContext } from '../../types.js' */
/** @import { RainbowData, RainbowValues } from './templates.js' */
/** @import { RainbowPost } from './data.js' */

/**
 * Recursively collect valid coordinate pairs from posts and their nested replies.
 * @param {Array<RainbowPost | null | undefined>} posts
 * @param {Array<{ latitude: number, longitude: number }>} out
 */
function collectPostCoords(posts, out) {
	for (const post of posts) {
		if (!post) { continue; }
		if (post.latitude !== null && post.longitude !== null) {
			out.push({ latitude: post.latitude, longitude: post.longitude });
		}
		if (post.replies?.length) {
			collectPostCoords(post.replies, out);
		}
	}
}

const page = createPageRenderer(rainbowHourPage, rainbowHourFragment);

/**
 * Parse and validate Rainbow Hour tuning controls plus the 0–100% score threshold.
 * Tracks `advancedError` separately so templates can auto-open the collapsed Advanced drawer on 422.
 * @param {{ rawMaxAngle: string | null, rawAlt: string | null, rawRainRadius: string | null, rawMaxCloud: string | null, rawMinRainProb: string | null, rawThreshold: string | null }} raw
 */
function parseTuningParams({ rawMaxAngle, rawAlt, rawRainRadius, rawMaxCloud, rawMinRainProb, rawThreshold }) {
	const maxAngleText = (rawMaxAngle ?? '').trim();
	const altText = (rawAlt ?? '').trim();
	const rainRadiusText = (rawRainRadius ?? '').trim();
	const maxCloudText = (rawMaxCloud ?? '').trim();
	const minRainProbText = (rawMinRainProb ?? '').trim();
	const thresholdText = (rawThreshold ?? '').trim();

	const parsedMaxAngle = maxAngleText === '' ? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG : parseMaxSunAngle(maxAngleText);
	const parsedAlt = parseOptionalAltitudeM(altText);
	const parsedRainRadius = rainRadiusText === '' ? RAIN_RADIUS_DEFAULT_MI : parseRainRadiusMi(rainRadiusText);
	const parsedMaxCloud = maxCloudText === '' ? MAX_SUN_CLOUD_DEFAULT_PCT : parseMaxSunCloudPct(maxCloudText);
	const parsedMinRainProb = minRainProbText === '' ? MIN_RAIN_PROB_DEFAULT_PCT : parseMinRainProbPct(minRainProbText);
	const parsedThreshold = thresholdText === '' ? SCORE_THRESHOLD_DEFAULT : parseScoreThreshold(thresholdText);

	const advancedErrors = [];
	if (parsedMaxAngle === null) {
		advancedErrors.push(`Enter a maximum sun angle between ${RAINBOW_SUN_ALT_MIN_MAX_DEG}° and ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°.`);
	}
	if (Number.isNaN(parsedAlt)) {
		advancedErrors.push(`Enter an altitude between ${ALTITUDE_MIN_M} and ${ALTITUDE_MAX_M} meters (or leave blank for auto).`);
	}
	if (parsedRainRadius === null) {
		advancedErrors.push(`Enter a rain search radius between ${RAIN_RADIUS_MIN_MI} and ${RAIN_RADIUS_MAX_MI} miles.`);
	}
	if (parsedMaxCloud === null) {
		advancedErrors.push(`Enter a max sun-side cloud cover between ${MAX_SUN_CLOUD_MIN_PCT}% and ${MAX_SUN_CLOUD_MAX_PCT}%.`);
	}
	if (parsedMinRainProb === null) {
		advancedErrors.push(`Enter a minimum rain chance between ${MIN_RAIN_PROB_MIN_PCT}% and ${MIN_RAIN_PROB_MAX_PCT}%.`);
	}
	const advancedError = advancedErrors.length > 0;
	const errors = [...advancedErrors];
	if (parsedThreshold === null) {
		errors.push(`Enter a rainbow score threshold between ${SCORE_THRESHOLD_MIN}% and ${SCORE_THRESHOLD_MAX}%.`);
	}

	return {
		valid: errors.length === 0,
		advancedError,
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
		scoreThreshold: parsedThreshold ?? SCORE_THRESHOLD_DEFAULT,
		thresholdValid: parsedThreshold !== null,
	};
}

/**
 * Resolve forecast state and weather assessment for a set of query parameters.
 * @param {{ ctx: ExecutionContext, origin: string, params: URLSearchParams, nowMs: number }} options
 * @returns {Promise<{ values: RainbowValues, coords?: { latitude: number, longitude: number }, assessment?: import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment, maxAngle?: number, altitudeM?: number | null, rainRadiusMi?: number, maxSunCloudPct?: number, minRainProbPct?: number, scoreThreshold?: number, advancedError?: boolean, openManual?: boolean, error?: string, status: number }>}
 */
async function loadForecastContext({ ctx, origin, params, nowMs }) {
	const lat = params.get('lat');
	const lon = params.get('lon');
	const tuning = parseTuningParams({
		rawMaxAngle: params.get('maxAngle'),
		rawAlt: params.get('alt'),
		rawRainRadius: params.get('rainRadius'),
		rawMaxCloud: params.get('maxCloud'),
		rawMinRainProb: params.get('minRainProb'),
		rawThreshold: params.get('threshold'),
	});
	const values = readForecastValues(params);
	const tuningProps = {
		maxAngle: tuning.maxAngleValid ? tuning.maxAngle : undefined,
		altitudeM: tuning.altitudeValid ? tuning.altitudeM : null,
		rainRadiusMi: tuning.rainRadiusValid ? tuning.rainRadiusMi : undefined,
		maxSunCloudPct: tuning.maxCloudValid ? tuning.maxSunCloudPct : undefined,
		minRainProbPct: tuning.minRainProbValid ? tuning.minRainProbPct : undefined,
		scoreThreshold: tuning.thresholdValid ? tuning.scoreThreshold : undefined,
		advancedError: tuning.advancedError,
	};

	if (lat === null && lon === null) {
		return tuning.valid
			? { values, ...tuningProps, status: 200 }
			: { values, ...tuningProps, error: tuning.error, status: 422 };
	}

	const latitude = Number(lat);
	const longitude = Number(lon);
	if (!lat?.trim() || !lon?.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
		return {
			values,
			...tuningProps,
			openManual: true,
			error: 'Enter latitude within ±90 and longitude within ±180.',
			status: 422,
		};
	}

	const coords = { latitude, longitude };
	if (!tuning.valid) {
		return { values, coords, ...tuningProps, error: tuning.error, status: 422 };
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
	} else {
		const baseTiming = findCurrentOrNextRainbowHour(nowMs, latitude, longitude, { maxAltitudeDeg: tuning.maxAngle });
		const elevatedTiming = findCurrentOrNextRainbowHour(nowMs, latitude, longitude, {
			maxAltitudeDeg: tuning.maxAngle + MAX_AUTO_TERRAIN_ALLOWANCE_DEG,
		});
		if (!baseTiming.window && !elevatedTiming.window) {
			timing = baseTiming;
		} else {
			timing = !baseTiming.window || elevatedTiming.isActive ? elevatedTiming : baseTiming;
		}
	}

	if (!timing.window) {
		const assessment = assessRainbowHour(nowMs, latitude, longitude, null, assessmentOpts);
		return { values, coords, assessment, ...tuningProps, status: 200 };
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
			new URL(`/_cache/rainbow-weather/v3/${roundedLat}/${roundedLon}/${bearingSig}/${tuning.rainRadiusMi}`, origin),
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
		return { values, coords, assessment, ...tuningProps, status: 200 };
	} catch (error) {
		logError(error, { app: 'rainbow-hour', operation: 'weatherFetch' });
		const assessment = assessRainbowHour(nowMs, latitude, longitude, null, assessmentOpts);
		return {
			values,
			coords,
			assessment,
			...tuningProps,
			error: 'Weather forecast is unavailable right now. Your Rainbow Hour timing is still shown; try again later.',
			status: 503,
		};
	}
}

/**
 * Render the Rainbow Hour page with forecast data, photo feed (or permalink), and optional compose draft.
 * @param {{
 *   request: Request,
 *   env: Env,
 *   ctx: ExecutionContext,
 *   url: URL,
 *   user: Awaited<ReturnType<typeof sessionUser>>,
 *   forecastParams?: URLSearchParams,
 *   beforeOverride?: string,
 *   pageSizeOverride?: string,
 *   extra?: Partial<RainbowData>,
 *   statusOverride?: number,
 * }} options
 */
async function renderRainbowPage({
	request,
	env,
	ctx,
	url,
	user,
	forecastParams = url.searchParams,
	beforeOverride,
	pageSizeOverride,
	extra = {},
	statusOverride,
}) {
	const vapidPublicKey = vapidConfig(env)?.vapidPublicKey;
	const rawPageSize = env.PREVIEW_BRANCH
		? Number.parseInt(pageSizeOverride ?? url.searchParams.get('pageSize') ?? '', 10)
		: Number.NaN;
	const pageSize = Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize < PHOTOS_PAGE_SIZE ? rawPageSize : PHOTOS_PAGE_SIZE;
	const customPageSize = pageSize !== PHOTOS_PAGE_SIZE ? String(pageSize) : undefined;
	const rawFeed = (forecastParams.get('feed') ?? '').trim();
	const feedFilter = rawFeed === 'nearby' || rawFeed === 'recent' ? rawFeed : undefined;
	const before = (beforeOverride ?? url.searchParams.get('before') ?? '').trim() || undefined;
	const queryReplyTo = (url.searchParams.get('replyTo') ?? '').trim();
	const replyToId = extra.replyToId ?? (queryReplyTo || undefined);
	const queryPostId = (url.searchParams.get('post') ?? '').trim();
	const draftPostId = !queryPostId && extra.replyReturnTo === 'post' && extra.replyReturnPostId
		? extra.replyReturnPostId
		: '';
	const candidatePostId = queryPostId || draftPostId;

	/** @type {{ latitude: number, longitude: number, radiusMi: number } | undefined} */
	let nearby;
	if (!before && !candidatePostId) {
		const rawLat = forecastParams.get('lat');
		const rawLon = forecastParams.get('lon');
		const latNum = Number(rawLat);
		const lonNum = Number(rawLon);
		if (
			rawLat?.trim() && rawLon?.trim()
			&& Number.isFinite(latNum) && Number.isFinite(lonNum)
			&& Math.abs(latNum) <= 90 && Math.abs(lonNum) <= 180
		) {
			nearby = {
				latitude: latNum,
				longitude: lonNum,
				radiusMi: parseRainRadiusMi(forecastParams.get('rainRadius')) ?? RAIN_RADIUS_DEFAULT_MI,
			};
		}
	}

	let notice;
	if (url.searchParams.has('posted')) { notice = 'Rainbow photo posted!'; }
	else if (url.searchParams.has('replied')) { notice = 'Reply posted.'; }
	else if (url.searchParams.has('deleted')) { notice = 'Post deleted.'; }

	const nowMs = Date.now();
	const timeZone = requestTimeZone(request);
	const [forecast, postsData] = await Promise.all([
		loadForecastContext({ ctx, origin: url.origin, params: forecastParams, nowMs }),
		loadPostsContext({
			db: env.DB,
			viewerUserId: user?.id ?? null,
			queryPostId,
			candidatePostId,
			replyToId,
			existingReplyToPost: extra.replyToPost,
			statusOverride,
			pageSize,
			before,
			nearby,
			feedFilter,
		}),
	]);

	/** @type {Array<{ latitude: number, longitude: number }>} */
	const coordsToResolve = [];
	if (forecast.coords) { coordsToResolve.push(forecast.coords); }
	if (postsData.notFound) {
		collectPostCoords(postsData.posts, coordsToResolve);
	} else if (postsData.selectedPost) {
		collectPostCoords([
			postsData.selectedPost,
			...postsData.selectedPostReplies,
			...postsData.replyAncestors,
			postsData.replyToPost,
		], coordsToResolve);
	} else {
		collectPostCoords([
			...postsData.posts,
			...postsData.nearbyPosts,
			postsData.replyToPost,
		], coordsToResolve);
	}
	const locations = await reverseGeocodeBatch(coordsToResolve, { env, ctx, origin: url.origin });

	if (postsData.notFound) {
		return page(request, {
			user,
			...forecast,
			locations,
			timeZone,
			nowMs,
			vapidPublicKey,
			posts: postsData.posts,
			postError: 'Post not found.',
		}, 404);
	}

	const openCompose = Boolean(
		user?.email_verified === 1
		&& (extra.openCompose ?? (url.searchParams.get('compose') === '1' || Boolean(postsData.replyToPost))),
	);
	// Keep post-mutation redirect destinations 200 even when forecast rendering degrades (e.g. 503 weather outage),
	// so XHR composers treat the already-persisted mutation as complete while still showing the forecast alert.
	const status = statusOverride ?? (notice ? 200 : forecast.status);

	if (postsData.selectedPost) {
		return page(request, {
			user,
			...forecast,
			locations,
			timeZone,
			nowMs,
			vapidPublicKey,
			notice,
			selectedPost: postsData.selectedPost,
			selectedPostReplies: postsData.selectedPostReplies,
			replyAncestors: postsData.replyAncestors,
			...extra,
			replyToPost: postsData.replyToPost,
			openCompose,
		}, status);
	}

	const photosPagination = {
		olderHref: postsData.hasOlder && postsData.olderCursor
			? rainbowHref(forecast.values, { before: postsData.olderCursor, pageSize: customPageSize })
			: undefined,
		newestHref: postsData.isPaginated
			? rainbowHref(forecast.values, { pageSize: customPageSize })
			: undefined,
	};

	return page(request, {
		user,
		...forecast,
		locations,
		timeZone,
		nowMs,
		vapidPublicKey,
		notice,
		posts: postsData.posts,
		nearbyPosts: postsData.nearbyPosts,
		nearbyRadiusMi: nearby?.radiusMi,
		photosPagination,
		feedFilter,
		feedBefore: postsData.isPaginated ? before : undefined,
		feedPageSize: customPageSize,
		...extra,
		replyToPost: postsData.replyToPost,
		openCompose,
	}, status);
}

const { submitRainbowPost, rainbowMedia, rainbowDelete, rainbowLike } = createRainbowPostHandlers(renderRainbowPage);

/** Per-route handlers for Rainbow Hour. */
export const rainbowHandlers = {
	/** @param {RouteContext} context */
	async rainbow(context) {
		if (context.request.method === 'POST') {
			return submitRainbowPost(context);
		}
		const { request, env, ctx, url } = context;
		const user = await sessionUser(request, env);
		if (!user && (url.searchParams.get('compose') === '1' || url.searchParams.has('replyTo'))) {
			return loginRedirect(paths.rainbow);
		}
		return renderRainbowPage({ request, env, ctx, url, user });
	},
	rainbowMedia,
	rainbowDelete,
	rainbowLike,
	/** @param {RouteContext} context */
	async rainbowPush({ request, env, url }) {
		const user = await sessionUser(request, env);
		const vapidPublicKey = vapidConfig(env)?.vapidPublicKey;
		const form = await readForm(request);
		const latRaw = String(form.get('latitude') ?? '').trim();
		const lonRaw = String(form.get('longitude') ?? '').trim();
		const maxAngleText = form.get('maxAngle') === null ? '' : String(form.get('maxAngle')).trim();
		const altText = form.get('alt') === null ? '' : String(form.get('alt')).trim();
		const rainRadiusText = form.get('rainRadius') === null ? '' : String(form.get('rainRadius')).trim();
		const maxCloudText = form.get('maxCloud') === null ? '' : String(form.get('maxCloud')).trim();
		const minRainProbText = form.get('minRainProb') === null ? '' : String(form.get('minRainProb')).trim();
		const rawThresholdField = form.get('threshold') ?? form.get('scoreThreshold');
		const thresholdText = rawThresholdField === null ? '' : String(rawThresholdField).trim();

		const values = {
			lat: latRaw,
			lon: lonRaw,
			maxAngle: maxAngleText,
			alt: altText,
			rainRadius: rainRadiusText,
			maxCloud: maxCloudText,
			minRainProb: minRainProbText,
			threshold: thresholdText,
		};
		const endpoint = String(form.get('endpoint') ?? '');
		if (!validPushEndpoint(endpoint, [url.origin, env.SITE_ORIGIN])) {
			return page(request, { user, values, vapidPublicKey, error: 'A valid push subscription is required.' }, 422);
		}
		const operation = String(form.get('operation') ?? 'subscribe');
		if (operation === 'status') {
			return json({ enabled: await hasRainbowSubscription(env.DB, endpoint) });
		}
		if (operation === 'unsubscribe') {
			await deleteRainbowSubscription(env.DB, endpoint);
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
				rawThreshold: thresholdText,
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
					scoreThreshold: tuning.thresholdValid ? tuning.scoreThreshold : undefined,
					advancedError: tuning.advancedError,
					vapidPublicKey,
					error: `Valid coordinates, timezone, forecast tuning settings, and subscription keys are required. ${tuning.error}`.trim(),
				}, 422);
			}
			const subData = {
				userId: user?.id ?? null,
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
				scoreThreshold: tuning.scoreThreshold,
			};
			if (operation === 'update') {
				const updated = await updateRainbowSubscription(env.DB, subData);
				if (!updated) {
					return new Response(null, { status: 404 });
				}
			} else {
				const saved = await saveRainbowSubscription(env.DB, {
					id: crypto.randomUUID(),
					...subData,
				});
				if (!saved) {
					return page(request, {
						user,
						values,
						coords: { latitude, longitude },
						maxAngle: tuning.maxAngle,
						altitudeM: tuning.altitudeM,
						rainRadiusMi: tuning.rainRadiusMi,
						maxSunCloudPct: tuning.maxSunCloudPct,
						minRainProbPct: tuning.minRainProbPct,
						scoreThreshold: tuning.scoreThreshold,
						vapidPublicKey,
						error: 'Rainbow Hour notifications are currently at capacity. Try again later.',
					}, 429);
				}
			}
		}

		return redirect(rainbowHref(values));
	},
};
