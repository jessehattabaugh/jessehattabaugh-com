/** Progressive enhancement for Rainbow Hour: geolocation CTA, altitude capture, localStorage memory, local time formatting, live hints, and push tuning sync. */
import { swapFragment } from '../../enhance/fragments.js';
import { sunPosition } from '../../../shared/rainbow-hour/solar.js';
import { EXIF_HEADER_READ_BYTES, extractImageMetadata } from '../../../shared/media/exif.js';
import '../../components/post-like/index.js';
import '../../components/post-composer/index.js';
import '../../components/compose-dialog/index.js';
import '../../components/image-lightbox/index.js';
import '../../components/relative-time/index.js';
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
} from '../../../shared/rainbow-hour/rainbow.js';
import {
	SCORE_THRESHOLD_DEFAULT,
	parseScoreThreshold,
	normalizeScoreThreshold,
} from '../../../shared/rainbow-hour/threshold.js';
import {
	describeScoreThreshold,
	formatMaxAngleHint,
	formatRainRadiusHint,
	formatMaxSunCloudHint,
	formatMinRainProbHint,
	formatAltitudeHint,
} from '../../../shared/rainbow-hour/diagram.js';
import { registerAppWorker } from '../../enhance/worker.js';

void registerAppWorker();

const LOCATION_STORAGE_KEY = 'rainbow-hour:location';
const PUSH_LOCATION_STORAGE_KEY = 'rainbow-hour:push-location';
const PRESERVED_NAV_PARAMS = ['post', 'compose', 'replyTo', 'before', 'pageSize', 'feed'];
const PRESERVED_RESTORE_PARAMS = ['posted', 'replied', 'deleted'];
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
 * @property {number} scoreThreshold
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
			scoreThreshold: normalizeScoreThreshold(parsed?.scoreThreshold),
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
		threshold: String(state.scoreThreshold),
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
		&& a.minRainProbPct === b.minRainProbPct
		&& a.scoreThreshold === b.scoreThreshold;
}

/**
 * Enhances the Rainbow Hour experience with one-click geolocation (including optional altitude), saved location and radar tuning memory, manual form toggling, local time formatting, live tuning hints, and push alert sync.
 * @attribute {string} data-lat - Active latitude rendered by the server for the current forecast.
 * @attribute {string} data-lon - Active longitude rendered by the server for the current forecast.
 * @attribute {string} data-max-angle - Active maximum sun altitude (degrees) rendered by the server.
 * @attribute {string} data-rain-radius - Active antisolar rain scan radius (miles) rendered by the server.
 * @attribute {string} data-max-cloud - Active maximum sun-side blocking cloud cover (%) rendered by the server.
 * @attribute {string} data-min-rain-prob - Active minimum rain probability (%) rendered by the server.
 * @attribute {string} data-threshold - Active 0–100% notification score threshold rendered by the server.
 * @attribute {string} data-alt - Optional manual observer altitude (meters) rendered by the server.
 * @attribute {string} data-auto-elev - Auto-detected Open-Meteo ground elevation (meters) rendered by the server.
 * @markup data-check-rainbow - Primary CTA button ("Check My Sky") that resolves geolocation and loads the forecast.
 * @markup data-update-location - Secondary button that refreshes coordinates from browser geolocation.
 * @markup data-manual-toggle - Link toggling visibility of the manual latitude/longitude form.
 * @markup data-manual-form - Container for the manual latitude/longitude form.
 * @markup data-section-nav - Sticky section jump navigation toolbar tracked via scroll-target-group or IntersectionObserver.
 * @markup data-threshold-form - Form wrapping the 0–100% Rainbow Score alert threshold slider and quick-select presets.
 * @markup data-threshold-diagram - Reactive sky SVG cross-section updated live as the score threshold slider moves.
 * @markup data-tuning-form - Advanced radar form for customizing sun angle, rain radius, sun-side cloud cover, rain probability, and altitude.
 * @markup data-angle-hint - Live hint text describing window length and minimum rainbow arc height for the chosen angle.
 * @markup data-radius-hint - Live hint text describing the directional rain search radius.
 * @markup data-cloud-hint - Live hint text describing the sun-side blocking cloud threshold.
 * @markup data-rain-prob-hint - Live hint text describing the minimum rain chance threshold.
 * @markup data-altitude-hint - Live hint text describing manual vs auto-detected observer altitude.
 * @markup data-location - Status region announcing geolocation progress, auto-loading, and errors.
 * @markup data-sun - Status region updated with the sun's current altitude above the horizon.
 * @markup data-local-time - Time elements upgraded from UTC to the browser's local timezone.
 * @markup data-photo-metadata - Container for photo GPS coordinates and capture date/time fields inside the compose modal.
 * @markup data-exif-status - Status region announcing extracted metadata, edits, and removals inside the compose modal.
 * @markup data-use-current-location - Button inside the compose modal that fills photo coordinates from browser geolocation.
 * @markup data-remove-location - Button inside the compose modal that clears attached photo coordinates.
 * @markup data-clear-taken-at - Button inside the compose modal that clears the attached capture date and time.
 * @listens push-before-subscribe - Validates active coordinates and attaches them plus tuning preferences to the push subscription POST.
 * @listens push-unsubscribe - Clears stored push coordinates when alerts are disabled.
 * @listens push-change - Syncs updated coordinates and tuning preferences to an active push subscription.
 * @listens compose-open - Switches compose dialog labels and metadata field visibility between photo-post and reply modes.
 * @listens composer-file-change - Reads EXIF GPS coordinates and capture date/time from selected photos and populates modal inputs.
 */
