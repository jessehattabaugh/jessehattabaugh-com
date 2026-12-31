import { handleCrunchTime } from './apps/crunch-time/worker.js';
import { render } from '../shared/html.js';
import { error as errorPage } from '../shared/templates/error.js';
import { dynamicRoutes, paths } from '../shared/routes.js';
import { Hono } from 'hono';
import { authHandlers } from './auth/worker.js';
import { messagesHandlers } from './apps/messages/worker.js';
import { rainbowHandlers } from './apps/rainbow-hour/worker.js';
import { geocodeHandlers } from './geocode/worker.js';
import { handleLightsfinder } from './apps/lightsfinder/worker.js';
import { rainbowWakeCron } from './apps/rainbow-hour/cron.js';
import { SECURITY_HEADERS } from '../shared/security-headers.js';
import { isSameOriginRequest, RequestBodyError, ServiceError } from './http/request.js';
import { addAnalytics, handleAnalytics } from './analytics/worker.js';
import { createRequestEnv, attachBookmarkCookie } from './db/session.js';
import { logError } from './log.js';

const securityHeaderEntries = Object.entries(SECURITY_HEADERS);

/** Requests normalized from HEAD to GET before dispatch so middleware can strip bodies and skip analytics.
 * @type {WeakSet<Request>} */
const headRequests = new WeakSet();

/** Apply cache, preview, security, and HEAD semantics once to every Worker response.
 * @param {Response} response @param {import('./types.js').Env} env
 * @param {{ head?: boolean, noStore?: boolean }} [options] */
function finalize(response, env, { head = false, noStore = false } = {}) {
	const headers = new Headers(response.headers);
	if (noStore && !headers.has('Cache-Control')) { headers.set('Cache-Control', 'no-store'); }
	if (env.PREVIEW_BRANCH && env.PREVIEW_DB_NAME) {
		headers.set('X-Preview-Branch', env.PREVIEW_BRANCH);
		headers.set('X-Preview-Database', env.PREVIEW_DB_NAME);
	}
	for (const [name, value] of securityHeaderEntries) { headers.set(name, value); }
	if (head && response.body) { response.body.cancel().catch(() => { return undefined; }); }
	return new Response(head ? null : response.body, { status: response.status, headers });
}

