/** Progressive enhancement for Rainbow Hour: geolocation CTA, altitude capture, localStorage memory, local time formatting, live hints, and push tuning sync. */
import { swapFragment } from '../../enhance/fragments.js';
import { sunPosition } from '../../../shared/rainbow-hour/solar.js';
import {
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAIN_RADIUS_DEFAULT_MI,
	MAX_SUN_CLOUD_DEFAULT_PCT,
	MIN_RAIN_PROB_DEFAULT_PCT,
	ALTITUDE_MIN_M,
	ALTITUDE_MAX_M,
	parseMaxSunAngle,
	normalizeMaxSunAngle,
	parseRainRadiusMi,
	normalizeRainRadiusMi,
	parseMaxSunCloudPct,
	normalizeMaxSunCloudPct,
	parseMinRainProbPct,
	normalizeMinRainProbPct,
	parseOptionalAltitudeM,
	normalizeAltitudeM,
	formatMaxAngleHint,
	formatRainRadiusHint,
	formatMaxSunCloudHint,
	formatMinRainProbHint,
	formatAltitudeHint,
} from '../../../shared/rainbow-hour/rainbow.js';
import { registerAppWorker } from '../../enhance/worker.js';

void registerAppWorker();

const LOCATION_STORAGE_KEY = 'rainbow-hour:location';
const PUSH_LOCATION_STORAGE_KEY = 'rainbow-hour:push-location';
const dateTimeFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

/**
 * @typedef {object} StoredRainbowState
 * @property {number} latitude
 * @property {number} longitude
 * @property {string} timezone
 * @property {number} maxSunAngle
 * @property {number | null} altitudeM
 * @property {number} rainRadiusMi
 * @property {number} maxSunCloudPct
 * @property {number} minRainProbPct
 */

/** @param {number} value */
function roundCoord(value) {
	return Math.round(value * 100) / 100;
}

function currentTimezone() {
	return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** @param {string} key @returns {StoredRainbowState | null} */
function readStoredLocation(key) {
	try {
		const raw = localStorage.getItem(key);
		if (!raw) { return null; }
		const parsed = JSON.parse(raw);
		const latitude = Number(parsed?.latitude);
		const longitude = Number(parsed?.longitude);
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
			return null;
		}
		const timezone = typeof parsed?.timezone === 'string' && parsed.timezone ? parsed.timezone : currentTimezone();
		return {
			latitude,
			longitude,
			timezone,
			maxSunAngle: normalizeMaxSunAngle(parsed?.maxSunAngle),
			altitudeM: normalizeAltitudeM(parsed?.altitudeM),
			rainRadiusMi: normalizeRainRadiusMi(parsed?.rainRadiusMi),
			maxSunCloudPct: normalizeMaxSunCloudPct(parsed?.maxSunCloudPct),
			minRainProbPct: normalizeMinRainProbPct(parsed?.minRainProbPct),
		};
	} catch {
		return null;
	}
}

/** @param {string} key @param {StoredRainbowState} value */
function writeStoredLocation(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Ignore storage quota or privacy-mode restrictions.
	}
}

/** @param {string} key */
function removeStoredLocation(key) {
	try {
		localStorage.removeItem(key);
	} catch {
		// Ignore storage restrictions.
	}
}

/** @param {StoredRainbowState} state @returns {Record<string, string>} */
function toPushFields(state) {
	/** @type {Record<string, string>} */
	const fields = {
		latitude: String(state.latitude),
		longitude: String(state.longitude),
		timezone: state.timezone,
		maxAngle: String(state.maxSunAngle),
		rainRadius: String(state.rainRadiusMi),
		maxCloud: String(state.maxSunCloudPct),
		minRainProb: String(state.minRainProbPct),
	};
	if (state.altitudeM !== null) {
		fields.alt = String(state.altitudeM);
	}
	return fields;
}

/** @param {StoredRainbowState} a @param {StoredRainbowState} b */
function sameState(a, b) {
	return a.latitude === b.latitude
		&& a.longitude === b.longitude
		&& a.timezone === b.timezone
		&& a.maxSunAngle === b.maxSunAngle
		&& a.altitudeM === b.altitudeM
		&& a.rainRadiusMi === b.rainRadiusMi
		&& a.maxSunCloudPct === b.maxSunCloudPct
		&& a.minRainProbPct === b.minRainProbPct;
}

