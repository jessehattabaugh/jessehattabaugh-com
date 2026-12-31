/** Pure coordinate parsing, bucket keying, formatting, and Nominatim label helpers. */

/**
 * Parse a coordinate value and verify it lies within `[-maxAbs, maxAbs]`.
 * @param {unknown} raw
 * @param {number} maxAbs
 * @returns {number | null}
 */
export function parseCoordinate(raw, maxAbs) {
	if (raw === null || raw === undefined) { return null; }
	if (typeof raw === 'string' && raw.trim() === '') { return null; }
	if (typeof raw === 'boolean') { return null; }
	const value = Number(raw);
	if (!Number.isFinite(value) || Math.abs(value) > maxAbs) { return null; }
	return value === 0 ? 0 : value;
}

/**
 * Round a coordinate to 2 decimal places (~1.1 km bucket) and normalize `-0` to `0`.
 * @param {number} value
 * @returns {number}
 */
export function roundGeocodeCoord(value) {
	const rounded = Math.round(value * 100) / 100;
	return rounded === 0 ? 0 : rounded;
}

/**
 * Build a stable cache key for a coordinate pair rounded to ~1.1 km precision.
 * @param {number} latitude
 * @param {number} longitude
 * @returns {string}
 */
export function geocodeCoordKey(latitude, longitude) {
	return `${roundGeocodeCoord(latitude).toFixed(2)},${roundGeocodeCoord(longitude).toFixed(2)}`;
}

/**
 * Format a coordinate value to fixed precision or up to 4 decimals without trailing zeros.
 * @param {number} value
 * @param {number} [precision]
 * @returns {string}
 */
function formatSingleCoord(value, precision) {
	if (typeof precision === 'number' && Number.isInteger(precision) && precision >= 0 && precision <= 6) {
		const fixed = value.toFixed(precision);
		return Number(fixed) === 0 ? (0).toFixed(precision) : fixed;
	}
	const rounded = Math.round(value * 10_000) / 10_000;
	return String(rounded === 0 ? 0 : rounded);
}

/**
 * Format latitude and longitude as a human-readable degree string.
 * @param {number} latitude
 * @param {number} longitude
 * @param {number} [precision]
 * @returns {string}
 */
export function formatCoordinates(latitude, longitude, precision) {
	return `${formatSingleCoord(latitude, precision)}°, ${formatSingleCoord(longitude, precision)}°`;
}

/**
 * Return the first non-empty trimmed string among candidate values.
 * @param {Array<unknown>} candidates
 * @returns {string | null}
 */
function firstText(candidates) {
	for (const candidate of candidates) {
		if (typeof candidate === 'string') {
			const trimmed = candidate.trim();
			if (trimmed) { return trimmed; }
		}
	}
	return null;
}

/**
 * Extract a concise, privacy-friendly place name from a Nominatim reverse-geocode payload.
 * Returns `null` for error payloads (such as open ocean) or empty responses.
 * @param {unknown} payload
 * @returns {string | null}
 */
export function formatNominatimLabel(payload) {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) { return null; }
	const record = /** @type {Record<string, unknown>} */ (payload);
	if (record.error) { return null; }

	const rawAddress = record.address;
	if (rawAddress && typeof rawAddress === 'object' && !Array.isArray(rawAddress)) {
		const address = /** @type {Record<string, unknown>} */ (rawAddress);
		const locality = firstText([
			address.city,
			address.town,
			address.village,
			address.municipality,
			address.hamlet,
			address.suburb,
			address.neighbourhood,
			address.county,
			address['state_district'],
		]);
		const state = firstText([address.state, address.region, address.province]);
		const country = firstText([address.country]);
		const rawCode = typeof address['country_code'] === 'string' ? address['country_code'].trim().toLowerCase() : '';
		const rawIso = typeof address['ISO3166-2-lvl4'] === 'string' ? address['ISO3166-2-lvl4'].trim().toUpperCase() : '';
		const isoMatch = /^[A-Z]{2}-([A-Z0-9]{1,3})$/.exec(rawIso);
		const isoRegion = isoMatch ? isoMatch[1] : null;

		if (rawCode === 'us') {
			if (locality && (isoRegion || state)) { return `${locality}, ${isoRegion || state}`; }
			if (locality) { return `${locality}, US`; }
			if (state) { return `${state}, US`; }
			return 'United States';
		}

		if (locality && country && locality.toLowerCase() !== country.toLowerCase()) {
			return `${locality}, ${country}`;
		}
		if (state && country && state.toLowerCase() !== country.toLowerCase()) {
			return `${state}, ${country}`;
		}
		if (locality || state || country) {
			return locality || state || country;
		}
	}

	const name = firstText([record.name]);
	if (name) { return name; }

	const displayName = firstText([record['display_name']]);
	if (displayName) {
		const parts = displayName.split(',').map((part) => { return part.trim(); }).filter(Boolean);
		if (parts.length >= 2) { return `${parts[0]}, ${parts[1]}`; }
		if (parts.length === 1) { return parts[0]; }
	}

	return null;
}
