import { html, render } from '../../../shared/html.js';
import { paths } from '../../../shared/routes.js';
import { loginRedirect, sessionUser } from '../../auth/service.js';
import { readForm, RequestBodyError } from '../../http/request.js';
import { createPageRenderer, redirect } from '../../http/responses.js';
import {
	listLights, getLight, draftPhoto, savePhoto, getPhoto, publishLight,
	rateLight, reportLight, moderateLight, moderationQueue, awardStandings,
} from './data.js';
import { lightsfinder, lightsfinderFragment, lightsHref } from './templates.js';
import { upcomingHoliday, distance, normalize, holidayKey, validHoliday } from './model.js';
import { cleanPhoto } from './photos.js';
import { planCircuit } from './routing.js';
import { r2Key } from '../../media/r2.js';
import { logError } from '../../log.js';

/** @typedef {import('./templates.js').Filters} Filters */
/** @typedef {import('./templates.js').LightsData} LightsData */
/** @typedef {NonNullable<Awaited<ReturnType<typeof sessionUser>>>} Account */

const VIEWS = new Set(['explore', 'route', 'awards', 'share', 'moderation']);
const REQUIRED_PUBLISH_FIELDS = ['title', 'address', 'county', 'state', 'country'];
const NOTICES = {
	published: 'Your sighting is on the map. Thanks for sharing the glow!',
	rated: 'Your rating is saved. Rating again updates your vote.',
	reported: 'Report received. Three distinct reports quarantine a post; the owner reviews reports. Your own taken-down report takes effect immediately.',
	resolved: 'Report resolved.',
};

const page = createPageRenderer(lightsfinder, lightsfinderFragment);

/** @param {URLSearchParams | Record<string, string>} source @param {string} name @param {number} fallback */
function numeric(source, name, fallback) {
	const raw = source instanceof URLSearchParams ? source.get(name) : source[name];
	return raw === null || raw === undefined || raw === '' ? fallback : Number(raw);
}

/** @param {string} value */
function validDate(value) {
	return /^\d{4}-\d{2}-\d{2}$/.test(value)
		&& Number.isFinite(Date.parse(value))
		&& new Date(value).toISOString().slice(0, 10) === value;
}

/** @param {string} origin @param {string} id */
function photoCacheKey(origin, id) {
	return new Request(new URL(`/_cache/lightsfinder/photo/${encodeURIComponent(id)}`, origin));
}

/** @param {URLSearchParams} q @param {ReturnType<typeof upcomingHoliday>} upcoming @returns {Filters} */
function parseFilters(q, upcoming) {
	const scope = q.get('scope');
	return {
		holiday: holidayKey(q.get('holiday') ?? upcoming.id, q.get('customHoliday') ?? ''),
		season: numeric(q, 'season', upcoming.date.getUTCFullYear()),
		lat: numeric(q, 'lat', 20),
		lon: numeric(q, 'lon', 0),
		radius: numeric(q, 'radius', 10),
		history: q.get('history') === '1',
		zoom: numeric(q, 'zoom', q.has('lat') && q.has('lon') ? 12 : 3),
		view: q.get('view') ?? 'explore',
		scope: scope === 'state' || scope === 'country' ? scope : 'county',
		region: normalize(q.get('region') ?? ''),
		countryRegion: normalize(q.get('countryRegion') ?? ''),
		stateRegion: normalize(q.get('stateRegion') ?? ''),
	};
}

/** @param {Filters} filters @param {number} currentYear */
function validFilters(filters, currentYear) {
	const regionsValid = [filters.region, filters.countryRegion, filters.stateRegion]
		.every((value) => { return value.length <= 100; });
	return validHoliday(filters.holiday)
		&& Number.isInteger(filters.season)
		&& filters.season >= 2000
		&& filters.season <= currentYear + 1
		&& Number.isFinite(filters.lat)
		&& Math.abs(filters.lat) <= 85
		&& Number.isFinite(filters.lon)
		&& Math.abs(filters.lon) <= 180
		&& Number.isFinite(filters.radius)
		&& filters.radius >= 1
		&& filters.radius <= 100
		&& Number.isInteger(filters.zoom)
		&& filters.zoom >= 3
		&& filters.zoom <= 16
		&& regionsValid
		&& VIEWS.has(filters.view);
}

