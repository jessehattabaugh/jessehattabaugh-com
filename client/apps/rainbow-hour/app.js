/** Progressive enhancement for Rainbow Hour: geolocation CTA, localStorage memory, local time formatting, and push location sync. */
import '../../enhance/push.js';
import { swapFragment } from '../../enhance/fragments.js';
import { saveLocation, clearLocation } from './storage.js';
import { sunPosition } from '../../../shared/rainbow-hour/solar.js';
import {
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	parseMaxSunAngle,
	normalizeMaxSunAngle,
	formatMaxAngleHint,
} from '../../../shared/rainbow-hour/rainbow.js';
import { registerAppWorker } from '../../enhance/worker.js';

void registerAppWorker();

const LOCATION_STORAGE_KEY = 'rainbow-hour:location';
const PUSH_LOCATION_STORAGE_KEY = 'rainbow-hour:push-location';

/** @param {number} value */
function roundCoord(value) {
	return Math.round(value * 100) / 100;
}

function currentTimezone() {
	return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** @param {string} key @returns {{ latitude: number, longitude: number, timezone: string, maxSunAngle: number } | null} */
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
		return { latitude, longitude, timezone, maxSunAngle: normalizeMaxSunAngle(parsed?.maxSunAngle) };
	} catch {
		return null;
	}
}

/** @param {string} key @param {{ latitude: number, longitude: number, timezone: string, maxSunAngle?: number }} value */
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