/** @param {number} status @param {Record<string, string>} [headers] */
function failure(status, headers = {}) {
	return new Response(render(errorPage()), { status, headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}

/** @param {unknown} error @param {import('./types.js').Env} env @param {Request} [request] @param {URL} [url] */
function errorResponse(error, env, request, url) {
	const status = error instanceof RequestBodyError ? error.status : 500;
	logError(error, {
		code: error instanceof ServiceError ? error.code : undefined,
		status,
		method: request?.method,
		path: url?.pathname,
		branch: env.PREVIEW_BRANCH,
	});
	/** @type {Record<string, string>} */
	const diagnostics = env.PREVIEW_BRANCH && error instanceof ServiceError ? { 'X-Preview-Service-Error': error.code } : {};
	return failure(status, diagnostics);
}

/** Bind each catalog route directly to its handler. Hono owns path and method dispatch.
 * @type {Record<string, (context: import('./types.js').RouteContext) => Promise<Response>>} */
const routeHandlers = {
	...authHandlers,
	...messagesHandlers,
	...rainbowHandlers,
	...geocodeHandlers,
	lightsfinder: handleLightsfinder,
	crunch: handleCrunchTime,
	analytics: handleAnalytics,
};

/** @param {Request} request @param {import('./types.js').Env} env @param {URL} url */
async function assets(request, env, url) {
	const response = await env.ASSETS.fetch(request);
	if (response.status !== 404) { return response; }
	if (response.body) { response.body.cancel().catch(() => { return undefined; }); }
	const fallback = await env.ASSETS.fetch(new URL('/404.html', url));
	return new Response(fallback.body, { status: 404, headers: fallback.headers });
}

/** Clear first so Hono stores the response directly instead of cloning it and re-copying stripped headers.
 * @param {import('hono').Context} context @param {Response} response */
function replaceResponse(context, response) {
	context.res = undefined;
	context.res = response;
}

/** @type {Hono<{ Bindings: import('./types.js').Env; Variables: { execution: ExecutionContext; url: URL; noStore?: boolean } }>} */
const router = new Hono();
router.use('*', async (context, next) => {
	const request = context.req.raw;
	const head = headRequests.has(request);
	const url = new URL(request.url);
	const execution = /** @type {ExecutionContext} */ (context.executionCtx);
	context.set('execution', execution);
	context.set('url', url);
	try {
		await next();
	} catch (error) {
		replaceResponse(context, errorResponse(error, context.env, request, url));
	}
	const current = context.res;
	const decorated = head ? current : addAnalytics(request, current, context.env, execution, url);
	replaceResponse(context, finalize(decorated, context.env, {
		head,
		noStore: context.get('noStore') === true,
	}));
});
// Keep the existing standard error page even for exceptions caught inside Hono.
router.onError((error, context) => { return errorResponse(error, context.env, context.req.raw, context.get('url')); });

const PUBLIC_GET_APP_ROUTES = new Set(['messages', 'messagePost', 'rainbow', 'lightsfinder', 'crunch']);

for (const route of dynamicRoutes) {
	const methods = route.methods ?? ['GET'];
	const allowed = methods.includes('GET') ? [...methods, 'HEAD'] : methods;
	if (route.redirect) {
		const destination = paths[route.redirect];
		if (!destination) { throw new Error(`Unknown redirect: ${route.redirect}`); }
		router.on(methods, route.path, () => {
			return new Response(null, { status: 301, headers: { Location: destination } });
		});
	} else {
		const handle = routeHandlers[route.name];
		if (!handle) { throw new Error(`Missing handler: ${route.name}`); }
		router.on(methods, route.path, async (context) => {
			const request = context.req.raw;
			const url = context.get('url');
			if (request.method !== 'GET' && !isSameOriginRequest(request, url)) {
				context.set('noStore', true);
				return failure(403);
			}
			const hasSession = Boolean(request.headers.get('Cookie')?.includes('__Host-msgsession='));
			const isPublicGetPage = request.method === 'GET' && !hasSession && PUBLIC_GET_APP_ROUTES.has(route.name);
			context.set('noStore', !isPublicGetPage);
			const { env: requestEnv, session } = createRequestEnv(request, context.env);
			const response = attachBookmarkCookie(
				await handle({ request, env: requestEnv, ctx: context.get('execution'), url }),
				request,
				session,
			);
			if (isPublicGetPage && !response.headers.has('Cache-Control') && !response.headers.has('Set-Cookie') && response.status >= 200 && response.status < 300) {
				const headers = new Headers(response.headers);
				headers.set('Cache-Control', 'no-cache');
				return new Response(response.body, { status: response.status, headers });
			}
			if (isPublicGetPage && !response.headers.has('Cache-Control')) {
				context.set('noStore', true);
			}
			return response;
		});
	}
	router.all(route.path, () => { return failure(405, { Allow: allowed.join(', ') }); });
	if (route.path !== '/' && route.path.endsWith('/')) {
		router.all(route.path.slice(0, -1), (context) => {
			const url = context.get('url');
			return new Response(null, { status: 308, headers: { Location: `${url.origin}${route.path}${url.search}` } });
		});
	}
}
router.notFound((context) => { return assets(context.req.raw, context.env, context.get('url')); });

/** @type {ExportedHandler<import('./types.js').Env>} */
export default {
	async fetch(request, env, ctx) {
		const head = request.method === 'HEAD';
		try {
			// Hono executes GET routes for HEAD; normalize before dispatch so every
			// feature sees the same method, then remove the response body once in middleware.
			const routeRequest = head ? new Request(request, { method: 'GET' }) : request;
			if (head) { headRequests.add(routeRequest); }
			const response = await router.fetch(routeRequest, env, ctx);
			return response;
		} catch (error) {
			logError(error, { method: request.method, url: request.url, branch: env.PREVIEW_BRANCH });
			return finalize(failure(500), env, { head });
		}
	},
	async scheduled(controller, env, ctx) {
		ctx.waitUntil(rainbowWakeCron(env).catch((error) => {
			logError(error, { cron: controller.cron, handler: 'rainbowWakeCron' });
		}));
	},
};
