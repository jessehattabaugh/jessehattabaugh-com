/** Browser capabilities enhance the existing manual forms, never replace them. */
import { registerAppWorker } from '../../enhance/worker.js';

void registerAppWorker();

/** @type {Promise<typeof import('./map.js')> | null} */
let mapModule = null;

/**
 * Enhances a server-rendered Lightsfinder map region with slippy-tile dragging, pinch/wheel zoom, and keyboard navigation.
 * Lazily imports `./map.js` when mounted so non-map views never download the map controller.
 * @markup data-map - Region container wrapping the SVG map and search form.
 * @markup data-map-form - Hidden GET form carrying filter parameters and map center/zoom.
 * @markup data-map-tiles - SVG group receiving dynamically loaded street tile `<image>` elements.
 * @markup data-map-features - SVG group transformed during pan and zoom before fragment refresh.
 */
export class LightsfinderMap extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {(() => void) | null} */
	#teardown = null;

	/** @internal */
	connectedCallback() {
		this.disconnectedCallback();
		if (!('PointerEvent' in window) || !('fetch' in window) || !('FormData' in window)) { return; }
		const { signal } = (this.#connection = new AbortController());
		if (!mapModule) {
			mapModule = import('./map.js').catch((error) => {
				mapModule = null;
				throw error;
			});
		}
		mapModule.then(({ mountLightsfinderMap }) => {
			if (signal.aborted || !this.isConnected) { return; }
			this.#teardown = mountLightsfinderMap(this);
		}).catch((error) => {
			console.error('Lightsfinder map unavailable', error);
		});
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
		this.#teardown?.();
		this.#teardown = null;
	}
}

/**
 * Reveals a geolocation button inside a form and populates its `lat`/`lon` inputs from the browser.
 * @markup data-locate - Button triggering geolocation lookup.
 * @markup data-location-status - Status message announcing lookup progress or errors.
 * @markup data-locate-search - Optional attribute on the parent form to auto-submit once coordinates arrive.
 */
