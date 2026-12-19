/** Pointer gestures enhance the server's map and GET form. No map SDK or API
 * endpoint is needed: tiles and search affordances come from the rendered HTML. */
import { swapFragment } from '../../enhance/fragments.js';
const namespace = 'http://www.w3.org/2000/svg';

/**
 * Enhances a server-rendered Lightsfinder map region with slippy-tile dragging, pinch/wheel zoom, and keyboard navigation.
 * @markup data-map - Region container wrapping the SVG map and search form.
 * @markup data-map-form - Hidden GET form carrying filter parameters and map center/zoom.
 * @markup data-map-tiles - SVG group receiving dynamically loaded street tile `<image>` elements.
 * @markup data-map-features - SVG group transformed during pan and zoom before fragment refresh.
 */
export class LightsfinderMap extends HTMLElement {
	/** @type {(() => void) | null} */
	#dispose = null;

	/** @internal */
	connectedCallback() {
		this.#dispose?.();
		this.#dispose = null;
		if (!('PointerEvent' in window) || !('fetch' in window) || !('FormData' in window) || !('startViewTransition' in document)) { return; }
		const foundregion = this.querySelector('[data-map]');
		const foundsvg = foundregion?.querySelector('svg');
		const foundform = foundregion?.querySelector('[data-map-form]');
		const foundtiles = foundsvg?.querySelector('[data-map-tiles]');
		const foundfeatures = foundsvg?.querySelector('[data-map-features]');
		const source = foundtiles?.querySelector('image')?.getAttribute('href');
		if (!(foundregion instanceof HTMLElement) || !(foundsvg instanceof SVGSVGElement) || !(foundform instanceof HTMLFormElement) || !foundtiles || !foundfeatures || !source) { return; }
		const region = foundregion;
		const svg = foundsvg;
		const form = foundform;
		const tiles = foundtiles;
		const features = foundfeatures;
		const tileURL = new URL(source);
		const values = new FormData(form);
		const initialZoom = Number(values.get('zoom'));
		let zoom = initialZoom;
		const world = 256 * 2 ** zoom;
		const sine = Math.sin(Number(values.get('lat')) * Math.PI / 180);
		const initial = { x: (Number(values.get('lon')) + 180) / 360 * world, y: (.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * world };
		let { x, y } = initial;
		let width = 768, height = 512, timer = 0, raf = 0, moved = false;
		let rect = svg.getBoundingClientRect();
		let rectDirty = false;
		let request = new AbortController();
		const lifetime = new AbortController();
		const options = { signal: lifetime.signal };
		/** @type {Map<number, {x: number, y: number}>} */
		const pointers = new Map();
		/** @type {Map<string, SVGImageElement>} */
		const images = new Map();
		tiles.replaceChildren();
		svg.dataset.slippy = 'true';
		function draw() {
			if (raf) { cancelAnimationFrame(raf); raf = 0; }
			const size = 256 * 2 ** zoom;
			x = ((x % size) + size) % size;
			y = Math.max(.00164 * size, Math.min(.99836 * size, y));
			const left = x - width / 2, top = y - height / 2;
			const tileZoom = Math.round(zoom), scale = 2 ** (zoom - tileZoom), edge = 256 * scale, count = 2 ** tileZoom;
			const visible = new Set();
			for (let row = Math.floor(top / edge); row <= Math.floor((top + height) / edge); row++) {
				if (row < 0 || row >= count) { continue; }
				for (let column = Math.floor(left / edge); column <= Math.floor((left + width) / edge); column++) {
					const key = `${tileZoom}/${column}/${row}`; visible.add(key);
					let tile = images.get(key);
					if (!tile) {
						tile = document.createElementNS(namespace, 'image');
						const url = new URL(tileURL);
						url.pathname = url.pathname.replace(/\d+\/\d+\/\d+\.png$/, `${tileZoom}/${((column % count) + count) % count}/${row}.png`);
						tile.setAttribute('href', url.href); images.set(key, tile); tiles.append(tile);
					}
					tile.setAttribute('x', String(column * edge - left)); tile.setAttribute('y', String(row * edge - top));
					tile.setAttribute('width', String(edge + .5)); tile.setAttribute('height', String(edge + .5));
				}
			}
			for (const [key, tile] of images) { if (!visible.has(key)) { tile.remove(); images.delete(key); } }
			const scaleFromInitial = 2 ** (zoom - initialZoom);
			// Wrap overlays alongside the nearest copy of the world at the date line.
			const offset = Math.round((x - initial.x * scaleFromInitial) / size) * size;
			features.setAttribute('transform', `translate(${width / 2 - x + (initial.x - 384) * scaleFromInitial + offset} ${height / 2 - y + (initial.y - 256) * scaleFromInitial}) scale(${scaleFromInitial})`);
		}
		function scheduleDraw() {
			if (raf) { return; }
			raf = requestAnimationFrame(() => {
				raf = 0;
				draw();
			});
		}
		function getBounds() {
			if (rectDirty) {
				rect = svg.getBoundingClientRect();
				rectDirty = false;
			}
			return rect;
		}
		function resize() {
			rect = svg.getBoundingClientRect();
			rectDirty = false;
			({ width, height } = rect);
			svg.setAttribute('viewBox', `0 0 ${width} ${height}`); draw();
		}
		function cancelPending() { clearTimeout(timer); request.abort(); request = new AbortController(); }
		async function refresh() {
			if (!form.isConnected) { return; }
			const size = 256 * 2 ** zoom;
			const next = { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI, lon: x / size * 360 - 180, zoom: Math.round(zoom) };
			for (const [name, value] of Object.entries(next)) {
				const input = form.elements.namedItem(name); if (input instanceof HTMLInputElement) { input.value = String(value); }
			}
			const { signal } = request;
			try {
				const target = document.querySelector(form.getAttribute('data-target') ?? '');
				if (!target) { throw new Error('Missing map target'); }
				const focused = document.activeElement === svg;
				region.setAttribute('aria-busy', 'true');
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
				if (request.signal === signal && region.isConnected) { region.removeAttribute('aria-busy'); }
			}
		}
		function settle() {
			clearTimeout(timer);
			timer = window.setTimeout(() => { void refresh(); }, 350);
		}
		/** @param {number} next @param {number} [anchorX] @param {number} [anchorY] @param {boolean} [defer] */
		function magnify(next, anchorX = width / 2, anchorY = height / 2, defer = false) {
			const bounded = Math.max(3, Math.min(16, next)), scale = 2 ** (bounded - zoom);
			x = (x + anchorX - width / 2) * scale - anchorX + width / 2;
			y = (y + anchorY - height / 2) * scale - anchorY + height / 2;
			zoom = bounded;
			if (defer) { scheduleDraw(); } else { draw(); }
		}
		/** @param {PointerEvent} event */
		function down(event) {
			if (event.button !== 0) { return; }
			cancelPending();
			if (!pointers.size) { moved = false; rect = svg.getBoundingClientRect(); rectDirty = false; }
			pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
		}
		svg.addEventListener('pointerdown', down, options);
		svg.addEventListener('pointermove', (event) => {
			const previous = pointers.get(event.pointerId); if (!previous) { return; }
			const dx = event.clientX - previous.x, dy = event.clientY - previous.y;
			if (!moved && Math.hypot(dx, dy) < 4) { return; }
			moved = true; svg.setPointerCapture(event.pointerId); svg.dataset.dragging = 'true';
			const other = [...pointers.entries()].find(([id]) => { return id !== event.pointerId; })?.[1];
			if (other) {
				const before = Math.hypot(previous.x - other.x, previous.y - other.y), after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
				const bounds = getBounds();
				if (before > 0 && after > 0) { magnify(zoom + Math.log2(after / before), (previous.x + other.x) / 2 - bounds.left, (previous.y + other.y) / 2 - bounds.top, true); }
			}
			x -= dx / (other ? 2 : 1); y -= dy / (other ? 2 : 1);
			pointers.set(event.pointerId, { x: event.clientX, y: event.clientY }); scheduleDraw();
		}, options);
		/** @param {PointerEvent} event */
		function up(event) {
			if (!pointers.delete(event.pointerId)) { return; }
			if (svg.hasPointerCapture(event.pointerId)) { svg.releasePointerCapture(event.pointerId); }
			if (!pointers.size) { delete svg.dataset.dragging; if (moved) { magnify(Math.round(zoom)); settle(); window.setTimeout(() => { if (!pointers.size) { moved = false; } }, 0); } }
		}
		window.addEventListener('pointerup', up, options);
		window.addEventListener('pointercancel', up, options);
		window.addEventListener('scroll', () => { rectDirty = true; }, { ...options, passive: true });
		svg.addEventListener('click', (event) => { if (moved && event.detail > 0) { event.preventDefault(); event.stopPropagation(); } }, { ...options, capture: true });
		svg.addEventListener('wheel', (event) => {
			event.preventDefault(); cancelPending();
			const bounds = getBounds(); magnify(zoom - Math.sign(event.deltaY), event.clientX - bounds.left, event.clientY - bounds.top); settle();
		}, { ...options, passive: false });
		svg.addEventListener('dblclick', (event) => {
			if (event.target instanceof Element && event.target.closest('a')) { return; }
			event.preventDefault(); cancelPending(); const bounds = getBounds(); magnify(zoom + 1, event.clientX - bounds.left, event.clientY - bounds.top); settle();
		}, options);
		svg.addEventListener('keydown', (event) => {
			if (event.target !== svg || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-'].includes(event.key)) { return; }
			event.preventDefault(); cancelPending();
			if (['+', '=', '-'].includes(event.key)) { magnify(zoom + (event.key === '-' ? -1 : 1)); }
			else {
				if (event.key === 'ArrowRight') { x += width / 2; }
				if (event.key === 'ArrowLeft') { x -= width / 2; }
				if (event.key === 'ArrowDown') { y += height / 2; }
				if (event.key === 'ArrowUp') { y -= height / 2; }
				draw();
			}
			settle();
		}, options);
		const observer = new ResizeObserver(resize); observer.observe(svg); resize();
		this.#dispose = () => { lifetime.abort(); request.abort(); clearTimeout(timer); cancelAnimationFrame(raf); raf = 0; observer.disconnect(); };
	}

	/** @internal */
	disconnectedCallback() {
		this.#dispose?.();
		this.#dispose = null;
	}
}

if (!customElements.get('lightsfinder-map')) {
	customElements.define('lightsfinder-map', LightsfinderMap);
}
