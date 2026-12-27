/** Shared POST handler for `<post-like>` toggle forms across apps. */
import { render } from '../../shared/html.js';
import { loginRedirect, sessionUser } from '../auth/service.js';
import { readForm } from '../http/request.js';
import { redirect } from '../http/responses.js';
/** @import { D1Database } from '@cloudflare/workers-types' */
/** @import { Raw } from '../../shared/html.js' */
/** @import { Env } from '../types.js' */
/** @import { SessionUser } from '../auth/service.js' */

/**
 * Authorize, toggle a like, and respond with either a bare `<post-like>` fragment
 * (for `X-Fragment: true`) or a `303` redirect back to the app.
 * @param {{
 *   request: Request,
 *   env: Env,
 *   idField?: string,
 *   loginReturnTo: string,
 *   toggleLike: (db: D1Database, id: string, user: SessionUser, liked: boolean) => Promise<{ id: string, likeCount: number, liked: boolean } | null>,
 *   renderLike: (result: { id: string, likeCount: number, liked: boolean }, options: { returnTo: string, form: FormData }) => Raw,
 *   onNotFound: (user: SessionUser, form: FormData) => Promise<Response> | Response,
 *   redirectUrl: (result: { id: string, likeCount: number, liked: boolean }, options: { returnTo: string, form: FormData }) => string,
 * }} options
 * @returns {Promise<Response>}
 */
export async function handleLikeRequest({
	request,
	env,
	idField = 'messageId',
	loginReturnTo,
	toggleLike,
	renderLike,
	onNotFound,
	redirectUrl,
}) {
	const user = await sessionUser(request, env);
	if (!user) { return loginRedirect(loginReturnTo); }
	const form = await readForm(request);
	const targetId = String(form.get(idField) ?? '').trim();
	const liked = String(form.get('liked') ?? '') === '1';
	const returnTo = String(form.get('returnTo') ?? '');
	const result = targetId ? await toggleLike(env.DB, targetId, user, liked) : null;
	if (!result) {
		return onNotFound(user, form);
	}
	if (request.headers.get('X-Fragment') === 'true') {
		return new Response(render(renderLike(result, { returnTo, form })), {
			status: 200,
			headers: {
				'Content-Type': 'text/html;charset=utf-8',
				Vary: 'X-Fragment',
			},
		});
	}
	return redirect(redirectUrl(result, { returnTo, form }));
}
