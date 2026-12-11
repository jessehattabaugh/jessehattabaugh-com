/** Location and alerts enhance the server's coordinate form and sky report. */
import '../../enhance/push.js';
import { saveLocation, clearLocation } from './storage.js';
import { sunPosition } from '../../../shared/rainbow-hour/solar.js';
import { registerAppWorker } from '../../enhance/worker.js';

void registerAppWorker();

/**
 * Enhances the Rainbow Hour form with browser geolocation, live sun altitude readout, and coarse location storage for push alerts.
 * @markup data-locate - Button triggering geolocation lookup to fill latitude and longitude inputs.
 * @markup data-location - Status region announcing geolocation progress and failures.
 * @markup data-sun - Status region updated with the sun's current altitude above the horizon.
 * @listens push-before-subscribe - Validates coordinates, stores them locally in IndexedDB, and attaches rounded coordinates to the subscription POST.
 * @listens push-unsubscribe - Clears stored local coordinates when push alerts are disabled.
 */
export class RainbowHour extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#timer = 0;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const locate = this.querySelector('[data-locate]');
		if (locate instanceof HTMLButtonElement && 'geolocation' in navigator) {
			locate.hidden = false;
			locate.addEventListener('click', () => {
				const status = this.querySelector('[data-location]');
				if (status) { status.textContent = 'Finding your location…'; }
				navigator.geolocation.getCurrentPosition((position) => {
					if (signal.aborted || !this.isConnected) { return; }
					const lat = this.querySelector('#lat');
					const lon = this.querySelector('#lon');
					if (lat instanceof HTMLInputElement && lon instanceof HTMLInputElement) {
						lat.value = String(Math.round(position.coords.latitude * 100) / 100);
						lon.value = String(Math.round(position.coords.longitude * 100) / 100);
					}
					if (status) { status.textContent = 'Location ready. Choose a sky check or rainbow windows.'; }
					this.#readout();
				}, () => {
					if (signal.aborted || !this.isConnected) { return; }
					if (status) { status.textContent = 'Location unavailable — enter coordinates instead.'; }
				}, { enableHighAccuracy: false, timeout: 10000 });
			}, { signal });
		}
		this.addEventListener('input', () => { this.#readout(); }, { signal });
		this.addEventListener('push-before-subscribe', (event) => {
			if (!(event instanceof CustomEvent) || !event.detail) { return; }
			const coords = this.#coordinates();
			if (!coords) {
				event.preventDefault();
				event.detail.error = 'Enter valid coordinates before enabling alerts.';
				return;
			}
			event.detail.tasks.push(saveLocation(coords));
			Object.assign(event.detail.fields, {
				latitude: String(coords.latitude),
				longitude: String(coords.longitude),
				timezone: coords.timezone,
			});
		}, { signal });
		this.addEventListener('push-unsubscribe', (event) => {
			if (event instanceof CustomEvent && Array.isArray(event.detail?.tasks)) {
				event.detail.tasks.push(clearLocation());
			}
		}, { signal });
		document.addEventListener('visibilitychange', () => {
			this.#syncTimer();
			if (!document.hidden) { this.#readout(); }
		}, { signal });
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

	#coordinates() {
		const lat = this.querySelector('#lat');
		const lon = this.querySelector('#lon');
		if (!(lat instanceof HTMLInputElement) || !(lon instanceof HTMLInputElement) || !lat.value || !lon.value || !lat.checkValidity() || !lon.checkValidity()) {
			return null;
		}
		return {
			latitude: Math.round(Number(lat.value) * 100) / 100,
			longitude: Math.round(Number(lon.value) * 100) / 100,
			timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
		};
	}

	#readout() {
		const coords = this.#coordinates();
		const status = this.querySelector('[data-sun]');
		if (status) {
			status.textContent = coords ? `Sun ${Math.round(sunPosition(Date.now(), coords.latitude, coords.longitude).altitudeDeg)}° above the horizon.` : '';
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