export class LightsfinderLocation extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		const locate = this.querySelector('[data-locate]');
		if (!(locate instanceof HTMLButtonElement)) { return; }
		const form = this.closest('form');
		const status = this.querySelector('[data-location-status]') ?? form?.querySelector('[data-location-status]');
		locate.hidden = !('geolocation' in navigator);
		if (locate.hidden) {
			if (status) { status.textContent = 'Browser location is unavailable. Use the map controls to choose an area.'; }
			return;
		}
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		locate.addEventListener('click', () => {
			if (!form) { return; }
			if (status) { status.textContent = 'Finding your location…'; }
			locate.disabled = true;
			navigator.geolocation.getCurrentPosition((position) => {
				if (signal.aborted || !form.isConnected) { return; }
				for (const [name, value] of [['lat', position.coords.latitude], ['lon', position.coords.longitude]]) {
					const input = form.elements.namedItem(String(name));
					if (input instanceof HTMLInputElement) { input.value = Number(value).toFixed(6); }
				}
				if (status) { status.textContent = 'Location ready. Your browser location will be used.'; }
				if (form.hasAttribute('data-locate-search')) { form.requestSubmit(); }
				locate.disabled = false;
			}, (error) => {
				if (signal.aborted || !form.isConnected) { return; }
				if (status) {
					status.textContent = error.code === 1
						? 'Location permission denied. Allow location access in your browser and retry, or explore with the map controls.'
						: 'Your location could not be found. Try again, or explore with the map controls.';
				}
				locate.disabled = false;
			}, { timeout: 10000, maximumAge: 60000, enableHighAccuracy: true });
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

/**
 * Reveals a sighting share button when Web Share or Clipboard is supported.
 * @markup data-share - Button triggering native share or clipboard copy.
 * @markup data-share-status - Status message reporting clipboard copy or fallback guidance.
 */
export class LightsfinderShare extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		const share = this.querySelector('[data-share]');
		if (!(share instanceof HTMLButtonElement)) { return; }
		share.hidden = !('share' in navigator || 'clipboard' in navigator);
		if (share.hidden) { return; }
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const status = this.querySelector('[data-share-status]');
		share.addEventListener('click', async () => {
			try {
				if (navigator.share) { await navigator.share({ title: document.title, url: location.href }); }
				else {
					await navigator.clipboard.writeText(location.href);
					if (status && this.isConnected) { status.textContent = 'Sighting link copied.'; }
				}
			} catch (error) {
				if (error instanceof DOMException && error.name === 'AbortError') { return; }
				if (status && this.isConnected) { status.textContent = 'Use the page address to share this sighting.'; }
			}
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

/**
 * Re-encoding rotates camera photos correctly, removes metadata, and bounds size.
 * If canvas/File APIs are unavailable, the native upload and server limit remain.
 * @markup data-upload-status - Status region in the owning form reporting resize progress or fallback errors.
 */
export class LightsfinderPhotoInput extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#resizeToken = 0;

	/** @internal */
	connectedCallback() {
		const input = this.querySelector('input[type="file"]');
		if (!(input instanceof HTMLInputElement) || !('createImageBitmap' in window) || !('DataTransfer' in window)) { return; }
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		input.addEventListener('change', async (event) => {
			const field = event.currentTarget;
			if (!(field instanceof HTMLInputElement) || !field.files?.[0]) { return; }
			const token = ++this.#resizeToken;
			const [original] = field.files;
			const status = field.form?.querySelector('[data-upload-status]');
			const submit = field.form?.querySelector('button:not([type="button"])');
			if (submit instanceof HTMLButtonElement) { submit.disabled = true; }
			/** @type {ImageBitmap | null} */
			let image = null;
			try {
				image = await createImageBitmap(original, { imageOrientation: 'from-image' });
				if (token !== this.#resizeToken || signal.aborted || !this.isConnected) { return; }
				let edge = 1400;
				let blob;
				const canvas = document.createElement('canvas');
				const context = canvas.getContext('2d');
				if (!context) { throw new Error('Canvas unavailable'); }
				for (let attempt = 0; attempt < 4; attempt++) {
					const scale = Math.min(1, edge / Math.max(image.width, image.height));
					canvas.width = Math.max(1, Math.round(image.width * scale));
					canvas.height = Math.max(1, Math.round(image.height * scale));
					context.fillStyle = '#fff';
					context.fillRect(0, 0, canvas.width, canvas.height);
					context.drawImage(image, 0, 0, canvas.width, canvas.height);
					// Re-encode at a smaller size only if the previous blob exceeds the limit.
					// eslint-disable-next-line no-await-in-loop
					blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', .82); });
					if (token !== this.#resizeToken || signal.aborted || !this.isConnected) { return; }
					if (blob && blob.size <= 750000) { break; }
					edge *= .7;
				}
				if (!blob || blob.size > 750000) { throw new Error('Photo too large'); }
				const transfer = new DataTransfer();
				transfer.items.add(new File([blob], 'lights.jpg', { type: 'image/jpeg' }));
				field.files = transfer.files;
				if (status) { status.textContent = `Photo ready · ${Math.ceil(blob.size / 1000)} KB. Location metadata removed.`; }
			} catch {
				if (status && token === this.#resizeToken && !signal.aborted && this.isConnected) {
					status.textContent = 'Automatic resizing unavailable. Choose a JPEG, PNG, or WebP up to 750 KB.';
				}
			} finally {
				image?.close();
				if (submit instanceof HTMLButtonElement && token === this.#resizeToken && !signal.aborted && this.isConnected) {
					submit.disabled = false;
				}
			}
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

if (!customElements.get('lightsfinder-location')) { customElements.define('lightsfinder-location', LightsfinderLocation); }
if (!customElements.get('lightsfinder-share')) { customElements.define('lightsfinder-share', LightsfinderShare); }
if (!customElements.get('lightsfinder-photo-input')) { customElements.define('lightsfinder-photo-input', LightsfinderPhotoInput); }
if (!customElements.get('lightsfinder-map')) { customElements.define('lightsfinder-map', LightsfinderMap); }