/**
 * Enhances the Rainbow Hour experience with one-click geolocation (including optional altitude), saved location and radar tuning memory, manual form toggling, local time formatting, live tuning hints, and push alert sync.
 * @attribute {string} data-lat - Active latitude rendered by the server for the current forecast.
 * @attribute {string} data-lon - Active longitude rendered by the server for the current forecast.
 * @attribute {string} data-max-angle - Active maximum sun altitude (degrees) rendered by the server.
 * @attribute {string} data-rain-radius - Active antisolar rain scan radius (miles) rendered by the server.
 * @attribute {string} data-max-cloud - Active maximum sun-side blocking cloud cover (%) rendered by the server.
 * @attribute {string} data-min-rain-prob - Active minimum rain probability (%) rendered by the server.
 * @attribute {string} data-alt - Optional manual observer altitude (meters) rendered by the server.
 * @attribute {string} data-auto-elev - Auto-detected Open-Meteo ground elevation (meters) rendered by the server.
 * @markup data-check-rainbow - Primary CTA button ("Is it Rainbow Hour?") that resolves geolocation and loads the forecast.
 * @markup data-update-location - Secondary button that refreshes coordinates from browser geolocation.
 * @markup data-manual-toggle - Link toggling visibility of the manual latitude/longitude form.
 * @markup data-manual-form - Container for the manual latitude/longitude form.
 * @markup data-tuning-form - Form for customizing sun angle, rain radius, sun-side cloud cover, rain probability, and altitude.
 * @markup data-angle-hint - Live hint text describing window length and minimum rainbow arc height for the chosen angle.
 * @markup data-radius-hint - Live hint text describing the directional rain search radius.
 * @markup data-cloud-hint - Live hint text describing the sun-side blocking cloud threshold.
 * @markup data-rain-prob-hint - Live hint text describing the minimum rain chance threshold.
 * @markup data-altitude-hint - Live hint text describing manual vs auto-detected observer altitude.
 * @markup data-location - Status region announcing geolocation progress, auto-loading, and errors.
 * @markup data-sun - Status region updated with the sun's current altitude above the horizon.
 * @markup data-local-time - Time elements upgraded from UTC to the browser's local timezone.
 * @listens push-before-subscribe - Validates active coordinates and attaches them plus tuning preferences to the push subscription POST.
 * @listens push-unsubscribe - Clears stored push coordinates when alerts are disabled.
 * @listens push-change - Syncs updated coordinates and tuning preferences to an active push subscription.
 */
