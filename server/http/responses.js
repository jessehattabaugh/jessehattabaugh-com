import { render } from '../../shared/html.js';
/** @import { Raw } from '../../shared/html.js' */

/** Render either the full page or bare fragment based on the X-Fragment header.
 * @param {Request} request
 * @param {() => Raw} full
 * @param {() => Raw} fragment
 * @param {{ status?: number, headers?: Record<string, string> }} [options]
 */
export function htmlResponse(request, full, fragment, { status = 200, headers = {} } = {}) {
	const body = request.headers.get('X-Fragment') === 'true' ? fragment() : full();
	return new Response(render(body), {
		status,
		headers: { 'Content-Type': 'text/html;charset=utf-8', Vary: 'X-Fragment', ...headers },
	});
}

/** @param {unknown} data @param {number} [status] @param {Record<string, string>} [headers] */
export function json(data, status = 200, headers = {}) {
	return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

/** @param {string} href @param {Record<string, string>} [headers] @param {number} [status] */
export function redirect(href, headers = {}, status = 303) {
	return new Response(null, { status, headers: { Location: href, ...headers } });
}

