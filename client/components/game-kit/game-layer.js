import { value } from './world-data.js';

/**
 * Logical pixel viewport. Put layers, tilemaps and sprites directly inside. Graphics clip to the viewport and paint in DOM order.
 * @attr {number} [width=128] - Logical width. Minimum 1.
 * @attr {number} [height=96] - Logical height. Minimum 1.
 * @attr {number} [camera-x=0] - Camera offset in logical pixels. Direct tilemap layers scroll in CSS. Copied to direct bitmap layers on upgrade, insertion, and change.
 * @attr {number} [camera-y=0] - Camera offset in logical pixels. Direct tilemap layers scroll in CSS. Copied to direct bitmap layers on upgrade, insertion, and change.
 * @cssprop [--game-screen-width=32rem] - Maximum rendered width of the responsive viewport.
 * @cssprop [--game-screen-background=#171a29] - Color or CSS background behind the graphics.
 * @markup data-world-viewport - Marks the screen that a world projects into depth. Give that screen tabindex="0" so the world can focus it at launch.
 */
export class GameScreen extends HTMLElement {
	/** @internal */
	static observedAttributes = ['camera-x', 'camera-y'];
	#children = new MutationObserver(() => { this.#sync(); });

	/** @internal */
	connectedCallback() {
		this.#children.observe(this, { childList: true });
		this.#sync();
	}

	/** @internal */
	disconnectedCallback() { this.#children.disconnect(); }
	/** @internal */
	attributeChangedCallback() { this.#sync(); }

	#sync() {
		if (!this.isConnected) { return; }
		for (const layer of this.querySelectorAll(':scope > game-layer')) {
			for (const name of GameScreen.observedAttributes) {
				const next = String(value(this, name, 0, -Infinity, Infinity));
				if (layer.getAttribute(name) !== next) {
					layer.setAttribute(name, next);
				}
			}
		}
	}
}

/**
 * Repeating bitmap sampled into a canvas on demand. The first direct img supplies the texture and accessible alternative. A missing, failed or loading image leaves the authored fallback. Put inside a game-screen. Layer resolution defaults to 128 by 96 and is stretched to the viewport. A direct game-screen layer containing a game-tilemap scrolls the map with CSS. Extend the layer beyond the screen when scrolling should reveal more tiles. In a game-world, the perspective mode projects a CSS ground plane and scenery layers use factor and drift for parallax.
 * @attr {"plain" | "affine" | "scanlines" | "columns" | "road" | "perspective"} [mode=plain] - Plain repeats the image. Affine applies one centered transform. Scanlines offset each row; columns offset each column. Road leaves the top third transparent and increases zoom by row toward the viewer, repeating along the texture’s vertical axis. Unknown modes use plain.
 * @attr {number} [width=128] - Canvas width. Rounded and clamped to 1–512.
 * @attr {number} [height=96] - Canvas height. Rounded and clamped to 1–512.
 * @attr {number} [scroll-x=0] - Local horizontal scroll in logical pixels. Positive values move the layer left.
 * @attr {number} [scroll-y=0] - Local vertical scroll in logical pixels. Positive values move the layer up in orthographic modes, or advance texture depth in road mode.
 * @attr {number} [camera-x=0] - Camera offset in logical pixels. Managed by the screen when directly nested in one.
 * @attr {number} [camera-y=0] - Camera offset in logical pixels. Managed by the screen when directly nested in one.
 * @attr {number} [factor=1] - Multiplier for both camera offsets. Applied before adding local scroll.
 * @attr {number} [scale=1] - Base texture scale, clamped to 0.125–16. Road mode multiplies this by depth.
 * @attr {number} [angle=0] - Clockwise degrees around the center. Affine mode only.
 * @attr {number} [amplitude=0] - Maximum strip offset in logical pixels. Scanlines, columns, and road only.
 * @attr {number} [phase=0] - Position within the offset wave in degrees. Scanlines, columns, and road only.
 * @attr {number} [drift=0.05] - Forward parallax drift used when this layer is a direct child of a world stage.
 * @attr {number} [cell-size=4] - World width and depth of a tile in a perspective layer.
 * @cssprop --palette-0 - First floor color on a perspective layer.
 * @cssprop --palette-1 - Second floor color on a perspective layer.
 * @cssprop --palette-2 - First cycling grid color on a perspective layer.
 * @cssprop --palette-3 - Second cycling grid color on a perspective layer.
 * @cssprop [--cycle-rate=5] - Number of palette changes per second on a perspective layer.
 */
export class GameLayer extends HTMLElement {
	/** @internal */
	static observedAttributes = ['mode', 'width', 'height', 'scroll-x', 'scroll-y', 'camera-x', 'camera-y',
		'factor', 'scale', 'angle', 'amplitude', 'phase'];
	/** @type {HTMLCanvasElement | null} */
	#canvas = null;
	#frame = 0;
	/** @type {CanvasRenderingContext2D | null} */
	#context = null;
	/** @type {CanvasPattern | null} */
	#pattern = null;
	/** @type {HTMLImageElement | null} */
	#patternImage = null;
	#patternSrc = '';
	#patternRepeat = '';
	/** @type {DOMMatrix | null} */
	#matrix = null;
	#attachingCanvas = false;
	/** @type {AbortController | null} */
	#connection = null;
	#children = new MutationObserver(() => { if (!this.#attachingCanvas) { this.#queue(); } });

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		this.#children.observe(this, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'sizes'] });
		this.addEventListener('load', this.#queue, { capture: true, signal });
		this.addEventListener('error', this.#queue, { capture: true, signal });
		this.#queue();
	}

	/** @internal */
	disconnectedCallback() {
		this.#children.disconnect();
		this.#connection?.abort();
		this.#connection = null;
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
	}

	/** @internal */
	attributeChangedCallback() { this.#queue(); }

	#queue = () => {
		if (!this.isConnected || this.#frame) { return; }
		this.#frame = requestAnimationFrame(() => {
			this.#frame = 0;
			this.#draw();
		});
	};