export class RainbowHour extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#timer = 0;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());

		this.#formatLocalTimes();

		for (const toggle of this.querySelectorAll('[data-manual-toggle]')) {
			toggle.addEventListener('click', (event) => {
				event.preventDefault();
				const container = this.querySelector('[data-manual-form]');
				if (!(container instanceof HTMLElement)) { return; }
				const isOpen = container.hasAttribute('data-open') || location.hash === '#manual-location';
				if (location.hash === '#manual-location') {
					history.replaceState(null, '', `${location.pathname}${location.search}`);
				}
				if (isOpen) {
					delete container.dataset.open;
				} else {
					this.#openManualForm();
				}
			}, { signal });
		}

		const checkButton = this.querySelector('[data-check-rainbow]');
		if (checkButton instanceof HTMLButtonElement) {
			checkButton.addEventListener('click', () => {
				checkButton.hidden = true;
				void this.#locateAndLoad(signal);
			}, { signal });
		}

		const updateButton = this.querySelector('[data-update-location]');
		if (updateButton instanceof HTMLButtonElement) {
			updateButton.addEventListener('click', () => {
				void this.#locateAndLoad(signal);
			}, { signal });
		}

		this.addEventListener('input', () => { this.#readout(); }, { signal });

		this.addEventListener('push-before-subscribe', (event) => {
			if (!(event instanceof CustomEvent) || !event.detail) { return; }
			const state = this.#activeState();
			if (!state) {
				event.preventDefault();
				event.detail.error = 'Choose a location before enabling Rainbow Hour notifications.';
				return;
			}
			const rounded = this.#normalizeForPush(state);
			writeStoredLocation(PUSH_LOCATION_STORAGE_KEY, rounded);
			Object.assign(event.detail.fields, toPushFields(rounded));
		}, { signal });

		this.addEventListener('push-unsubscribe', () => {
			removeStoredLocation(PUSH_LOCATION_STORAGE_KEY);
		}, { signal });

		this.addEventListener('push-change', (event) => {
			if (!(event instanceof CustomEvent) || !event.detail?.subscribed) { return; }
			const state = this.#datasetState();
			if (!state) { return; }
			const rounded = this.#normalizeForPush(state);
			const previous = readStoredLocation(PUSH_LOCATION_STORAGE_KEY);
			if (previous && !sameState(previous, rounded)) {
				void this.#syncPushLocation(rounded, signal);
			}
		}, { signal });

		document.addEventListener('visibilitychange', () => {
			this.#syncTimer();
			if (!document.hidden) { this.#readout(); }
		}, { signal });

		const active = this.#datasetState();
		if (active) {
			writeStoredLocation(LOCATION_STORAGE_KEY, active);
			this.#readout();
			this.#syncTimer();
			return;
		}

		if (!this.querySelector('[role="alert"]')) {
			const saved = readStoredLocation(LOCATION_STORAGE_KEY);
			if (saved) {
				if (checkButton instanceof HTMLButtonElement) { checkButton.hidden = true; }
				this.#setLocationStatus('Checking Rainbow Hour for your saved location…');
				void this.#loadForecast(saved, signal, { pushState: false });
			}
		}

		this.#readout();
		this.#syncTimer();
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
		if (this.#timer) {
			clearInterval(this.#timer);
			this.#timer = 0;
		}
	}

	/** @param {StoredRainbowState} state @returns {StoredRainbowState} */
	#normalizeForPush(state) {
		return {
			latitude: roundCoord(state.latitude),
			longitude: roundCoord(state.longitude),
			timezone: state.timezone,
			maxSunAngle: normalizeMaxSunAngle(state.maxSunAngle),
			altitudeM: normalizeAltitudeM(state.altitudeM),
			rainRadiusMi: normalizeRainRadiusMi(state.rainRadiusMi),
			maxSunCloudPct: normalizeMaxSunCloudPct(state.maxSunCloudPct),
			minRainProbPct: normalizeMinRainProbPct(state.minRainProbPct),
		};
	}

	#formatLocalTimes() {
		const times = this.querySelectorAll('time[data-local-time]');
		if (!times.length) { return; }
		for (const el of times) {
			const iso = el.getAttribute('datetime');
			if (!iso) { continue; }
			const date = new Date(iso);
			if (Number.isNaN(date.getTime())) { continue; }
			const mode = el.getAttribute('data-local-time');
			el.textContent = (mode === 'datetime' ? dateTimeFormatter : timeFormatter).format(date);
		}
		for (const label of this.querySelectorAll('[data-utc-label]')) {
			if (label instanceof HTMLElement) { label.hidden = true; }
		}
	}

	/** @param {string} message */
	#setLocationStatus(message) {
		const status = this.querySelector('[data-location]');
		if (status) { status.textContent = message; }
	}

	#openManualForm() {
		const container = this.querySelector('[data-manual-form]');
		if (container instanceof HTMLElement) {
			container.dataset.open = 'true';
			const latInput = container.querySelector('#lat');
			if (latInput instanceof HTMLElement) { latInput.focus(); }
		}
	}

	/** @param {string} selector @param {(raw: string) => number | null} parser */
	#readIntInput(selector, parser) {
		const input = this.querySelector(selector);
		return input instanceof HTMLInputElement ? parser(input.value) : null;
	}

	#readAltitudeInput() {
		const input = this.querySelector('#altitude');
		if (!(input instanceof HTMLInputElement)) {
			return null;
		}
		const parsed = parseOptionalAltitudeM(input.value);
		return parsed === null || Number.isNaN(parsed) ? null : parsed;
	}

	#datasetState() {
		const rawLat = this.dataset.lat;
		const rawLon = this.dataset.lon;
		const maxSunAngle = parseMaxSunAngle(this.dataset.maxAngle);
		if (rawLat === undefined || rawLon === undefined || rawLat === '' || rawLon === '' || maxSunAngle === null) {
			return null;
		}
		const latitude = Number(rawLat);
		const longitude = Number(rawLon);
		if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
			return null;
		}
		return {
			latitude,
			longitude,
			timezone: currentTimezone(),
			maxSunAngle,
			altitudeM: normalizeAltitudeM(this.dataset.alt),
			rainRadiusMi: normalizeRainRadiusMi(this.dataset.rainRadius),
			maxSunCloudPct: normalizeMaxSunCloudPct(this.dataset.maxCloud),
			minRainProbPct: normalizeMinRainProbPct(this.dataset.minRainProb),
		};
	}

	#activePrefs() {
		const stored = readStoredLocation(LOCATION_STORAGE_KEY);
		return {
			maxSunAngle: parseMaxSunAngle(this.dataset.maxAngle) ?? this.#readIntInput('#max-angle', parseMaxSunAngle) ?? stored?.maxSunAngle ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
			altitudeM: normalizeAltitudeM(this.dataset.alt) ?? this.#readAltitudeInput() ?? stored?.altitudeM ?? null,
			rainRadiusMi: parseRainRadiusMi(this.dataset.rainRadius) ?? this.#readIntInput('#rain-radius', parseRainRadiusMi) ?? stored?.rainRadiusMi ?? RAIN_RADIUS_DEFAULT_MI,
			maxSunCloudPct: parseMaxSunCloudPct(this.dataset.maxCloud) ?? this.#readIntInput('#max-cloud', parseMaxSunCloudPct) ?? stored?.maxSunCloudPct ?? MAX_SUN_CLOUD_DEFAULT_PCT,
			minRainProbPct: parseMinRainProbPct(this.dataset.minRainProb) ?? this.#readIntInput('#min-rain-prob', parseMinRainProbPct) ?? stored?.minRainProbPct ?? MIN_RAIN_PROB_DEFAULT_PCT,
		};
	}

	#inputState() {
		const lat = this.querySelector('#lat');
		const lon = this.querySelector('#lon');
		if (!(lat instanceof HTMLInputElement) || !(lon instanceof HTMLInputElement) || !lat.value || !lon.value || !lat.checkValidity() || !lon.checkValidity()) {
			return null;
		}
		return {
			latitude: Number(lat.value),
			longitude: Number(lon.value),
			timezone: currentTimezone(),
			...this.#activePrefs(),
		};
	}

	#activeState() {
		return this.#datasetState() ?? this.#inputState() ?? readStoredLocation(LOCATION_STORAGE_KEY);
	}

	/** @param {AbortSignal} signal */
	async #locateAndLoad(signal) {
		if (!('geolocation' in navigator)) {
			this.#setLocationStatus('Location unavailable — enter your latitude and longitude manually below.');
			this.#openManualForm();
			return;
		}
		const updateButton = this.querySelector('[data-update-location]');
		if (updateButton instanceof HTMLButtonElement) { updateButton.disabled = true; }
		this.#setLocationStatus('Finding your location…');
		navigator.geolocation.getCurrentPosition((position) => {
			if (updateButton instanceof HTMLButtonElement) { updateButton.disabled = false; }
			if (signal.aborted || !this.isConnected) { return; }
			const prefs = this.#activePrefs();
			let { altitudeM } = prefs;
			if (altitudeM === null && typeof position.coords.altitude === 'number' && Number.isFinite(position.coords.altitude)) {
				const roundedAlt = Math.round(position.coords.altitude);
				if (roundedAlt >= ALTITUDE_MIN_M && roundedAlt <= ALTITUDE_MAX_M) {
					altitudeM = roundedAlt;
				}
			}
			const state = {
				latitude: roundCoord(position.coords.latitude),
				longitude: roundCoord(position.coords.longitude),
				timezone: currentTimezone(),
				...prefs,
				altitudeM,
			};
			writeStoredLocation(LOCATION_STORAGE_KEY, state);
			this.#setLocationStatus('Checking directional rain and sunbeams…');
			void this.#loadForecast(state, signal, { pushState: true });
		}, () => {
			if (updateButton instanceof HTMLButtonElement) { updateButton.disabled = false; }
			if (signal.aborted || !this.isConnected) { return; }
			this.#setLocationStatus('Location unavailable — enter your latitude and longitude manually below.');
			this.#openManualForm();
		}, { enableHighAccuracy: false, timeout: 10000 });
	}

	/** @param {StoredRainbowState} state @param {AbortSignal} signal @param {{ pushState: boolean }} options */
	async #loadForecast(state, signal, { pushState }) {
		const url = new URL(location.pathname, location.origin);
		url.searchParams.set('lat', String(state.latitude));
		url.searchParams.set('lon', String(state.longitude));
		if (state.maxSunAngle !== RAINBOW_SUN_ALT_DEFAULT_MAX_DEG) {
			url.searchParams.set('maxAngle', String(state.maxSunAngle));
		}
		if (state.altitudeM !== null) {
			url.searchParams.set('alt', String(state.altitudeM));
		}
		if (state.rainRadiusMi !== RAIN_RADIUS_DEFAULT_MI) {
			url.searchParams.set('rainRadius', String(state.rainRadiusMi));
		}
		if (state.maxSunCloudPct !== MAX_SUN_CLOUD_DEFAULT_PCT) {
			url.searchParams.set('maxCloud', String(state.maxSunCloudPct));
		}
		if (state.minRainProbPct !== MIN_RAIN_PROB_DEFAULT_PCT) {
			url.searchParams.set('minRainProb', String(state.minRainProbPct));
		}
		const target = document.querySelector('#main') ?? this.closest('main');
		if (!target) {
			location.assign(url.href);
			return;
		}
		try {
			const hadFocusInside = Boolean(document.activeElement && target.contains(document.activeElement));
			await swapFragment(url, {
				target,
				method: 'GET',
				signal,
				pushState,
				focusHeading: false,
				onAfterSwap: () => {
					if (!hadFocusInside) { return; }
					const heading = target.querySelector('h2, h1');
					if (heading instanceof HTMLElement) {
						heading.tabIndex = -1;
						heading.focus();
					}
				},
			});
		} catch {
			if (signal.aborted || !this.isConnected) { return; }
			if (pushState) {
				location.assign(url.href);
				return;
			}
			const checkButton = this.querySelector('[data-check-rainbow]');
			if (checkButton instanceof HTMLButtonElement) { checkButton.hidden = false; }
			this.#setLocationStatus('Could not load the forecast right now. Try again or enter coordinates manually.');
		}
	}

	/** @param {StoredRainbowState} rounded @param {AbortSignal} signal */
	async #syncPushLocation(rounded, signal) {
		try {
			const pushEl = /** @type {(HTMLElement & { syncFields?: (fields: Record<string, string>, signal?: AbortSignal) => Promise<boolean> }) | null} */ (
				this.querySelector('push-subscription')
			);
			if (!pushEl?.syncFields) { return; }
			const synced = await pushEl.syncFields(toPushFields(rounded), signal);
			if (synced) {
				writeStoredLocation(PUSH_LOCATION_STORAGE_KEY, rounded);
			}
		} catch {
			// Best-effort sync; user can still toggle notifications explicitly.
		}
	}

	#readout() {
		const state = this.#inputState() ?? this.#datasetState();
		const status = this.querySelector('[data-sun]');
		if (status) {
			status.textContent = state
				? `Sun ${Math.round(sunPosition(Date.now(), state.latitude, state.longitude).altitudeDeg)}° above the horizon.`
				: '';
		}
		const angleHint = this.querySelector('[data-angle-hint]');
		if (angleHint) {
			angleHint.textContent = formatMaxAngleHint(this.#readIntInput('#max-angle', parseMaxSunAngle));
		}
		const radiusHint = this.querySelector('[data-radius-hint]');
		if (radiusHint) {
			radiusHint.textContent = formatRainRadiusHint(this.#readIntInput('#rain-radius', parseRainRadiusMi));
		}
		const cloudHint = this.querySelector('[data-cloud-hint]');
		if (cloudHint) {
			cloudHint.textContent = formatMaxSunCloudHint(this.#readIntInput('#max-cloud', parseMaxSunCloudPct));
		}
		const rainProbHint = this.querySelector('[data-rain-prob-hint]');
		if (rainProbHint) {
			rainProbHint.textContent = formatMinRainProbHint(this.#readIntInput('#min-rain-prob', parseMinRainProbPct));
		}
		const altHint = this.querySelector('[data-altitude-hint]');
		if (altHint) {
			const autoRaw = this.dataset.autoElev;
			const autoElev = autoRaw !== undefined && autoRaw !== '' && Number.isFinite(Number(autoRaw)) ? Number(autoRaw) : null;
			altHint.textContent = formatAltitudeHint(this.#readAltitudeInput(), autoElev);
		}
	}

	#syncTimer() {
		const hasCoords = Boolean(this.#inputState() ?? this.#datasetState());
		if (!this.isConnected || document.hidden || !hasCoords) {
			if (this.#timer) { clearInterval(this.#timer); this.#timer = 0; }
		} else if (!this.#timer) {
			this.#timer = window.setInterval(() => { this.#readout(); }, 60000);
		}
	}
}

if (!customElements.get('rainbow-hour')) {
	customElements.define('rainbow-hour', RainbowHour);
}