/**
 * Enhances the Rainbow Hour experience with one-click geolocation, saved location auto-loading, manual form toggling, local time formatting, live sun readout, and push alert coordinates.
 * @attribute {string} data-lat - Active latitude rendered by the server for the current forecast.
 * @attribute {string} data-lon - Active longitude rendered by the server for the current forecast.
 * @attribute {string} data-max-angle - Active maximum sun altitude (degrees) rendered by the server.
 * @markup data-check-rainbow - Primary CTA button ("Is it Rainbow Hour?") that resolves geolocation and loads the forecast.
 * @markup data-update-location - Secondary button that refreshes coordinates from browser geolocation.
 * @markup data-manual-toggle - Link toggling visibility of the manual latitude/longitude form.
 * @markup data-manual-form - Container for the manual latitude/longitude form.
 * @markup data-angle-form - Form for customizing the maximum sun angle.
 * @markup data-angle-hint - Live hint text describing window length and minimum rainbow arc height for the chosen angle.
 * @markup data-location - Status region announcing geolocation progress, auto-loading, and errors.
 * @markup data-sun - Status region updated with the sun's current altitude above the horizon.
 * @markup data-local-time - Time elements upgraded from UTC to the browser's local timezone.
 * @listens push-before-subscribe - Validates active coordinates, saves coarse coordinates to IndexedDB, and attaches them to the push subscription POST.
 * @listens push-unsubscribe - Clears stored push coordinates from IndexedDB when alerts are disabled.
 * @listens push-change - Syncs updated coordinates to an active push subscription when the user changes location.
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
					container.dataset.open = 'true';
					const latInput = container.querySelector('#lat');
					if (latInput instanceof HTMLElement) { latInput.focus(); }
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
			const coords = this.#activeCoordinates();
			if (!coords) {
				event.preventDefault();
				event.detail.error = 'Choose a location before enabling Rainbow Hour notifications.';
				return;
			}
			const rounded = {
				latitude: roundCoord(coords.latitude),
				longitude: roundCoord(coords.longitude),
				timezone: coords.timezone,
				maxSunAngle: normalizeMaxSunAngle(coords.maxSunAngle),
			};
			writeStoredLocation(PUSH_LOCATION_STORAGE_KEY, rounded);
			event.detail.tasks.push(saveLocation(rounded));
			Object.assign(event.detail.fields, {
				latitude: String(rounded.latitude),
				longitude: String(rounded.longitude),
				timezone: rounded.timezone,
				maxAngle: String(rounded.maxSunAngle),
			});
		}, { signal });

		this.addEventListener('push-unsubscribe', (event) => {
			removeStoredLocation(PUSH_LOCATION_STORAGE_KEY);
			if (event instanceof CustomEvent && Array.isArray(event.detail?.tasks)) {
				event.detail.tasks.push(clearLocation());
			}
		}, { signal });

		this.addEventListener('push-change', (event) => {
			if (!(event instanceof CustomEvent) || !event.detail?.subscribed) { return; }
			const coords = this.#activeCoordinates();
			if (!coords) { return; }
			const rounded = {
				latitude: roundCoord(coords.latitude),
				longitude: roundCoord(coords.longitude),
				timezone: coords.timezone,
				maxSunAngle: normalizeMaxSunAngle(coords.maxSunAngle),
			};
			const previous = readStoredLocation(PUSH_LOCATION_STORAGE_KEY);
			if (previous && (previous.latitude !== rounded.latitude || previous.longitude !== rounded.longitude || previous.timezone !== rounded.timezone || previous.maxSunAngle !== rounded.maxSunAngle)) {
				void this.#syncPushLocation(rounded, signal);
			}
		}, { signal });

		document.addEventListener('visibilitychange', () => {
			this.#syncTimer();
			if (!document.hidden) { this.#readout(); }
		}, { signal });

		const active = this.#datasetCoordinates();
		if (active) {
			this.#persistLocation(active);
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

	#formatLocalTimes() {
		const times = this.querySelectorAll('time[data-local-time]');
		if (!times.length) { return; }
		for (const el of times) {
			const iso = el.getAttribute('datetime');
			if (!iso) { continue; }
			const date = new Date(iso);
			if (Number.isNaN(date.getTime())) { continue; }
			const mode = el.getAttribute('data-local-time');
			el.textContent = new Intl.DateTimeFormat(
				undefined,
				mode === 'datetime'
					? { dateStyle: 'medium', timeStyle: 'short' }
					: { hour: '2-digit', minute: '2-digit' },
			).format(date);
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

	#datasetMaxAngle() {
		const raw = this.dataset.maxAngle;
		if (raw === undefined || raw === '') {
			return null;
		}
		return parseMaxSunAngle(raw);
	}

	#inputMaxAngle() {
		const input = this.querySelector('#max-angle');
		if (!(input instanceof HTMLInputElement)) {
			return null;
		}
		return parseMaxSunAngle(input.value);
	}

	#activeMaxAngle() {
		return this.#datasetMaxAngle()
			?? this.#inputMaxAngle()
			?? readStoredLocation(LOCATION_STORAGE_KEY)?.maxSunAngle
			?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG;
	}

	#datasetCoordinates() {
		const rawLat = this.dataset.lat;
		const rawLon = this.dataset.lon;
		if (rawLat === undefined || rawLon === undefined || rawLat === '' || rawLon === '') {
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
			maxSunAngle: this.#datasetMaxAngle() ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
		};
	}

	#inputCoordinates() {
		const lat = this.querySelector('#lat');
		const lon = this.querySelector('#lon');
		if (!(lat instanceof HTMLInputElement) || !(lon instanceof HTMLInputElement) || !lat.value || !lon.value || !lat.checkValidity() || !lon.checkValidity()) {
			return null;
		}
		return {
			latitude: Number(lat.value),
			longitude: Number(lon.value),
			timezone: currentTimezone(),
			maxSunAngle: this.#activeMaxAngle(),
		};
	}

	#activeCoordinates() {
		return this.#datasetCoordinates() ?? this.#inputCoordinates() ?? readStoredLocation(LOCATION_STORAGE_KEY);
	}

	/** @param {{ latitude: number, longitude: number, timezone: string, maxSunAngle?: number }} coords */
	#persistLocation(coords) {
		const maxSunAngle = normalizeMaxSunAngle(coords.maxSunAngle);
		writeStoredLocation(LOCATION_STORAGE_KEY, { ...coords, maxSunAngle });
		void saveLocation({
			latitude: roundCoord(coords.latitude),
			longitude: roundCoord(coords.longitude),
			timezone: coords.timezone,
			maxSunAngle,
		}).catch(() => {
			return undefined;
		});
	}

	/** @param {AbortSignal} signal */
	async #locateAndLoad(signal) {
		if (!('geolocation' in navigator)) {
			this.#setLocationStatus('Location unavailable — enter your latitude and longitude manually below.');
			this.#openManualForm();
			return;
		}
		this.#setLocationStatus('Finding your location…');
		navigator.geolocation.getCurrentPosition((position) => {
			if (signal.aborted || !this.isConnected) { return; }
			const coords = {
				latitude: roundCoord(position.coords.latitude),
				longitude: roundCoord(position.coords.longitude),
				timezone: currentTimezone(),
				maxSunAngle: this.#activeMaxAngle(),
			};
			this.#persistLocation(coords);
			this.#setLocationStatus('Checking the 48-hour forecast…');
			void this.#loadForecast(coords, signal, { pushState: true });
		}, () => {
			if (signal.aborted || !this.isConnected) { return; }
			this.#setLocationStatus('Location unavailable — enter your latitude and longitude manually below.');
			this.#openManualForm();
		}, { enableHighAccuracy: false, timeout: 10000 });
	}

	/** @param {{ latitude: number, longitude: number, timezone: string, maxSunAngle?: number }} coords @param {AbortSignal} signal @param {{ pushState: boolean }} options */
	async #loadForecast(coords, signal, { pushState }) {
		const url = new URL(location.pathname, location.origin);
		url.searchParams.set('lat', String(coords.latitude));
		url.searchParams.set('lon', String(coords.longitude));
		const maxSunAngle = normalizeMaxSunAngle(coords.maxSunAngle);
		if (maxSunAngle !== RAINBOW_SUN_ALT_DEFAULT_MAX_DEG) {
			url.searchParams.set('maxAngle', String(maxSunAngle));
		}
		const target = document.querySelector('#main') ?? this.closest('main');
		if (!target) {
			location.assign(url.href);
			return;
		}
		try {
			await swapFragment(url, { target, method: 'GET', signal, pushState, focusHeading: false });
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

	/** @param {{ latitude: number, longitude: number, timezone: string, maxSunAngle: number }} rounded @param {AbortSignal} signal */
	async #syncPushLocation(rounded, signal) {
		try {
			const form = this.querySelector('push-subscription form');
			if (!(form instanceof HTMLFormElement)) { return; }
			const reg = await registerAppWorker();
			const subscription = await reg?.pushManager.getSubscription();
			if (!subscription || signal.aborted || !this.isConnected) { return; }
			const body = new FormData(form);
			body.set('endpoint', subscription.endpoint);
			body.set('operation', 'subscribe');
			const { keys } = subscription.toJSON();
			body.set('p256dh', keys?.p256dh ?? '');
			body.set('auth', keys?.auth ?? '');
			body.set('latitude', String(rounded.latitude));
			body.set('longitude', String(rounded.longitude));
			body.set('timezone', rounded.timezone);
			body.set('maxAngle', String(rounded.maxSunAngle));
			const response = await fetch(form.getAttribute('action') ?? '', {
				method: form.getAttribute('method') ?? 'post',
				body,
				signal,
			});
			if (response.ok && response.redirected) {
				writeStoredLocation(PUSH_LOCATION_STORAGE_KEY, rounded);
				await saveLocation(rounded).catch(() => { return undefined; });
			}
		} catch {
			// Best-effort sync; user can still toggle notifications explicitly.
		}
	}

	#readout() {
		const coords = this.#inputCoordinates() ?? this.#datasetCoordinates();
		const status = this.querySelector('[data-sun]');
		if (status) {
			status.textContent = coords
				? `Sun ${Math.round(sunPosition(Date.now(), coords.latitude, coords.longitude).altitudeDeg)}° above the horizon.`
				: '';
		}
		const angleHint = this.querySelector('[data-angle-hint]');
		const angle = this.#inputMaxAngle();
		if (angleHint && angle !== null) {
			angleHint.textContent = formatMaxAngleHint(angle);
		}
	}

	#syncTimer() {
		if (!this.isConnected || document.hidden) {
			if (this.#timer) { clearInterval(this.#timer); this.#timer = 0; }
		} else if (!this.#timer) {
			this.#timer = window.setInterval(() => { this.#readout(); }, 60000);
		}
	}
}

if (!customElements.get('rainbow-hour')) {
	customElements.define('rainbow-hour', RainbowHour);
}