	#draw() {
		const mode = this.getAttribute('mode');
		if (mode === 'perspective') {
			if (this.#canvas) { this.#canvas.hidden = true; }
			return;
		}
		const image = this.querySelector(':scope > img');
		if (!(image instanceof HTMLImageElement) || !image.complete || !image.naturalWidth) {
			if (this.#canvas) { this.#canvas.hidden = true; }
			return;
		}
		if (!this.#canvas) {
			this.#canvas = document.createElement('canvas');
			this.#canvas.setAttribute('aria-hidden', 'true');
			this.#canvas.hidden = true;
		}
		const canvas = this.#canvas;
		this.#context ??= canvas.getContext('2d');
		const context = this.#context;
		if (!context) { canvas.hidden = true; return; }
		const repeat = mode === 'road' ? 'repeat-y' : 'repeat';
		const src = image.currentSrc || image.src;
		if (!this.#pattern || this.#patternImage !== image || this.#patternSrc !== src || this.#patternRepeat !== repeat) {
			this.#pattern = context.createPattern(image, repeat);
			this.#patternImage = image;
			this.#patternSrc = src;
			this.#patternRepeat = repeat;
		}
		const pattern = this.#pattern;
		if (!pattern) { canvas.hidden = true; return; }

		const width = Math.round(value(this, 'width', 128, 1, 512));
		const height = Math.round(value(this, 'height', 96, 1, 512));
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
		} else {
			context.clearRect(0, 0, width, height);
		}
		context.imageSmoothingEnabled = false;
		context.fillStyle = pattern;

		const factor = value(this, 'factor', 1, -Infinity, Infinity);
		const x = value(this, 'scroll-x', 0, -Infinity, Infinity) + factor * value(this, 'camera-x', 0, -Infinity, Infinity);
		const y = value(this, 'scroll-y', 0, -Infinity, Infinity) + factor * value(this, 'camera-y', 0, -Infinity, Infinity);
		const scale = value(this, 'scale', 1, 0.125, 16);
		const phase = value(this, 'phase', 0, -Infinity, Infinity) * Math.PI / 180;
		const amplitude = value(this, 'amplitude', 0, -Infinity, Infinity);
		this.#matrix ??= new DOMMatrix();
		const matrix = this.#matrix;

		// Offset one strip at a time. The road also changes texture scale with depth.
		if (mode === 'scanlines' || mode === 'road') {
			const horizon = mode === 'road' ? Math.floor(height / 3) : 0;
			matrix.b = 0;
			matrix.c = 0;
			for (let row = horizon; row < height; row++) {
				const depth = (row - horizon + 1) / (height - horizon);
				const zoom = mode === 'road' ? scale * depth * 1.6 : scale;
				const bend = amplitude * Math.sin(depth * 2 * Math.PI + phase);
				const origin = mode === 'road' ? (width - image.naturalWidth * zoom) / 2 : 0;
				const textureY = mode === 'road' ? row - (y + 12 / depth) * zoom : -y;
				matrix.a = zoom;
				matrix.d = zoom;
				matrix.e = origin + bend - x;
				matrix.f = textureY;
				pattern.setTransform(matrix);
				context.fillRect(0, row, width, 1);
			}
		} else if (mode === 'columns') {
			matrix.a = scale;
			matrix.b = 0;
			matrix.c = 0;
			matrix.d = scale;
			matrix.e = -x;
			for (let column = 0; column < width; column++) {
				const offset = amplitude * Math.sin(column / width * 2 * Math.PI + phase);
				matrix.f = offset - y;
				pattern.setTransform(matrix);
				context.fillRect(column, 0, 1, height);
			}
		} else {
			const angle = mode === 'affine' ? value(this, 'angle', 0, -Infinity, Infinity) : 0;
			matrix.a = 1;
			matrix.b = 0;
			matrix.c = 0;
			matrix.d = 1;
			matrix.e = 0;
			matrix.f = 0;
			matrix.translateSelf(width / 2 - x, height / 2 - y)
				.rotateSelf(angle)
				.scaleSelf(scale)
				.translateSelf(-width / 2, -height / 2);
			pattern.setTransform(matrix);
			context.fillRect(0, 0, width, height);
		}
		if (canvas.parentElement !== this) {
			this.#attachingCanvas = true;
			try { this.append(canvas); } finally { this.#attachingCanvas = false; }
		}
		canvas.hidden = false;
	}
}

/**
 * A sprite references a pattern bank or contains its own image. Outside a world, x/y/width/height/scale preserve the original logical-screen API. Within a world, x/y/z/size map to CSS 3D transforms. Sprite sheets animate with CSS keyframes and steps(). Player, enemy and scenery behavior is authored on the same graphics record. Native enemy labels can contain checkbox controls for script-free targeting.
 * @attr {number} [x=0] - Left edge in logical pixels.
 * @attr {number} [y=0] - Top edge in logical pixels.
 * @attr {number} [width=8] - Unscaled bitmap width. Minimum 1.
 * @attr {number} [height=8] - Unscaled bitmap height. Minimum 1.
 * @attr {number} [scale=1] - Size multiplier from the top-left corner, clamped to 0.125–16.
 * @attr {boolean} flip-x - Presence mirrors the bitmap horizontally.
 * @attr {number} [frames=1] - Number of consecutive sheet frames. CSS steps through them. A player selects a bank frame from input.
 * @attr {number} [fps=8] - CSS sprite playback rate.
 * @attr {number} [start-x=0] - Initial horizontal position, clamped to authored bounds.
 * @attr {number} [start-y=1.1] - Initial height, clamped to authored bounds.
 * @attr {number} [min-x=-2.7] - Minimum horizontal position, bounded to -10–10.
 * @attr {number} [max-x=2.7] - Maximum horizontal position, bounded to -10–10 and at least min-x.
 * @attr {number} [min-y=0.3] - Minimum height, bounded to -2–10.
 * @attr {number} [max-y=2.4] - Maximum height, bounded to -2–10 and at least min-y. Equal vertical bounds constrain an actor to the ground.
 * @attr {number} [speed=3.2] - Movement world units per second, clamped to 0.1–12.
 * @attr {number} [max-health=5] - Initial shield capacity, integer 1–99.
 * @attr {number} [radius=0.18] - Collision radius in world units, clamped to 0.05–1.
 * @attr {number} [size=1.2] - Billboard height in world units.
 * @attr {number} [fire-rate=0.16] - Seconds between player shots, clamped to 0.06–2.
 * @attr {number} [shot-speed=70] - Forward shot speed, clamped to 20–180.
 * @attr {number} [recovery=1.2] - Invulnerability after a hit, seconds clamped to 0.1–5.
 * @attr {number} health - For a player, reflected remaining shield. For an enemy, the authored number of shots needed to destroy it (default 1).
 * @attr {number} [at=30] - Forward distance at which the first enemy spawns.
 * @attr {number} [interval=35] - Distance between spawns, clamped to 1–1000.
 * @attr {number} [count=1] - Number of enemies, integer 0–50.
 * @attr {string} [behavior=straight] - straight, sine, dive, or chase.
 * @attr {number} [z=60] - World depth. CSS translate3d projects it through the screen perspective.
 * @attr {number} [spread=0] - Alternating offset to either side of x, clamped to 0–5.
 * @attr {number} [sway=1] - Horizontal amplitude for sine or dive motion.
 * @attr {number} [frequency=2] - Sine angular frequency, clamped to 0–8.
 * @attr {number} [dive-rate=0.45] - Height lost per second in dive movement, clamped to 0–2.
 * @attr {number} [tracking=0.8] - Chase response coefficient, clamped to 0–3.
 * @attr {number} [score=100] - Points awarded on destruction, rounded 0–10000.
 * @attr {number} [fire-delay=1.2] - Delay before the first shot, seconds clamped to 0.1–20.
 * @attr {number} [spacing=16] - World distance between repeating copies, clamped to 2–200.
 * @attr {number} [offset=0] - Initial world distance, clamped to 0–200.
 * @attr {string} actor - Contextual behavior in a world: player, scenery, or enemy. Rendering uses the same sprite primitive.
 * @attr {string} tileset - ID of a pattern bank. Its image provides equal-sized, row-major sprite frames.
 * @attr {number} [aspect=1] - Frame width divided by frame height for CSS world sizing.
 * @attr {number} frame - Reflected selected frame for a player sprite.
 * @attr {number} position-x - Reflected player center coordinate, separate from the image base x/y.
 * @attr {number} position-y - Reflected player center altitude.
 * @attr {integer} [priority=0] - Stacking order in a flat screen. Higher values paint above lower values. Equal values paint in document order. Perspective worlds order sprites by depth.
 * @attr {boolean} invulnerable - Reflected during player recovery after a hit. The world stylesheet flashes the pilot sheet while this attribute is present.
 * @fires {CustomEvent<{ x: number, y: number }>} game-shot - Bubbles and is composed. Emitted on each accepted shot.
 * @fires {CustomEvent<{ health: number, source: "enemy" | "projectile" }>} game-player-hit - Bubbles and is composed. Emitted on an accepted hit, after applying one point of damage and the recovery interval.
 * @fires {CustomEvent<{ remaining: number, destroyed: boolean, score: number }>} game-enemy-hit - Bubbles and is composed. Emitted from the wave for each accepted player shot. Score increases once when an enemy is destroyed.
 * @markup data-native-target - On the label wrapping a target checkbox and sprite image, enables pointer targeting without JavaScript.
 */
export class GameSprite extends HTMLElement {}

/**
 * A viewport-filling CSS grid. Use one element per cell, in row-major order, and style the cell or include an image. Cells beyond the declared grid are clipped. Layout uses typed CSS attr(). In a world, child game-tile elements name bank indices. Background maps use CSS atlas positions and may provide background-image, --sheet-columns and --sheet-rows for native rendering. Indexed ground maps repeat in the projected layer.
 * @attr {number} [columns=16] - Positive integer number of tile columns.
 * @attr {number} [rows=12] - Positive integer number of tile rows.
 * @attr {string} tileset - Pattern-bank ID for tile references.
 * @attr {string} palette - Palette ID for indexed patterns.
 * @attr {string} encoding - Optional indices means whitespace-separated row-major tile indices. Otherwise use child game-tile cells.
 * @cssprop --sheet-columns - Pattern-bank column count.
 * @cssprop --sheet-rows - Pattern-bank row count.
 */
export class GameTilemap extends HTMLElement {}