export class RainbowHour extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {StoredRainbowState | null} */
	#pendingPushSync = null;
	#syncingPush = false;
	#pushSubscribed = false;
	/** @type {AbortController | null} */
	#pushSyncAbort = null;
	#timer = 0;

	/** @internal */
	connectedCallback() {
		this.#pendingPushSync = null;
		this.#pushSyncAbort?.abort();
		this.#pushSyncAbort = null;
		this.#syncingPush = false;
		this.#pushSubscribed = false;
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
			this.#pendingPushSync = null;
			const rounded = this.#normalizeForPush(state);
			writeStoredLocation(PUSH_LOCATION_STORAGE_KEY, rounded);
			Object.assign(event.detail.fields, toPushFields(rounded));
		}, { signal });

		this.addEventListener('push-unsubscribe', () => {
			this.#pushSubscribed = false;
			this.#pendingPushSync = null;
			this.#pushSyncAbort?.abort();
			removeStoredLocation(PUSH_LOCATION_STORAGE_KEY);
		}, { signal });

		this.addEventListener('push-change', (event) => {
			if (!(event instanceof CustomEvent)) { return; }
			const subscribed = event.detail?.subscribed === true;
			this.#pushSubscribed = subscribed;
			if (!subscribed) {
				this.#pendingPushSync = null;
				this.#pushSyncAbort?.abort();
				removeStoredLocation(PUSH_LOCATION_STORAGE_KEY);
				return;
			}
			const state = this.#activeState();
			if (!state) { return; }
			const rounded = this.#normalizeForPush(state);
			const previous = readStoredLocation(PUSH_LOCATION_STORAGE_KEY);
			if (previous && !sameState(previous, rounded)) {
				void this.#syncPushLocation(rounded, signal);
			}
		}, { signal });

		this.#bindPhotoComposer(signal);
		this.#bindThresholdSlider(signal);
		this.#bindScrollSpy(signal);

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

		if (!this.querySelector('[data-forecast] [role="alert"]:not([hidden])')) {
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
		this.#pendingPushSync = null;
		this.#pushSyncAbort?.abort();
		this.#pushSyncAbort = null;
		this.#syncingPush = false;
		this.#pushSubscribed = false;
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
			scoreThreshold: normalizeScoreThreshold(state.scoreThreshold),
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
			scoreThreshold: normalizeScoreThreshold(this.dataset.threshold),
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
			scoreThreshold: parseScoreThreshold(this.dataset.threshold) ?? this.#readIntInput('#score-threshold', parseScoreThreshold) ?? stored?.scoreThreshold ?? SCORE_THRESHOLD_DEFAULT,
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

	#hasUnsavedComposeDraft() {
		const dialog = this.querySelector('dialog[data-compose-dialog][open]');
		if (!(dialog instanceof HTMLDialogElement)) { return false; }
		const textarea = dialog.querySelector('textarea');
		if (textarea instanceof HTMLTextAreaElement && textarea.value.trim() !== '') { return true; }
		const altInput = dialog.querySelector('#rainbow-photo-alt');
		if (altInput instanceof HTMLInputElement && altInput.value.trim() !== '') { return true; }
		const fileInput = dialog.querySelector('#rainbow-photo-media');
		return fileInput instanceof HTMLInputElement && Boolean(fileInput.files?.length);
	}

	/** @param {StoredRainbowState} state @param {AbortSignal} signal @param {{ pushState: boolean }} options */
	async #loadForecast(state, signal, { pushState }) {
		const url = new URL(location.pathname, location.origin);
		const currentParams = new URLSearchParams(location.search);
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
		if (state.scoreThreshold !== SCORE_THRESHOLD_DEFAULT) {
			url.searchParams.set('threshold', String(state.scoreThreshold));
		}
		const keysToPreserve = pushState
			? PRESERVED_NAV_PARAMS
			: [...PRESERVED_NAV_PARAMS, ...PRESERVED_RESTORE_PARAMS];
		for (const key of keysToPreserve) {
			const val = currentParams.get(key);
			if (val !== null && val !== '') {
				url.searchParams.set(key, val);
			}
		}
		const requestedDialog = url.searchParams.has('compose') || url.searchParams.has('replyTo');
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
				canSwap: pushState
					? undefined
					: () => {
						if (this.#hasUnsavedComposeDraft()) { return false; }
						if (requestedDialog) {
							const liveParams = new URLSearchParams(location.search);
							if (!liveParams.has('compose') && !liveParams.has('replyTo')) { return false; }
						}
						return true;
					},
				onAfterSwap: () => {
					if (!hadFocusInside || target.querySelector('dialog[open]')) { return; }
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
		if (!this.#pushSubscribed || signal.aborted || !this.isConnected) { return; }
		this.#pendingPushSync = rounded;
		if (this.#syncingPush) { return; }
		this.#syncingPush = true;
		const controller = new AbortController();
		this.#pushSyncAbort = controller;
		const onParentAbort = () => { controller.abort(); };
		signal.addEventListener('abort', onParentAbort, { once: true });
		try {
			while (this.#pendingPushSync && this.#pushSubscribed && !controller.signal.aborted && this.isConnected) {
				const next = this.#pendingPushSync;
				this.#pendingPushSync = null;
				try {
					const pushEl = /** @type {(HTMLElement & { syncFields?: (fields: Record<string, string>, signal?: AbortSignal) => Promise<boolean> }) | null} */ (
						this.querySelector('push-subscription')
					);
					if (!pushEl?.syncFields) { break; }
					// eslint-disable-next-line no-await-in-loop
					const synced = await pushEl.syncFields(toPushFields(next), controller.signal);
					if (controller.signal.aborted || !this.isConnected) { break; }
					if (synced) {
						if (this.#pendingPushSync && sameState(next, this.#pendingPushSync)) {
							this.#pendingPushSync = null;
						}
						if (!this.#pendingPushSync && this.#pushSubscribed) {
							writeStoredLocation(PUSH_LOCATION_STORAGE_KEY, next);
						}
					}
				} catch {
					// Best-effort sync; keep draining if a newer selection arrived.
				}
			}
		} finally {
			signal.removeEventListener('abort', onParentAbort);
			if (this.#pushSyncAbort === controller) {
				this.#pushSyncAbort = null;
			}
			this.#syncingPush = false;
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

	/** @param {AbortSignal} signal */
	#bindThresholdSlider(signal) {
		const slider = this.querySelector('#score-threshold');
		if (!(slider instanceof HTMLInputElement)) { return; }

		const applyThreshold = (/** @type {number} */ rawValue) => {
			const desc = describeScoreThreshold(rawValue);
			slider.value = String(desc.threshold);
			slider.style.setProperty('--attr-min', slider.min || '0');
			slider.style.setProperty('--attr-max', slider.max || '100');
			slider.style.setProperty('--control-value', String(desc.threshold));
			slider.setAttribute('aria-valuetext', `${desc.threshold}% — ${desc.tierLabel}`);

			const output = this.querySelector('[data-threshold-output]');
			if (output) { output.textContent = `${desc.threshold}%+`; }
			const tier = this.querySelector('[data-threshold-tier]');
			if (tier) {
				const tierLabel = tier.querySelector('span') ?? tier;
				tierLabel.textContent = desc.tierLabel;
			}
			const hint = this.querySelector('[data-threshold-hint]');
			if (hint) { hint.textContent = desc.frequencyHint; }

			const d = desc.diagram;
			const diagram = this.querySelector('[data-threshold-diagram]');
			if (diagram instanceof HTMLElement) {
				diagram.style.setProperty('--sim-sun-y', String(d.sunY));
				diagram.style.setProperty('--sim-cloud-x', String(d.cloudX));
				diagram.style.setProperty('--sim-cloud-y', String(d.cloudY));
				diagram.style.setProperty('--sim-cloud-opacity', String(d.cloudOpacity));
				diagram.style.setProperty('--sim-rain-x', String(d.rainX));
				diagram.style.setProperty('--sim-storm-scale', String(d.stormScale));
				diagram.style.setProperty('--sim-rainbow-x', String(d.rainbowX));
				diagram.style.setProperty('--sim-rainbow-y', String(d.rainbowY));
				diagram.style.setProperty('--sim-rainbow-scale', String(d.rainbowScale));
			}
			const overlay = this.querySelector('svg[data-sim-overlay]');
			if (overlay) {
				overlay.setAttribute('aria-label', `Preview of minimum conditions for a ${desc.threshold}% notification threshold: sun angle ${desc.maxSunAngleDeg} degrees, ${desc.clearSkyMinPct}% sun-side clear sky, rain within ${desc.rainDistanceMi} miles`);
			}
			const cone = this.querySelector('[data-sim-cone]');
			if (cone) { cone.setAttribute('points', d.conePoints); }
			const ray = this.querySelector('[data-sim-ray]');
			if (ray) {
				ray.setAttribute('x1', String(d.rayStartX));
				ray.setAttribute('y1', String(d.rayStartY));
				ray.setAttribute('x2', String(d.rayEndX));
				ray.setAttribute('y2', String(d.rayEndY));
			}
			const reflect = this.querySelector('[data-sim-reflect]');
			if (reflect) {
				reflect.setAttribute('x1', String(d.rayEndX));
				reflect.setAttribute('y1', String(d.rayEndY));
				reflect.setAttribute('x2', String(d.reflectEndX));
				reflect.setAttribute('y2', String(d.reflectEndY));
			}
			const refLine = this.querySelector('[data-sim-ref]');
			if (refLine) {
				refLine.setAttribute('x1', String(d.refX1));
				refLine.setAttribute('y1', String(d.refY));
				refLine.setAttribute('x2', String(d.refX2));
				refLine.setAttribute('y2', String(d.refY));
			}
			const angleArc = this.querySelector('[data-sim-angle-arc]');
			if (angleArc) { angleArc.setAttribute('d', d.arcPath); }
			const angleText = this.querySelector('[data-sim-angle-text]');
			if (angleText) {
				angleText.setAttribute('x', String(d.angleTextX));
				angleText.setAttribute('y', String(d.angleTextY));
				angleText.textContent = `${desc.maxSunAngleDeg}°`;
			}
			const cloudLabel = this.querySelector('[data-sim-cloud-label]');
			if (cloudLabel) { cloudLabel.textContent = desc.cloudLabel; cloudLabel.parentElement?.style.setProperty('--bar-pct', `${desc.cloudBarPct}%`); }
			const sunLabel = this.querySelector('[data-sim-sun-label]');
			if (sunLabel) { sunLabel.textContent = desc.sunLabel; sunLabel.parentElement?.style.setProperty('--bar-pct', `${desc.sunBarPct}%`); }
			const rainLabel = this.querySelector('[data-sim-rain-label]');
			if (rainLabel) { rainLabel.textContent = desc.rainLabel; rainLabel.parentElement?.style.setProperty('--bar-pct', `${desc.rainBarPct}%`); }

			for (const preset of this.querySelectorAll('[data-threshold-presets] a[data-preset]')) {
				const matches = Number(preset.getAttribute('data-preset')) === desc.threshold;
				if (matches) { preset.setAttribute('aria-current', 'true'); }
				else { preset.removeAttribute('aria-current'); }
			}
			this.dataset.threshold = String(desc.threshold);
			return desc.threshold;
		};

		const commitThreshold = (/** @type {number} */ value) => {
			const threshold = applyThreshold(value);
			const url = new URL(location.href);
			if (threshold === SCORE_THRESHOLD_DEFAULT) {
				url.searchParams.delete('threshold');
			} else {
				url.searchParams.set('threshold', String(threshold));
			}
			history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
			this.#syncThresholdControls(threshold);
			const state = this.#activeState();
			if (state) {
				const next = { ...state, scoreThreshold: threshold };
				writeStoredLocation(LOCATION_STORAGE_KEY, next);
				const rounded = this.#normalizeForPush(next);
				if (this.#pushSubscribed) {
					void this.#syncPushLocation(rounded, signal);
				}
			}
		};

		applyThreshold(Number(slider.value));

		slider.addEventListener('input', () => {
			applyThreshold(Number(slider.value));
		}, { signal });
		slider.addEventListener('change', () => {
			commitThreshold(Number(slider.value));
		}, { signal });

		for (const preset of this.querySelectorAll('[data-threshold-presets] a[data-preset]')) {
			preset.addEventListener('click', (event) => {
				event.preventDefault();
				const value = Number(preset.getAttribute('data-preset'));
				if (Number.isFinite(value)) {
					commitThreshold(value);
				}
			}, { signal });
		}
	}

	/**
	 * Keep threshold-bearing links and hidden form inputs in sync after a client-side slider or preset commit.
	 * @param {number} threshold
	 */
	#syncThresholdControls(threshold) {
		const isDefault = threshold === SCORE_THRESHOLD_DEFAULT;
		const rainbowPath = location.pathname;
		const rewriteRainbowUrl = (/** @type {string} */ rawHref) => {
			let parsed;
			try {
				parsed = new URL(rawHref, location.origin);
			} catch {
				return null;
			}
			if (
				parsed.origin !== location.origin ||
				parsed.pathname !== rainbowPath ||
				!parsed.searchParams.has('lat') ||
				!parsed.searchParams.has('lon')
			) {
				return null;
			}
			if (isDefault) {
				parsed.searchParams.delete('threshold');
			} else {
				parsed.searchParams.set('threshold', String(threshold));
			}
			return `${parsed.pathname}${parsed.search}${parsed.hash}`;
		};

		for (const form of this.querySelectorAll('[data-manual-form] form, form[data-tuning-form]')) {
			if (!(form instanceof HTMLFormElement)) { continue; }
			const existing = form.querySelector('input[type="hidden"][name="threshold"]');
			if (isDefault) {
				existing?.remove();
			} else if (existing instanceof HTMLInputElement) {
				existing.value = String(threshold);
			} else {
				const input = document.createElement('input');
				input.type = 'hidden';
				input.name = 'threshold';
				input.value = String(threshold);
				form.append(input);
			}
		}

		for (const input of this.querySelectorAll('input[type="hidden"][name="forecastUrl"], input[type="hidden"][name="returnTo"]')) {
			if (!(input instanceof HTMLInputElement) || !input.value.startsWith('/')) { continue; }
			const next = rewriteRainbowUrl(input.value);
			if (next) { input.value = next; }
		}

		for (const link of this.querySelectorAll('a[href]')) {
			if (link.closest('[data-threshold-presets]')) { continue; }
			const raw = link.getAttribute('href');
			if (!raw || raw.startsWith('#')) { continue; }
			const rewritten = rewriteRainbowUrl(raw);
			if (rewritten) {
				link.setAttribute('href', rewritten);
				continue;
			}
			let parsed;
			try {
				parsed = new URL(raw, location.origin);
			} catch {
				continue;
			}
			const ret = parsed.searchParams.get('returnTo');
			if (parsed.origin === location.origin && ret && ret.startsWith('/')) {
				const nextRet = rewriteRainbowUrl(ret);
				if (nextRet) {
					parsed.searchParams.set('returnTo', nextRet);
					link.setAttribute('href', `${parsed.pathname}${parsed.search}${parsed.hash}`);
				}
			}
		}
	}

	/** @param {AbortSignal} signal */
	#bindScrollSpy(signal) {
		const nav = this.querySelector('nav[data-section-nav]');
		if (!(nav instanceof HTMLElement)) { return; }
		const links = Array.from(nav.querySelectorAll('a[href^="#"]'));
		if (!links.length) { return; }

		const setActive = (/** @type {Element | null} */ current) => {
			if (!current) { return; }
			for (const link of links) {
				link.setAttribute('aria-current', link === current ? 'true' : 'false');
			}
		};

		if (CSS.supports('scroll-target-group: auto')) {
			const sync = () => { setActive(nav.querySelector('a:target-current')); };
			sync();
			document.addEventListener('scrollend', sync, { signal });
			return;
		}

		const targets = links
			.map((link) => { return this.querySelector(link.getAttribute('href') ?? ''); })
			.filter((el) => { return el instanceof HTMLElement; });
		if (!targets.length || !('IntersectionObserver' in window)) { return; }

		const observer = new IntersectionObserver((entries) => {
			for (const entry of entries) {
				if (entry.isIntersecting && entry.target.id) {
					setActive(links.find((link) => { return link.getAttribute('href') === `#${entry.target.id}`; }) ?? null);
				}
			}
		}, { rootMargin: '-40% 0px -50% 0px', threshold: 0 });
		for (const target of targets) { observer.observe(target); }
		signal.addEventListener('abort', () => { observer.disconnect(); }, { once: true });
	}

	/** @param {AbortSignal} signal */
	#bindPhotoComposer(signal) {
		const syncMetadataButtons = () => {
			const latInput = this.querySelector('#rainbow-post-lat');
			const lonInput = this.querySelector('#rainbow-post-lon');
			const takenInput = this.querySelector('#rainbow-post-taken');
			const removeLocation = this.querySelector('[data-remove-location]');
			const clearTaken = this.querySelector('[data-clear-taken-at]');
			const hasLocation = (latInput instanceof HTMLInputElement && latInput.value.trim() !== '')
				|| (lonInput instanceof HTMLInputElement && lonInput.value.trim() !== '');
			const hasTaken = takenInput instanceof HTMLInputElement && takenInput.value.trim() !== '';
			if (removeLocation instanceof HTMLButtonElement) { removeLocation.hidden = !hasLocation; }
			if (clearTaken instanceof HTMLButtonElement) { clearTaken.hidden = !hasTaken; }
		};

		const setMetadataMode = (/** @type {'server' | 'client'} */ mode) => {
			const input = this.querySelector('form[data-composer] input[name="metadataMode"]');
			if (input instanceof HTMLInputElement) { input.value = mode; }
		};

		const setExifStatus = (/** @type {string} */ message) => {
			const status = this.querySelector('[data-exif-status]');
			if (status) { status.textContent = message; }
		};

		this.addEventListener('compose-open', (event) => {
			if (!(event instanceof CustomEvent) || !event.detail) { return; }
			const { mode, senderName, dialog } = event.detail;
			if (!(dialog instanceof HTMLDialogElement)) { return; }
			const isReply = mode === 'reply';
			const form = dialog.querySelector('form[data-composer]');
			if (form instanceof HTMLFormElement) {
				let ariaLabel = 'Post a Rainbow Photo';
				if (isReply) { ariaLabel = senderName ? `Reply to ${senderName}` : 'Reply'; }
				form.setAttribute('aria-label', ariaLabel);
			}
			const mediaLabel = dialog.querySelector('label[for="rainbow-photo-media"]');
			if (mediaLabel) { mediaLabel.textContent = isReply ? 'Photo (optional)' : 'Rainbow photo'; }
			const messageLabel = dialog.querySelector('label[for="rainbow-photo-message"]');
			if (messageLabel) { messageLabel.textContent = isReply ? 'Write your reply' : 'Short message'; }
			const messageInput = dialog.querySelector('#rainbow-photo-message');
			if (messageInput instanceof HTMLTextAreaElement) {
				messageInput.placeholder = isReply ? 'Write your reply…' : 'Where and how bright was it?';
			}
			const metadata = dialog.querySelector('[data-photo-metadata]');
			if (metadata instanceof HTMLElement) { metadata.hidden = isReply; }
			setExifStatus('');
			syncMetadataButtons();
		}, { signal });

		this.addEventListener('composer-file-change', async (event) => {
			if (!(event instanceof CustomEvent) || !event.detail) { return; }
			const replyTo = this.querySelector('form[data-composer] input[name="replyTo"]');
			if (replyTo instanceof HTMLInputElement && replyTo.value.trim() !== '') { return; }
			const file = event.detail.file instanceof File ? event.detail.file : null;
			const latInput = this.querySelector('#rainbow-post-lat');
			const lonInput = this.querySelector('#rainbow-post-lon');
			const takenInput = this.querySelector('#rainbow-post-taken');
			const takenOffsetInput = this.querySelector('form[data-composer] input[name="takenAtOffset"]');
			const fileInput = this.querySelector('#rainbow-photo-media');

			setMetadataMode('client');
			if (!file) {
				if (takenOffsetInput instanceof HTMLInputElement) { takenOffsetInput.value = ''; }
				setExifStatus('');
				syncMetadataButtons();
				return;
			}
			if (event.detail.error) {
				setExifStatus('');
				return;
			}
			try {
				const meta = extractImageMetadata(await file.slice(0, EXIF_HEADER_READ_BYTES).arrayBuffer());
				const currentFile = fileInput instanceof HTMLInputElement ? fileInput.files?.[0] : null;
				if (signal.aborted || !this.isConnected || currentFile !== file) { return; }
				const hasCoords = meta.latitude !== null && meta.longitude !== null;
				const hasDate = meta.takenAtLocal !== null;
				let offsetLabel = '';
				if (hasDate && meta.takenAtOffset) {
					offsetLabel = meta.takenAtOffset === 'Z' ? ' (UTC)' : ` (UTC${meta.takenAtOffset})`;
				}
				if (latInput instanceof HTMLInputElement) { latInput.value = hasCoords ? String(meta.latitude) : ''; }
				if (lonInput instanceof HTMLInputElement) { lonInput.value = hasCoords ? String(meta.longitude) : ''; }
				if (takenInput instanceof HTMLInputElement) { takenInput.value = hasDate ? (meta.takenAtLocal ?? '') : ''; }
				if (takenOffsetInput instanceof HTMLInputElement) { takenOffsetInput.value = hasDate ? (meta.takenAtOffset ?? '') : ''; }
				if (hasCoords && hasDate) {
					setExifStatus(`Location and date/time${offsetLabel} filled from photo metadata — edit or remove below.`);
				} else if (hasCoords) {
					setExifStatus('Location filled from photo metadata — edit or remove below.');
				} else if (hasDate) {
					setExifStatus(`Date/time${offsetLabel} filled from photo metadata — edit or clear below.`);
				} else {
					setExifStatus('No location or date/time metadata found in this photo — enter them below if you’d like.');
				}
				syncMetadataButtons();
			} catch {
				setExifStatus('Could not read photo metadata — enter location and date/time below if you’d like.');
			}
		}, { signal });

		this.addEventListener('click', (event) => {
			if (!(event.target instanceof Element)) { return; }
			const removeLocation = event.target.closest('[data-remove-location]');
			if (removeLocation instanceof HTMLButtonElement) {
				const latInput = this.querySelector('#rainbow-post-lat');
				const lonInput = this.querySelector('#rainbow-post-lon');
				if (latInput instanceof HTMLInputElement) { latInput.value = ''; }
				if (lonInput instanceof HTMLInputElement) { lonInput.value = ''; }
				setMetadataMode('client');
				syncMetadataButtons();
				setExifStatus('Location removed.');
				if (latInput instanceof HTMLElement) { latInput.focus(); }
				return;
			}
			const clearTaken = event.target.closest('[data-clear-taken-at]');
			if (clearTaken instanceof HTMLButtonElement) {
				const takenInput = this.querySelector('#rainbow-post-taken');
				const takenOffsetInput = this.querySelector('form[data-composer] input[name="takenAtOffset"]');
				if (takenInput instanceof HTMLInputElement) { takenInput.value = ''; }
				if (takenOffsetInput instanceof HTMLInputElement) { takenOffsetInput.value = ''; }
				setMetadataMode('client');
				syncMetadataButtons();
				setExifStatus('Date and time cleared.');
				if (takenInput instanceof HTMLElement) { takenInput.focus(); }
				return;
			}
			const useLocation = event.target.closest('[data-use-current-location]');
			if (useLocation instanceof HTMLButtonElement) {
				if (!('geolocation' in navigator)) {
					setExifStatus('Location unavailable — enter latitude and longitude manually.');
					return;
				}
				useLocation.disabled = true;
				setExifStatus('Finding your location…');
				navigator.geolocation.getCurrentPosition((position) => {
					useLocation.disabled = false;
					if (signal.aborted || !this.isConnected) { return; }
					const latInput = this.querySelector('#rainbow-post-lat');
					const lonInput = this.querySelector('#rainbow-post-lon');
					const lat = Math.round(position.coords.latitude * 10000) / 10000;
					const lon = Math.round(position.coords.longitude * 10000) / 10000;
					if (latInput instanceof HTMLInputElement) { latInput.value = String(lat); }
					if (lonInput instanceof HTMLInputElement) { lonInput.value = String(lon); }
					setMetadataMode('client');
					syncMetadataButtons();
					setExifStatus('Current location filled in — edit or remove below.');
				}, () => {
					useLocation.disabled = false;
					if (signal.aborted || !this.isConnected) { return; }
					setExifStatus('Location unavailable — enter latitude and longitude manually.');
				}, { enableHighAccuracy: false, timeout: 10000 });
			}
		}, { signal });

		this.addEventListener('input', (event) => {
			if (!(event.target instanceof Element)) { return; }
			if (event.target.matches('#rainbow-post-lat, #rainbow-post-lon, #rainbow-post-taken')) {
				setMetadataMode('client');
				syncMetadataButtons();
			}
		}, { signal });

		syncMetadataButtons();
	}
}

if (!customElements.get('rainbow-hour')) {
	customElements.define('rainbow-hour', RainbowHour);
}
