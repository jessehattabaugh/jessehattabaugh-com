/** Pointer gestures enhance the server's map and GET form. No map SDK or API
 * endpoint is needed: tiles and search affordances come from the rendered HTML. */
import { swapFragment } from '../../enhance/fragments.js';
const namespace = 'http://www.w3.org/2000/svg';

class SlippyMapController {
	/** @type {HTMLElement} */
	#host;
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {AbortController | null} */
	#request = null;
	/** @type {ResizeObserver | null} */
	#observer = null;
	/** @type {HTMLElement | null} */
	#region = null;
	/** @type {SVGSVGElement | null} */
	#svg = null;
	/** @type {HTMLFormElement | null} */
	#form = null;
	/** @type {Element | null} */
	#tiles = null;
	/** @type {Element | null} */
	#features = null;
	/** @type {URL | null} */
	#tileURL = null;
	/** @type {DOMRect | null} */
	#rect = null;
	#rectDirty = true;
	#initialZoom = 0;
	#initialX = 0;
	#initialY = 0;
	#zoom = 0;
	#x = 0;
	#y = 0;
	#width = 768;
	#height = 512;
	#timer = 0;
	#raf = 0;
	#moved = false;
	#dragging = false;
	/** @type {Map<number, {x: number, y: number}>} */
	#pointers = new Map();
	/** @type {Map<string, SVGImageElement>} */
	#images = new Map();

	/** @param {HTMLElement} host */
	constructor(host) {
		this.#host = host;
	}

