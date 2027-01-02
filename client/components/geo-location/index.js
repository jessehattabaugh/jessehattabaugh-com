/** Displays a reverse-geocoded place name for latitude/longitude coordinates with a coordinate fallback. */

const MAX_CACHE_ENTRIES = 200;
const ICONS_URL = new URL('./icons.svg', import.meta.url).href;

/** @type {Map<string, { label: string | null, resolved: boolean }>} */
const labelCache = new Map();
/** @type {Map<string, Promise<{ label: string | null, resolved: boolean }>>} */
const inflightRequests = new Map();

/**
 * Parse a coordinate value and verify it lies within `[-maxAbs, maxAbs]`.
 * @param {unknown} raw
 * @param {number} maxAbs
 * @returns {number | null}
 */
function parseCoordinate(raw, maxAbs) {
	if (raw === null || raw === undefined) { return null; }
	if (typeof raw === 'string' && raw.trim() === '') { return null; }
	if (typeof raw === 'boolean') { return null; }
	const value = Number(raw);
	if (!Number.isFinite(value) || Math.abs(value) > maxAbs) { return null; }
	return value === 0 ? 0 : value;
}

/**
 * Round a coordinate to 2 decimal places (~1.1 km) and normalize `-0` to `0`.
 * @param {number} value
 * @returns {number}
 */
function roundGeocodeCoord(value) {
	const rounded = Math.round(value * 100) / 100;
	return rounded === 0 ? 0 : rounded;
}

/**
 * @param {number} value
 * @param {number | null} precision
 * @returns {string}
 */
