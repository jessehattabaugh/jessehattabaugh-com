import { render } from '../../shared/html.js';
import { webCounter } from '../../shared/templates/web-counter.js';
import { paths } from '../../shared/routes.js';
import { error } from '../../shared/templates/error.js';
import { loginRedirect, sessionUser } from '../auth/service.js';
import { createPageRenderer } from '../http/responses.js';
import { analyticsFragment, analyticsPage } from '../templates/analytics.js';
import { analyticsConfigured, readAnalytics, viewCount } from './data.js';
import { logError } from '../log.js';

const windowDays = 30;
const page = createPageRenderer(analyticsPage, analyticsFragment);

/**
 * Cache each page separately. A short failure cache limits repeat requests
 * during provider outages, and never substitutes zero for an unavailable count.
 * @param {URL} origin @param {string} pathname
 * @param {import('../types.js').Env} env @param {ExecutionContext} ctx
 */
async function publicCount(origin, pathname, env, ctx) {
	const siteTag = encodeURIComponent(env.WEB_COUNTER_SITE_TAG ?? '');
	const key = new Request(new URL(`/_cache/web-analytics/${siteTag}/${windowDays}/${encodeURIComponent(pathname)}`, origin));
	try {
		const cached = await caches.default.match(key);
		if (cached) { return /** @type {number | null} */ (await cached.json()); }
	} catch (error) { logError(error, { component: 'analytics', operation: 'cacheRead' }); }

	let views = null;
	try { views = viewCount(await readAnalytics(env, windowDays, false, pathname)); }
	catch (error) { logError(error, { component: 'analytics', operation: 'publicRead' }); }

	ctx.waitUntil(caches.default.put(key, Response.json(views, {
		headers: { 'Cache-Control': `public, max-age=${views === null ? 30 : 300}` },
	})).catch((error) => { logError(error, { component: 'analytics', operation: 'cacheWrite' }); }));
	return views;
}

/**
 * Stream the public count into the shared footer. Cloudflare's proxy injects the
 * beacon automatically; counts are cached per edge location for 5 minutes.
 * @param {Request} request @param {Response} response
 * @param {import('../types.js').Env} env @param {ExecutionContext} ctx
 * @param {URL} [url]
 */
export function addAnalytics(request, response, env, ctx, url) {
	if (!analyticsConfigured(env) || request.method !== 'GET'
		|| response.status !== 200 || !response.headers.get('Content-Type')?.startsWith('text/html') || !response.body) { return response; }

	const requestUrl = url ?? new URL(request.url);
	const origin = env.SITE_ORIGIN ? new URL(env.SITE_ORIGIN) : null;
	if (!origin || (requestUrl.origin !== origin.origin && requestUrl.origin !== `${origin.protocol}//www.${origin.host}`)) { return response; }

	const counterHandler = {
		/** @param {Element} element */
		async element(element) {
			const count = await publicCount(origin, requestUrl.pathname, env, ctx);
			if (count !== null) { element.replace(render(webCounter(count, element.getAttribute('leading-zeros'))), { html: true }); }
		},
	};
	const transformed = new HTMLRewriter()
		.on('body > footer web-counter', counterHandler)
		.on('aside[data-sidebar] > footer web-counter', counterHandler)
		.transform(response);
	// Validators for the source asset do not describe the decorated document.
	transformed.headers.delete('ETag');
	transformed.headers.delete('Last-Modified');
	return transformed;
}

/** @param {Pick<import('../types.js').RouteContext, 'request' | 'env' | 'url'>} context */
export async function handleAnalytics({ request, env, url }) {
	const headers = { 'X-Robots-Tag': 'noindex' };
	const user = await sessionUser(request, env);
	if (!user) { return loginRedirect(paths.analytics); }
	if (!user.is_owner) {
		return new Response(render(error({ message: 'Only the site owner can view visitor analytics.' })), {
			status: 403,
			headers: { 'Content-Type': 'text/html;charset=utf-8', Vary: 'X-Fragment', ...headers },
		});
	}
	const days = url.searchParams.get('days') === '7' ? 7 : windowDays;
	if (!analyticsConfigured(env)) {
		return page(request, { days, notice: 'Cloudflare Web Analytics is unavailable in this environment.' }, 200, headers);
	}
	try {
		const report = await readAnalytics(env, days, true);
		return page(request, { days, report, views: viewCount(report) }, 200, headers);
	} catch (err) {
		logError(err, { component: 'analytics', operation: 'ownerRead' });
		return page(request, { days, notice: 'Cloudflare Web Analytics could not be loaded. Try again shortly.' }, 503, headers);
	}
}
