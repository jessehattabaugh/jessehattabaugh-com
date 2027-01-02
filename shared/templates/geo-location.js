import { html, render } from '../html.js';
import { paths } from '../routes.js';
import { parseCoordinate, formatCoordinates } from '../geo-location.js';

const pinIcon = html`<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><use href="${paths.geoLocation}icons.svg#pin" /></svg>`;

/**
 * Render a server-side `<geo-location>` wrapping a semantic `<data>` coordinate fallback.
 * @param {object} options
 * @param {number} options.latitude
 * @param {number} options.longitude
 * @param {string | null} [options.label]
 * @param {boolean} [options.resolved]
 * @param {string} [options.endpoint]
 * @param {number} [options.precision]
 */
export function geoLocation({
	latitude,
	longitude,
	label = null,
	resolved = false,
	endpoint,
	precision,
}) {
	const lat = parseCoordinate(latitude, 90);
	const lon = parseCoordinate(longitude, 180);
	if (lat === null || lon === null) { return html``; }
	const validPrecision = typeof precision === 'number' && Number.isInteger(precision) && precision >= 0 && precision <= 6
		? precision
		: undefined;
	const coords = formatCoordinates(lat, lon, validPrecision);
	const value = `${lat},${lon}`;
	return html`<geo-location latitude="${String(lat)}" longitude="${String(lon)}"${endpoint ? html` endpoint="${endpoint}"` : html``}${validPrecision !== undefined ? html` precision="${String(validPrecision)}"` : html``}${resolved ? html` resolved` : html``}>${pinIcon}<data value="${value}" title="${coords}">${label || coords}</data></geo-location>`;
}

/**
 * Serialize a `<geo-location>` element directly as HTML.
 * @param {Parameters<typeof geoLocation>[0]} options
 * @returns {string}
 */
export function renderGeoLocation(options) {
	return render(geoLocation(options));
}