function formatSingleCoord(value, precision) {
	if (precision !== null && Number.isInteger(precision) && precision >= 0 && precision <= 6) {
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
 * @param {number | null} precision
 * @returns {string}
 */
function formatCoordinates(latitude, longitude, precision) {
	return `${formatSingleCoord(latitude, precision)}°, ${formatSingleCoord(longitude, precision)}°`;
}

/**
 * @param {string | null} raw
 * @returns {number | null}
 */
function parsePrecision(raw) {
	if (raw === null || raw.trim() === '') { return null; }
	const value = Number(raw);
	return Number.isInteger(value) && value >= 0 && value <= 6 ? value : null;
}

/**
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
 * @param {Record<string, unknown>} record
 * @returns {string | null}
 */
function formatNominatimPayload(record) {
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

/**
 * @param {Record<string, unknown>} record
 * @returns {string | null}
 */
function formatPhotonPayload(record) {
	if (!Array.isArray(record.features) || record.features.length === 0) { return null; }
	const [first] = record.features;
	if (!first || typeof first !== 'object' || Array.isArray(first)) { return null; }
	const props = /** @type {Record<string, unknown>} */ (first).properties;
	if (!props || typeof props !== 'object' || Array.isArray(props)) { return null; }
	const p = /** @type {Record<string, unknown>} */ (props);
	const locality = firstText([p.city, p.town, p.village, p.locality, p.county, p.name]);
	const state = firstText([p.state]);
	const country = firstText([p.country]);
	const code = typeof p.countrycode === 'string' ? p.countrycode.trim().toLowerCase() : '';
	if (code === 'us' && locality && state) { return `${locality}, ${state}`; }
	if (locality && country && locality.toLowerCase() !== country.toLowerCase()) { return `${locality}, ${country}`; }
	if (state && country && state.toLowerCase() !== country.toLowerCase()) { return `${state}, ${country}`; }
	return locality || state || country || null;
}

/**
 * Build a validated `http:` or `https:` lookup URL from an endpoint attribute.
 * Supports `{lat}`/`{lon}` placeholders or appends `lat`/`lon` query params.
 * @param {string} endpoint
 * @param {number} latitude
 * @param {number} longitude
 * @param {number | null} precision
 * @returns {URL | null}
 */
function buildLookupUrl(endpoint, latitude, longitude, precision) {
	const trimmed = endpoint.trim();
	if (!trimmed) { return null; }
	try {
		const hasTokens = trimmed.includes('{lat}') || trimmed.includes('{lon}');
		const raw = hasTokens
			? trimmed
				.replaceAll('{lat}', encodeURIComponent(String(latitude)))
				.replaceAll('{lon}', encodeURIComponent(String(longitude)))
			: trimmed;
		const url = new URL(raw, document.baseURI);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') { return null; }
		if (!hasTokens) {
			url.searchParams.set('lat', String(latitude));
			url.searchParams.set('lon', String(longitude));
			if (precision !== null) {
				url.searchParams.set('precision', String(precision));
			}
		}
		return url;
	} catch {
		return null;
	}
}

/**
 * @param {string} key
 * @param {{ label: string | null, resolved: boolean }} value
 */
function storeCache(key, value) {
	if (labelCache.has(key)) {
		labelCache.delete(key);
	} else if (labelCache.size >= MAX_CACHE_ENTRIES) {
		const oldest = labelCache.keys().next().value;
		if (oldest !== undefined) { labelCache.delete(oldest); }
	}
	labelCache.set(key, value);
}

/**
 * Parse a reverse-geocoding HTTP response (HTML fragment, `{ label }`, Nominatim, or Photon JSON).
 * @param {Response} response
 * @param {string} rawCoords
 * @returns {Promise<{ label: string | null, resolved: boolean }>}
 */
async function parseLookupResponse(response, rawCoords) {
	const contentType = (response.headers.get('Content-Type') ?? '').toLowerCase();
	if (contentType.includes('application/json') || contentType.includes('+json')) {
		const payload = await response.json();
		if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
			return { label: null, resolved: true };
		}
		const record = /** @type {Record<string, unknown>} */ (payload);
		if (typeof record.label === 'string') {
			return { label: record.label.trim() || null, resolved: true };
		}
		if (record.label === null && 'label' in record) {
			return { label: null, resolved: true };
		}
		if ('features' in record) {
			return { label: formatPhotonPayload(record), resolved: true };
		}
		return { label: formatNominatimPayload(record), resolved: true };
	}

	const text = await response.text();
	const doc = new DOMParser().parseFromString(text, 'text/html');
	const geo = doc.querySelector('geo-location');
	const data = geo?.querySelector('data') ?? doc.querySelector('[data-location-label]');
	const textLabel = (data?.textContent ?? '').trim();
	const fallbackTitle = (data?.getAttribute('title') ?? '').trim();
	const resolved = Boolean(geo?.hasAttribute('resolved'));
	if (!textLabel || textLabel === rawCoords || (fallbackTitle && textLabel === fallbackTitle)) {
		return { label: null, resolved };
	}
	return { label: textLabel, resolved };
}

/**
 * @param {string} cacheKey
 * @param {URL} url
 * @param {string} coords
 * @returns {Promise<{ label: string | null, resolved: boolean }>}
 */
function fetchGeocodeLabel(cacheKey, url, coords) {
	const cached = labelCache.get(cacheKey);
	if (cached) {
		storeCache(cacheKey, cached);
		return Promise.resolve(cached);
	}
	const pending = inflightRequests.get(cacheKey);
	if (pending) { return pending; }

	const request = fetch(url.href, {
		headers: {
			Accept: 'text/html, application/json;q=0.9',
			'X-Fragment': 'true',
		},
	})
		.then(async (response) => {
			if (!response.ok) { return { label: null, resolved: false }; }
			const parsed = await parseLookupResponse(response, coords);
			if (parsed.resolved) {
				storeCache(cacheKey, parsed);
			}
			return parsed;
		})
		.catch(() => {
			return { label: null, resolved: false };
		})
		.finally(() => {
			inflightRequests.delete(cacheKey);
		});

	inflightRequests.set(cacheKey, request);
	return request;
}

/**
 * Check whether an existing `<data>` value matches the current coordinate pair.
 * @param {string} existing
 * @param {number} latitude
 * @param {number} longitude
 * @returns {boolean}
 */
function valuesMatch(existing, latitude, longitude) {
	const trimmed = existing.trim();
	if (!trimmed) { return false; }
	if (trimmed === `${latitude},${longitude}`) { return true; }
	const parts = trimmed.split(',');
	if (parts.length !== 2) { return false; }
	const lat = parseCoordinate(parts[0], 90);
	const lon = parseCoordinate(parts[1], 180);
	return lat === latitude && lon === longitude;
}

/**
 * Displays a reverse-geocoded place name for latitude/longitude coordinates with a `<data>` coordinate fallback and optional live client-side updates.
 * @attr {string} latitude - Geographic latitude in decimal degrees (`-90` to `90`).
 * @attr {string} longitude - Geographic longitude in decimal degrees (`-180` to `180`).
 * @attr {string} [endpoint] - Optional HTTP/HTTPS reverse-geocoding endpoint returning a `<geo-location>` HTML fragment or JSON (`{ label }`, Nominatim, or Photon). Supports `{lat}` and `{lon}` template tokens.
 * @attr {string} [precision] - Optional decimal places (`0`–`6`) used when formatting fallback coordinates and the `title` tooltip.
 * @attr {boolean} [resolved] - Present when the displayed label has already been resolved by the server or a client lookup for the current coordinates.
 * @fires {CustomEvent<{ latitude: number, longitude: number, label: string | null, coordinates: string, resolved: boolean }>} geo-location-change - Bubbles and is composed. Dispatched after a client-side lookup completes.
 * @markup data - Semantic child `<data value="lat,lon" title="lat°, lon°">` element displaying the place name or coordinate fallback.
 * @cssprop --geo-location-gap - Gap between the pin icon and location label. Defaults to `0.35em`.
 * @cssprop --geo-location-icon-size - Width and height of the packaged pin icon. Defaults to `1em`.
 * @cssprop --geo-location-icon-color - Color of the packaged pin icon. Defaults to `currentColor`.
 * @cssprop --geo-location-loading-opacity - Opacity applied while a client-side reverse-geocoding lookup is in flight (`:state(loading)`). Defaults to `0.7`.
 */
export class GeoLocation extends HTMLElement {
	/** @internal */
	static observedAttributes = ['latitude', 'longitude', 'endpoint', 'precision'];

	/** @type {ElementInternals | null} */
	#internals = null;
	#generation = 0;
	#connected = false;
	#lookupQueued = false;
	#lastLookupKey = '';
	/** @type {string | null} */
	#resolvedLabel = null;

	constructor() {
		super();
		if (typeof this.attachInternals === 'function') {
			this.#internals = this.attachInternals();
		}
	}

	/**
	 * Geographic latitude in decimal degrees (`-90` to `90`), or `null` when unset or invalid.
	 * @returns {number | null}
	 */
	get latitude() {
		return parseCoordinate(this.getAttribute('latitude'), 90);
	}

	/** @param {number | null} value */
	set latitude(value) {
		if (value === null) {
			this.removeAttribute('latitude');
		} else {
			this.setAttribute('latitude', String(value));
		}
	}

	/**
	 * Geographic longitude in decimal degrees (`-180` to `180`), or `null` when unset or invalid.
	 * @returns {number | null}
	 */
	get longitude() {
		return parseCoordinate(this.getAttribute('longitude'), 180);
	}

	/** @param {number | null} value */
	set longitude(value) {
		if (value === null) {
			this.removeAttribute('longitude');
		} else {
			this.setAttribute('longitude', String(value));
		}
	}

	/**
	 * Reverse-geocoding endpoint URL used for client-side updates.
	 * @returns {string}
	 */
	get endpoint() {
		return this.getAttribute('endpoint') ?? '';
	}

	/** @param {string | null} value */
	set endpoint(value) {
		if (!value) {
			this.removeAttribute('endpoint');
		} else {
			this.setAttribute('endpoint', value);
		}
	}

	/**
	 * Decimal places (`0`–`6`) used for fallback coordinates and the `title` tooltip, or `null` for compact formatting.
	 * @returns {number | null}
	 */
	get precision() {
		return parsePrecision(this.getAttribute('precision'));
	}

	/** @param {number | null} value */
	set precision(value) {
		if (value === null) {
			this.removeAttribute('precision');
		} else {
			this.setAttribute('precision', String(value));
		}
	}

	/** @internal */
	connectedCallback() {
		this.#connected = true;
		this.#syncFromMarkup({ allowFetch: true });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connected = false;
		this.#generation += 1;
		this.#lookupQueued = false;
		this.#setLoading(false);
	}

	/**
	 * @internal
	 * @param {string} name
	 * @param {string | null} oldValue
	 * @param {string | null} newValue
	 */
	attributeChangedCallback(name, oldValue, newValue) {
		if (oldValue === newValue || !this.#connected) { return; }
		if (name === 'precision') {
			this.#updatePrecision();
			return;
		}
		if (name === 'latitude' || name === 'longitude') {
			this.#handleCoordsChange();
			return;
		}
		if (name === 'endpoint') {
			if ((oldValue ?? '').trim() === (newValue ?? '').trim()) { return; }
			this.#handleEndpointChange();
		}
	}

	/** @param {boolean} loading */
	#setLoading(loading) {
		if (!this.#internals) { return; }
		if (loading) {
			this.#internals.states?.add('loading');
			this.#internals.ariaBusy = 'true';
		} else {
			this.#internals.states?.delete('loading');
			this.#internals.ariaBusy = 'false';
		}
	}

	#ensureIcon() {
		if (this.querySelector('svg')) { return; }
		const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('viewBox', '0 0 24 24');
		svg.setAttribute('width', '16');
		svg.setAttribute('height', '16');
		svg.setAttribute('aria-hidden', 'true');
		svg.setAttribute('focusable', 'false');
		const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
		use.setAttribute('href', `${ICONS_URL}#pin`);
		svg.append(use);
		this.prepend(svg);
	}

	/** @returns {HTMLDataElement} */
	#ensureDataElement() {
		this.#ensureIcon();
		const existing = this.querySelector('data');
		if (existing instanceof HTMLDataElement) { return existing; }
		const data = document.createElement('data');
		this.append(data);
		return data;
	}

	#updatePrecision() {
		const lat = this.latitude;
		const lon = this.longitude;
		if (lat === null || lon === null) { return; }
		const data = this.#ensureDataElement();
		const coords = formatCoordinates(lat, lon, this.precision);
		data.title = coords;
		if (!this.#resolvedLabel) {
			data.textContent = coords;
		}
	}

	#handleCoordsChange() {
		const lat = this.latitude;
		const lon = this.longitude;
		this.#generation += 1;
		this.#setLoading(false);
		this.#lastLookupKey = '';
		if (lat === null || lon === null) {
			this.#resolvedLabel = null;
			this.removeAttribute('resolved');
			const existing = this.querySelector('data');
			if (existing) {
				existing.removeAttribute('value');
				existing.removeAttribute('title');
				existing.textContent = '';
			}
			return;
		}
		const data = this.#ensureDataElement();
		const matchesExisting = valuesMatch(data.value, lat, lon);
		const coords = formatCoordinates(lat, lon, this.precision);
		data.value = `${lat},${lon}`;
		data.title = coords;
		if (!matchesExisting) {
			this.#resolvedLabel = null;
			this.removeAttribute('resolved');
			data.textContent = coords;
		}
		this.#scheduleLookup();
	}

	#handleEndpointChange() {
		this.#generation += 1;
		this.#lookupQueued = false;
		this.#setLoading(false);
		this.#lastLookupKey = '';
		this.#resolvedLabel = null;
		this.removeAttribute('resolved');

		const lat = this.latitude;
		const lon = this.longitude;
		if (lat === null || lon === null) { return; }

		const data = this.#ensureDataElement();
		const coords = formatCoordinates(lat, lon, this.precision);
		data.value = `${lat},${lon}`;
		data.title = coords;
		data.textContent = coords;

		if (this.endpoint.trim()) {
			this.#scheduleLookup();
		}
	}

	/** @param {{ allowFetch: boolean }} options */
	#syncFromMarkup({ allowFetch }) {
		const lat = this.latitude;
		const lon = this.longitude;
		if (lat === null || lon === null) {
			this.#resolvedLabel = null;
			this.#setLoading(false);
			return;
		}

		const data = this.#ensureDataElement();
		const coords = formatCoordinates(lat, lon, this.precision);
		const matchesValue = valuesMatch(data.value, lat, lon);
		const currentText = (data.textContent ?? '').trim();
		const hasLabel = Boolean(currentText && currentText !== coords && currentText !== data.title.trim());

		data.value = `${lat},${lon}`;
		data.title = coords;
		if (!matchesValue || !currentText) {
			data.textContent = coords;
			this.#resolvedLabel = null;
			if (!matchesValue) { this.removeAttribute('resolved'); }
		} else if (hasLabel) {
			this.#resolvedLabel = currentText;
		}

		if (this.hasAttribute('resolved') && matchesValue) {
			return;
		}
		if (hasLabel && matchesValue) {
			return;
		}
		if (allowFetch && this.endpoint) {
			this.#scheduleLookup();
		}
	}

	#scheduleLookup() {
		if (!this.endpoint || this.#lookupQueued) { return; }
		this.#lookupQueued = true;
		queueMicrotask(() => {
			if (!this.#lookupQueued || !this.#connected || !this.isConnected) {
				this.#lookupQueued = false;
				return;
			}
			this.#lookupQueued = false;
			void this.#runLookup();
		});
	}

	async #runLookup() {
		const lat = this.latitude;
		const lon = this.longitude;
		const endpoint = (this.endpoint ?? '').trim();
		if (lat === null || lon === null || !endpoint) { return; }
		const { precision } = this;
		const coords = formatCoordinates(lat, lon, precision);
		const url = buildLookupUrl(endpoint, lat, lon, precision);
		if (!url) { return; }

		const cacheKey = `${endpoint}|${roundGeocodeCoord(lat).toFixed(2)},${roundGeocodeCoord(lon).toFixed(2)}`;
		if (cacheKey === this.#lastLookupKey && this.hasAttribute('resolved')) { return; }
		this.#lastLookupKey = cacheKey;

		const runGen = ++this.#generation;
		const isCurrent = () => {
			return runGen === this.#generation && this.isConnected;
		};

		const cached = labelCache.get(cacheKey);
		if (!cached) {
			this.#setLoading(true);
		}
		const result = await fetchGeocodeLabel(cacheKey, url, coords);
		if (!isCurrent()) { return; }
		this.#setLoading(false);

		const currentCoords = formatCoordinates(lat, lon, this.precision);
		const data = this.#ensureDataElement();
		data.value = `${lat},${lon}`;
		data.title = currentCoords;
		this.#resolvedLabel = result.label;
		data.textContent = result.label || currentCoords;
		if (result.resolved) {
			this.setAttribute('resolved', '');
		} else {
			this.removeAttribute('resolved');
		}
		this.dispatchEvent(new CustomEvent('geo-location-change', {
			detail: {
				latitude: lat,
				longitude: lon,
				label: result.label,
				coordinates: currentCoords,
				resolved: result.resolved,
			},
			bubbles: true,
			composed: true,
		}));
	}
}

if (!customElements.get('geo-location')) {
	customElements.define('geo-location', GeoLocation);
}
