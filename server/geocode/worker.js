import { html, render } from '../../shared/html.js';
import { layout } from '../../shared/templates/layout.js';
import { geoLocation } from '../../shared/templates/geo-location.js';
import { parseCoordinate, formatCoordinates } from '../../shared/geo-location.js';
import { paths } from '../../shared/routes.js';
import { reverseGeocode } from './service.js';
/** @import { RouteContext } from '../types.js' */

/**
 * @param {string | null} raw
 * @returns {number | undefined}
 */
function parsePrecision(raw) {
	if (raw === null || raw.trim() === '') { return undefined; }
	const value = Number(raw);
	return Number.isInteger(value) && value >= 0 && value <= 6 ? value : undefined;
}

/**
 * @param {string} rawLat
 * @param {string} rawLon
 * @param {string} [error]
 */
function lookupForm(rawLat, rawLon, error) {
	return html`<form method="get" action="${paths.geocode}" aria-label="Look up place name">
		${error && html`<p role="alert">${error}</p>`}
		<div>
			<label for="geocode-lat">Latitude</label>
			<input id="geocode-lat" name="lat" type="number" step="any" min="-90" max="90" required value="${rawLat}" />
		</div>
		<div>
			<label for="geocode-lon">Longitude</label>
			<input id="geocode-lon" name="lon" type="number" step="any" min="-180" max="180" required value="${rawLon}" />
		</div>
		<button type="submit" class="btn">Look up location</button>
	</form>`;
}

/** Per-route handlers for reverse geocoding. */
export const geocodeHandlers = {
	/** @param {RouteContext} context */
	async geocode({ request, env, ctx, url }) {
		const isFragment = request.headers.get('X-Fragment') === 'true';
		const rawLat = url.searchParams.get('lat') ?? url.searchParams.get('latitude') ?? '';
		const rawLon = url.searchParams.get('lon') ?? url.searchParams.get('longitude') ?? '';
		const precision = parsePrecision(url.searchParams.get('precision'));
		const latitude = parseCoordinate(rawLat, 90);
		const longitude = parseCoordinate(rawLon, 180);

		if (latitude === null || longitude === null) {
			const message = 'Enter latitude within ±90 and longitude within ±180.';
			const body = isFragment
				? html`<p role="alert">${message}</p>`
				: layout({
					title: 'Reverse Geocode',
					path: paths.geocode,
					description: 'Look up a place name for latitude and longitude coordinates.',
					body: html`<article><h1>Reverse Geocode</h1>${lookupForm(rawLat, rawLon, message)}</article>`,
				});
			return new Response(render(body), {
				status: 422,
				headers: {
					'Content-Type': 'text/html;charset=utf-8',
					'Cache-Control': 'no-store',
				},
			});
		}

		const result = await reverseGeocode({ latitude, longitude }, { env, ctx, origin: url.origin });
		const element = geoLocation({
			latitude,
			longitude,
			label: result.label,
			resolved: result.resolved,
			endpoint: paths.geocode,
			precision,
		});
		const body = isFragment
			? element
			: layout({
				title: result.label ? `Location: ${result.label}` : 'Location',
				path: paths.geocode,
				description: 'Reverse-geocoded place name for latitude and longitude coordinates.',
				head: html`<link rel="stylesheet" href="${paths.geoLocation}styles.css" />`,
				body: html`<article>
					<h1>Location</h1>
					<p>${element}</p>
					<p>Coordinates: ${formatCoordinates(latitude, longitude, precision)}</p>
					${lookupForm(String(latitude), String(longitude))}
					<p>Place names © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</p>
				</article>`,
			});

		return new Response(render(body), {
			status: 200,
			headers: {
				'Content-Type': 'text/html;charset=utf-8',
				'Cache-Control': result.resolved
					? 'public, max-age=86400, stale-while-revalidate=604800'
					: 'no-store',
			},
		});
	},
};