	connect() {
		this.disconnect();
		if (!('PointerEvent' in window) || !('fetch' in window) || !('FormData' in window)) { return; }
		const region = this.#host.querySelector('[data-map]');
		const svg = region?.querySelector('svg');
		const form = region?.querySelector('[data-map-form]');
		const tiles = svg?.querySelector('[data-map-tiles]');
		const features = svg?.querySelector('[data-map-features]');
		const source = tiles?.querySelector('image')?.getAttribute('href');
		if (!(region instanceof HTMLElement) || !(svg instanceof SVGSVGElement) || !(form instanceof HTMLFormElement) || !tiles || !features || !source) { return; }

		this.#region = region;
		this.#svg = svg;
		this.#form = form;
		this.#tiles = tiles;
		this.#features = features;
		this.#tileURL = new URL(source);
		this.#pointers.clear();
		this.#images.clear();
		this.#moved = false;
		this.#dragging = false;
		this.#rect = null;
		this.#rectDirty = true;

		// Reuse existing SSR tile elements so initial upgrade never flashes blank tiles.
		const tileKeyRe = /(\d+\/\d+\/\d+)\.png$/;
		for (const image of tiles.querySelectorAll('image')) {
			const match = tileKeyRe.exec(image.getAttribute('href') ?? '');
			if (match) { this.#images.set(match[1], image); }
		}

		const values = new FormData(form);
		this.#initialZoom = Number(values.get('zoom'));
		this.#zoom = this.#initialZoom;
		const world = 256 * 2 ** this.#zoom;
		const sine = Math.sin(Number(values.get('lat')) * Math.PI / 180);
		this.#initialX = (Number(values.get('lon')) + 180) / 360 * world;
		this.#initialY = (.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * world;
		this.#x = this.#initialX;
		this.#y = this.#initialY;

		this.#request = new AbortController();
		const { signal } = (this.#connection = new AbortController());
		const options = { signal };
		svg.dataset.slippy = 'true';

		svg.addEventListener('pointerdown', (event) => { this.#onPointerDown(event); }, options);
		svg.addEventListener('pointermove', (event) => { this.#onPointerMove(event); }, options);
		const onPointerUp = (/** @type {PointerEvent} */ event) => { this.#onPointerUp(event); };
		window.addEventListener('pointerup', onPointerUp, options);
		window.addEventListener('pointercancel', onPointerUp, options);
		window.addEventListener('scroll', () => { this.#rectDirty = true; }, { ...options, passive: true });
		svg.addEventListener('click', (event) => {
			if (this.#moved && event.detail > 0) { event.preventDefault(); event.stopPropagation(); }
		}, { ...options, capture: true });
		svg.addEventListener('wheel', (event) => {
			event.preventDefault();
			this.#cancelPending();
			const bounds = this.#getBounds();
			this.#magnify(this.#zoom - Math.sign(event.deltaY), event.clientX - bounds.left, event.clientY - bounds.top, true);
			this.#settle();
		}, { ...options, passive: false });
		svg.addEventListener('dblclick', (event) => {
			if (event.target instanceof Element && event.target.closest('a')) { return; }
			event.preventDefault();
			this.#cancelPending();
			const bounds = this.#getBounds();
			this.#magnify(this.#zoom + 1, event.clientX - bounds.left, event.clientY - bounds.top, true);
			this.#settle();
		}, options);
		svg.addEventListener('keydown', (event) => {
			if (event.target !== svg || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-'].includes(event.key)) { return; }
			event.preventDefault();
			this.#cancelPending();
			if (['+', '=', '-'].includes(event.key)) {
				this.#magnify(this.#zoom + (event.key === '-' ? -1 : 1), this.#width / 2, this.#height / 2, true);
			} else {
				if (event.key === 'ArrowRight') { this.#x += this.#width / 2; }
				if (event.key === 'ArrowLeft') { this.#x -= this.#width / 2; }
				if (event.key === 'ArrowDown') { this.#y += this.#height / 2; }
				if (event.key === 'ArrowUp') { this.#y -= this.#height / 2; }
				this.#scheduleDraw();
			}
			this.#settle();
		}, options);

		this.#observer = new ResizeObserver((entries) => {
			const [entry] = entries;
			if (!entry) { return; }
			const { width, height } = entry.contentRect;
			if (width <= 0 || height <= 0) { return; }
			this.#rectDirty = true;
			if (width === this.#width && height === this.#height && svg.getAttribute('viewBox') === `0 0 ${width} ${height}`) { return; }
			this.#width = width;
			this.#height = height;
			svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
			this.#scheduleDraw();
		});
		this.#observer.observe(svg);
	}

	disconnect() {
		this.#connection?.abort();
		this.#connection = null;
		this.#request?.abort();
		this.#request = null;
		this.#observer?.disconnect();
		this.#observer = null;
		clearTimeout(this.#timer);
		this.#timer = 0;
		cancelAnimationFrame(this.#raf);
		this.#raf = 0;
		this.#pointers.clear();
		this.#dragging = false;
	}

	#getBounds() {
		if (!this.#rect || this.#rectDirty) {
			if (!this.#svg) { return new DOMRect(0, 0, this.#width, this.#height); }
			this.#rect = this.#svg.getBoundingClientRect();
			this.#rectDirty = false;
		}
		return this.#rect;
	}

	#cancelPending() {
		clearTimeout(this.#timer);
		this.#request?.abort();
		this.#request = new AbortController();
	}

	#settle() {
		clearTimeout(this.#timer);
		this.#timer = window.setTimeout(() => { void this.#refresh(); }, 350);
	}

	#scheduleDraw() {
		if (this.#raf) { return; }
		this.#raf = requestAnimationFrame(() => {
			this.#raf = 0;
			this.#draw();
		});
	}

	#draw() {
		const tiles = this.#tiles;
		const features = this.#features;
		const tileURL = this.#tileURL;
		if (!tiles || !features || !tileURL) { return; }
		const size = 256 * 2 ** this.#zoom;
		this.#x = ((this.#x % size) + size) % size;
		this.#y = Math.max(.00164 * size, Math.min(.99836 * size, this.#y));
		const left = this.#x - this.#width / 2;
		const top = this.#y - this.#height / 2;
		const tileZoom = Math.round(this.#zoom);
		const scale = 2 ** (this.#zoom - tileZoom);
		const edge = 256 * scale;
		const count = 2 ** tileZoom;
		const visible = new Set();
		for (let row = Math.floor(top / edge); row <= Math.floor((top + this.#height) / edge); row++) {
			if (row < 0 || row >= count) { continue; }
			for (let column = Math.floor(left / edge); column <= Math.floor((left + this.#width) / edge); column++) {
				const wrappedCol = ((column % count) + count) % count;
				const key = `${tileZoom}/${wrappedCol}/${row}`;
				visible.add(key);
				let tile = this.#images.get(key);
				if (!tile) {
					tile = document.createElementNS(namespace, 'image');
					const url = new URL(tileURL);
					url.pathname = url.pathname.replace(/\d+\/\d+\/\d+\.png$/, `${tileZoom}/${wrappedCol}/${row}.png`);
					tile.setAttribute('href', url.href);
					this.#images.set(key, tile);
					tiles.append(tile);
				}
				tile.setAttribute('x', String(column * edge - left));
				tile.setAttribute('y', String(row * edge - top));
				tile.setAttribute('width', String(edge + .5));
				tile.setAttribute('height', String(edge + .5));
			}
		}
		for (const [key, tile] of this.#images) {
			if (!visible.has(key)) { tile.remove(); this.#images.delete(key); }
		}
		const scaleFromInitial = 2 ** (this.#zoom - this.#initialZoom);
		// Wrap overlays alongside the nearest copy of the world at the date line.
		const offset = Math.round((this.#x - this.#initialX * scaleFromInitial) / size) * size;
		features.setAttribute('transform', `translate(${this.#width / 2 - this.#x + (this.#initialX - 384) * scaleFromInitial + offset} ${this.#height / 2 - this.#y + (this.#initialY - 256) * scaleFromInitial}) scale(${scaleFromInitial})`);
	}

	/** @param {number} next @param {number} [anchorX] @param {number} [anchorY] @param {boolean} [defer] */
	#magnify(next, anchorX = this.#width / 2, anchorY = this.#height / 2, defer = false) {
		const bounded = Math.max(3, Math.min(16, next));
		const scale = 2 ** (bounded - this.#zoom);
		this.#x = (this.#x + anchorX - this.#width / 2) * scale - anchorX + this.#width / 2;
		this.#y = (this.#y + anchorY - this.#height / 2) * scale - anchorY + this.#height / 2;
		this.#zoom = bounded;
		if (defer) { this.#scheduleDraw(); } else { this.#draw(); }
	}

	/** @param {PointerEvent} event */
	#onPointerDown(event) {
		if (event.button !== 0 || !this.#svg) { return; }
		this.#cancelPending();
		if (!this.#pointers.size) {
			this.#moved = false;
			this.#dragging = false;
			this.#rect = this.#svg.getBoundingClientRect();
			this.#rectDirty = false;
		}
		this.#pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
	}

	/** @param {PointerEvent} event */
	#onPointerMove(event) {
		const previous = this.#pointers.get(event.pointerId);
		if (!previous || !this.#svg) { return; }
		const dx = event.clientX - previous.x;
		const dy = event.clientY - previous.y;
		if (!this.#moved && Math.hypot(dx, dy) < 4) { return; }
		this.#moved = true;
		if (!this.#dragging) {
			this.#dragging = true;
			this.#svg.setPointerCapture(event.pointerId);
			this.#svg.dataset.dragging = 'true';
		}
		let other = null;
		if (this.#pointers.size > 1) {
			for (const [id, point] of this.#pointers) {
				if (id !== event.pointerId) { other = point; break; }
			}
		}
		if (other) {
			const before = Math.hypot(previous.x - other.x, previous.y - other.y);
			const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
			const bounds = this.#getBounds();
			if (before > 0 && after > 0) {
				this.#magnify(this.#zoom + Math.log2(after / before), (previous.x + other.x) / 2 - bounds.left, (previous.y + other.y) / 2 - bounds.top, true);
			}
		}
		this.#x -= dx / (other ? 2 : 1);
		this.#y -= dy / (other ? 2 : 1);
		this.#pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		this.#scheduleDraw();
	}

	/** @param {PointerEvent} event */
	#onPointerUp(event) {
		if (!this.#pointers.delete(event.pointerId) || !this.#svg) { return; }
		if (this.#svg.hasPointerCapture(event.pointerId)) { this.#svg.releasePointerCapture(event.pointerId); }
		if (!this.#pointers.size) {
			this.#dragging = false;
			delete this.#svg.dataset.dragging;
			if (this.#moved) {
				this.#magnify(Math.round(this.#zoom), this.#width / 2, this.#height / 2, true);
				this.#settle();
				window.setTimeout(() => { if (!this.#pointers.size) { this.#moved = false; } }, 0);
			}
		}
	}

	async #refresh() {
		const form = this.#form;
		const region = this.#region;
		const request = this.#request;
		if (!form?.isConnected || !region || !request) { return; }
		const size = 256 * 2 ** this.#zoom;
		const next = {
			lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * this.#y / size))) * 180 / Math.PI,
			lon: this.#x / size * 360 - 180,
			zoom: Math.round(this.#zoom),
		};
		for (const [name, value] of Object.entries(next)) {
			const input = form.elements.namedItem(name);
			if (input instanceof HTMLInputElement) { input.value = String(value); }
		}
		const { signal } = request;
		try {
			const target = document.querySelector(form.getAttribute('data-target') ?? '');
			if (!target) { throw new Error('Missing map target'); }
			const focused = document.activeElement === this.#svg;
			const busyStatus = region.querySelector('[data-map-busy]');
			region.setAttribute('aria-busy', 'true');
			if (busyStatus instanceof HTMLElement) { busyStatus.hidden = false; }
			await swapFragment(form.getAttribute('action') ?? '', {
				target,
				method: form.method,
				body: new FormData(form),
				signal,
				requireOk: true,
				allowRedirect: false,
				canSwap: () => { return form.isConnected; },
				onAfterSwap: () => {
					if (!focused) { return; }
					const nextMap = document.querySelector('[data-map] > svg');
					if (nextMap instanceof SVGSVGElement) {
						nextMap.setAttribute('tabindex', '0');
						nextMap.focus({ preventScroll: true });
					}
				},
			});
		} catch {
			if (!signal.aborted && form.isConnected) { HTMLFormElement.prototype.submit.call(form); }
		} finally {
			if (this.#request?.signal === signal && region.isConnected) {
				region.removeAttribute('aria-busy');
				const busyStatus = region.querySelector('[data-map-busy]');
				if (busyStatus instanceof HTMLElement) { busyStatus.hidden = true; }
			}
		}
	}
}

/**
 * Mount slippy-tile panning, pinch/wheel zoom, and keyboard navigation onto a `<lightsfinder-map>` host.
 * @param {HTMLElement} host
 * @returns {() => void} Teardown callback for `disconnectedCallback`.
 */
export function mountLightsfinderMap(host) {
	const controller = new SlippyMapController(host);
	controller.connect();
	return () => { controller.disconnect(); };
}