/** @param {Record<string, string>} v @param {number} lat @param {number} lon @param {number} season @param {string} today @param {number} currentYear */
function validPublishValues(v, lat, lon, season, today, currentYear) {
	const hasRequired = REQUIRED_PUBLISH_FIELDS.every((key) => {
		const trimmed = v[key]?.trim() ?? '';
		const max = key === 'address' ? 200 : 100;
		return trimmed.length > 0 && trimmed.length <= max;
	});
	const descriptionOk = (v.description?.length ?? 0) <= 1000;
	const coordsOk = Boolean(v.lat?.trim() && v.lon?.trim())
		&& Number.isFinite(lat) && Math.abs(lat) <= 85
		&& Number.isFinite(lon) && Math.abs(lon) <= 180;
	const observedYear = Number(v.observed.slice(0, 4));
	const seasonOk = Number.isInteger(season) && season >= 2000 && season <= currentYear + 1 && (season <= currentYear || v.holiday === 'newyear');
	const holidayOk = validHoliday(v.holiday) && v.holiday !== 'other';
	const datesOk = validDate(v.observed)
		&& validDate(v.ends)
		&& v.observed <= today
		&& (observedYear === season || (season === currentYear + 1 && v.holiday === 'newyear' && observedYear === currentYear))
		&& v.ends >= v.observed
		&& Date.parse(v.ends) - Date.parse(v.observed) <= 366 * 86400000;
	return hasRequired && descriptionOk && coordsOk && seasonOk && holidayOk && datesOk && v.consent === 'yes';
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {ExecutionContext} ctx @param {URL} url */
async function servePhoto(request, env, ctx, url) {
	const photoId = url.searchParams.get('photo') ?? '';
	const key = photoId ? photoCacheKey(url.origin, photoId) : null;
	if (key) {
		const cached = await caches.default.match(key);
		if (cached) { return cached; }
	}
	const account = await sessionUser(request, env);
	const user = account?.email_verified ? account : null;
	const photo = await getPhoto(env.DB, photoId, user?.id ?? null, !!user?.is_owner);
	if (!photo) {
		return new Response(render(html`<p>Photo not found.</p>`), {
			status: 404,
			headers: { 'Content-Type': 'text/html;charset=utf-8' },
		});
	}
	if (photo.r2_key) {
		const object = await env.MEDIA_BUCKET.get(photo.r2_key);
		if (!object) {
			return new Response(render(html`<p>Photo not found.</p>`), {
				status: 404,
				headers: { 'Content-Type': 'text/html;charset=utf-8' },
			});
		}
		const cacheControl = photo.is_public ? 'public, max-age=3600' : 'private, no-store';
		if (request.headers.get('If-None-Match') === object.httpEtag) {
			await object.body?.cancel();
			return new Response(null, { status: 304, headers: { ETag: object.httpEtag, 'Cache-Control': cacheControl } });
		}
		const headers = {
			'Content-Type': photo.mime,
			'Content-Disposition': 'inline',
			'Content-Length': String(object.size),
			ETag: object.httpEtag,
			'Cache-Control': cacheControl,
		};
		if (photo.is_public && key) {
			const [clientBody, cacheBody] = object.body.tee();
			ctx.waitUntil(caches.default.put(key, new Response(cacheBody, { status: 200, headers })).catch((error) => {
				logError(error, { app: 'lightsfinder', operation: 'photoCacheWrite', photoId });
			}));
			return new Response(clientBody, { headers });
		}
		return new Response(object.body, { headers });
	}
	const bytes = photo.image instanceof ArrayBuffer ? photo.image : new Uint8Array(photo.image);
	if (photo.is_public) {
		const headers = { 'Content-Type': photo.mime, 'Content-Disposition': 'inline', 'Cache-Control': 'public, max-age=3600' };
		if (key) {
			ctx.waitUntil(caches.default.put(key, new Response(bytes, { headers })).catch((error) => {
				logError(error, { app: 'lightsfinder', operation: 'photoCacheWrite', photoId });
			}));
		}
		return new Response(bytes, { headers });
	}
	return new Response(bytes, {
		headers: { 'Content-Type': photo.mime, 'Content-Disposition': 'inline', 'Cache-Control': 'private, no-store' },
	});
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {ExecutionContext} ctx @param {FormData} form @param {Record<string, string>} rawValues @param {Filters} filters @param {Account} user @param {LightsData} base @param {string} today @param {number} currentYear */
async function handlePublish(request, env, ctx, form, rawValues, filters, user, base, today, currentYear) {
	const shareFilters = { ...filters, view: 'share' };
	/** @type {Record<string, string>} */
	const values = { ...rawValues, holiday: holidayKey(rawValues.holiday ?? '', rawValues.customHoliday ?? '') };
	let hasPhoto = false;
	const file = form.get('photo');
	if (file && typeof file !== 'string' && file.size) {
		const photo = cleanPhoto(await file.arrayBuffer());
		if (!photo) {
			return page(request, { ...base, filters: shareFilters, values, error: 'Choose a genuine JPEG, PNG, or WebP photo up to 750 KB.' }, 422);
		}
		const photoId = crypto.randomUUID();
		const storageKey = r2Key(env, 'lightsfinder', 'photos', photoId);
		await env.MEDIA_BUCKET.put(storageKey, photo.image, {
			httpMetadata: { contentType: photo.mime },
		});
		const saved = await savePhoto(env.DB, photoId, user.id, photo.mime, storageKey);
		if (saved.expiredR2Keys.length > 0) {
			ctx.waitUntil(Promise.all(saved.expiredR2Keys.map((expiredKey) => {
				return env.MEDIA_BUCKET.delete(expiredKey).catch((error) => {
					logError(error, { app: 'lightsfinder', operation: 'deleteExpiredDraftPhoto', key: expiredKey });
				});
			})));
		}
		if (!saved.id) {
			await env.MEDIA_BUCKET.delete(storageKey).catch((error) => {
				logError(error, { app: 'lightsfinder', operation: 'deleteRejectedPhoto', key: storageKey });
			});
			return page(request, { ...base, filters: shareFilters, values, error: 'Daily photo limit reached. Try again tomorrow.' }, 429);
		}
		values.photoId = saved.id;
		hasPhoto = true;
	}
	const photo = hasPhoto || (values.photoId ? Boolean(await draftPhoto(env.DB, values.photoId, user.id)) : false);
	const lat = Number(values.lat), lon = Number(values.lon), season = Number(values.season);
	if (!validPublishValues(values, lat, lon, season, today, currentYear) || !photo) {
		return page(request, {
			...base,
			filters: shareFilters,
			values,
			error: 'Complete every required field and consent. Choose a location on the map or use your browser location, dates in the selected season, and an end date within one year of the sighting. A photo is required.',
		}, 422);
	}
	const id = crypto.randomUUID();
	const post = {
		id,
		'user_id': user.id,
		'photo_id': values.photoId,
		title: values.title.trim(),
		description: values.description?.trim() ?? '',
		address: values.address.trim(),
		'address_key': [values.address, values.county, values.state, values.country].map(normalize).join('|'),
		county: normalize(values.county),
		state: normalize(values.state),
		country: normalize(values.country),
		lat,
		lon,
		holiday: values.holiday,
		season,
		observed: values.observed,
		ends: values.ends,
	};
	if (!(await publishLight(env.DB, post))) {
		return page(request, {
			...base,
			filters: shareFilters,
			values,
			error: 'Daily limit reached, or this photo has already been published. You can share up to 10 sightings a day.',
		}, 409);
	}
	return redirect(lightsHref({ ...filters, holiday: post.holiday, season, lat, lon, view: 'explore' }, { post: id, notice: 'published' }));
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {ExecutionContext} ctx @param {URL} url @param {Filters} filters @param {Account | null} user @param {LightsData} base @param {string} today @param {number} currentYear */
async function handlePost(request, env, ctx, url, filters, user, base, today, currentYear) {
	if (!user) { return loginRedirect(paths.lightsfinder); }
	let form;
	try {
		form = await readForm(request, { maxBytes: 850_000 });
	} catch (error) {
		if (!(error instanceof RequestBodyError)) { throw error; }
		return page(request, {
			...base,
			error: 'The upload was too large or unreadable. Choose a supported photo up to 750 KB.',
		}, error.status);
	}
	const values = Object.fromEntries(
		[...form]
			.filter(([, value]) => { return typeof value === 'string'; })
			.map(([key, value]) => { return [key, String(value)]; }),
	);
	if (values.action === 'publish') {
		return handlePublish(request, env, ctx, form, values, filters, user, base, today, currentYear);
	}
	const post = values.id ? await getLight(env.DB, values.id) : null;
	if (!post || (post.status === 'hidden' && !user.is_owner)) {
		return page(request, { ...base, values, error: 'That sighting is no longer available.' }, 404);
	}
	if (values.action === 'rate') {
		const score = Number(values.score);
		if (!Number.isInteger(score) || score < 1 || score > 5) {
			return page(request, { ...base, values, selected: post, error: 'Choose a rating from 1 to 5.' }, 422);
		}
		const result = await rateLight(env.DB, post.id, user.id, score);
		if (!result.meta.changes) {
			return page(request, { ...base, values, selected: post, error: 'You can rate other people’s current displays. This sighting cannot be rated.' }, 409);
		}
		return redirect(lightsHref(filters, { post: post.id, notice: 'rated' }));
	}
	if (values.action === 'report') {
		if (values.reason !== 'spam' && values.reason !== 'gone') {
			return page(request, { ...base, values, selected: post, error: 'Choose a report reason.' }, 422);
		}
		await reportLight(env.DB, post.id, user.id, values.reason);
		if (values.reason === 'spam') {
			ctx.waitUntil(caches.default.delete(photoCacheKey(url.origin, post.photo_id)).catch(() => { return undefined; }));
		}
		return redirect(lightsHref(filters, { post: post.id, notice: 'reported' }));
	}
	if (values.action === 'moderate') {
		if (!user.is_owner) {
			return page(request, { ...base, values, error: 'Only the site owner can moderate reports.' }, 403);
		}
		if (!['active', 'gone', 'hidden'].includes(values.status)) {
			return page(request, { ...base, values, queue: await moderationQueue(env.DB), error: 'Choose a moderation decision.' }, 422);
		}
		await moderateLight(env.DB, post.id, /** @type {'active' | 'gone' | 'hidden'} */ (values.status));
		if (values.status === 'hidden') {
			ctx.waitUntil(caches.default.delete(photoCacheKey(url.origin, post.photo_id)).catch(() => { return undefined; }));
		}
		return redirect(lightsHref(filters, { view: 'moderation', notice: 'resolved' }));
	}
	return page(request, { ...base, values, error: 'Choose a supported action.' }, 422);
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {URLSearchParams} q @param {Filters} filters @param {LightsData} base @param {string} today */
async function handleRoutePlan(request, env, q, filters, base, today) {
	const km = numeric(q, 'km', 20);
	const minutes = numeric(q, 'minutes', 45);
	const preference = q.get('preference') ?? 'most';
	const values = Object.fromEntries(q);
	if (!Number.isFinite(km) || km < 1 || km > 100 || !Number.isFinite(minutes) || minutes < 5 || minutes > 240 || !['most', 'best'].includes(preference)) {
		return page(request, { ...base, values, error: 'Choose 1–100 km and 5–240 minutes for your drive.' }, 422);
	}
	// Expand candidates to the circuit budget, rather than restricting to the default viewport radius.
	const candidates = (await listLights(env.DB, { ...filters, history: false, radius: km / 2 }))
		.filter((post) => { return post.status === 'active' && post.ends >= today && post.observed <= today; });
	try {
		const planned = await planCircuit(candidates, filters, {
			km,
			minutes,
			preference,
			base: env.OSRM_URL ?? 'https://router.project-osrm.org/',
		}) ?? undefined;
		const routeMessage = planned ? undefined : 'No current lights fit this driving budget. Try a larger distance, more time, or a different starting point.';
		const posts = planned ? planned.posts : candidates.slice(0, 500).filter((post) => { return distance(filters, post) <= filters.radius; });
		return page(request, { ...base, values, circuit: planned, routeMessage, posts });
	} catch (error) {
		logError(error, { app: 'lightsfinder', operation: 'routePlan' });
		return page(request, {
			...base,
			values,
			error: 'Driving directions are temporarily unavailable or these locations cannot be reached by road. Your settings are saved; try again later.',
		}, 503);
	}
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {URLSearchParams} q @param {Filters} filters @param {Account | null} user @param {LightsData} base @param {string} today @param {number} currentYear */
async function handleExplore(request, env, q, filters, user, base, today, currentYear) {
	const [results, selected] = await Promise.all([
		listLights(env.DB, filters),
		q.has('post') ? getLight(env.DB, q.get('post') ?? '') : Promise.resolve(null),
	]);
	const truncated = results.length > 500;
	const currentAddresses = new Set(
		results
			.filter((post) => { return post.season === filters.season; })
			.map((post) => { return post.address_key; }),
	);
	const historicalAddresses = new Set();
	const posts = results.slice(0, 500).filter((post) => {
		if (distance(filters, post) > filters.radius) { return false; }
		if (post.season === filters.season && filters.season < currentYear) { return true; }
		if (post.season === filters.season) { return post.status === 'active' && post.ends >= today && post.observed <= today; }
		if (currentAddresses.has(post.address_key) || historicalAddresses.has(post.address_key)) { return false; }
		historicalAddresses.add(post.address_key);
		return true;
	});
	if (!q.has('post')) {
		return page(request, { ...base, posts, truncated });
	}
	if (!selected || (selected.status === 'hidden' && !user?.is_owner)) {
		return page(request, { ...base, posts, truncated, error: 'That sighting is no longer available.' }, 404);
	}
	if (!posts.some((post) => { return post.id === selected.id; })) {
		posts.unshift(selected);
	}
	return page(request, { ...base, posts, truncated, selected });
}

/** @param {import('../../types.js').RouteContext} context */
export async function handleLightsfinder({ request, env, ctx, url }) {
	const q = url.searchParams;
	if (q.has('photo') && request.method === 'GET') {
		return servePhoto(request, env, ctx, url);
	}
	const now = new Date();
	const today = now.toISOString().slice(0, 10);
	const currentYear = now.getUTCFullYear();
	const upcoming = upcomingHoliday(now);
	const account = await sessionUser(request, env);
	const user = account?.email_verified ? account : null;
	const filters = parseFilters(q, upcoming);
	/** @type {LightsData} */
	const base = { filters, posts: [], user, account, today };

	if (!validFilters(filters, currentYear)) {
		// Keep raw input visible while ensuring invalid numbers cannot render broken map URLs.
		const safeFilters = {
			...filters,
			holiday: upcoming.id,
			season: upcoming.date.getUTCFullYear(),
			lat: 20,
			lon: 0,
			radius: 10,
			zoom: 3,
			view: 'explore',
		};
		return page(request, {
			...base,
			filters: safeFilters,
			values: Object.fromEntries(q),
			error: 'Choose a valid holiday, season, location, and radius (1–100 km).',
		}, 422);
	}
	if (request.method === 'POST') {
		return handlePost(request, env, ctx, url, filters, user, base, today, currentYear);
	}

	const notice = NOTICES[/** @type {keyof typeof NOTICES} */ (q.get('notice') ?? '')];
	const viewBase = { ...base, notice };
	if (filters.view === 'moderation') {
		if (!user) { return loginRedirect(paths.lightsfinder); }
		if (!user.is_owner) {
			return page(request, { ...viewBase, error: 'Only the site owner can review reports.' }, 403);
		}
		return page(request, { ...viewBase, queue: await moderationQueue(env.DB) });
	}
	if (filters.view === 'awards') {
		if (!filters.region) { return page(request, viewBase); }
		if (filters.scope !== 'country' && (!filters.countryRegion || (filters.scope === 'county' && !filters.stateRegion))) {
			return page(request, { ...viewBase, error: 'For state awards, enter its country. For county awards, enter its state and country.' }, 422);
		}
		const standings = await awardStandings(
			env.DB,
			filters.holiday,
			filters.season,
			filters.scope,
			filters.region,
			filters.countryRegion,
			filters.stateRegion,
		);
		return page(request, { ...viewBase, standings });
	}
	if (filters.view === 'route' && q.get('plan') === '1') {
		return handleRoutePlan(request, env, q, filters, viewBase, today);
	}
	if (filters.view === 'share') {
		return page(request, viewBase);
	}
	return handleExplore(request, env, q, filters, user, viewBase, today, currentYear);
}
