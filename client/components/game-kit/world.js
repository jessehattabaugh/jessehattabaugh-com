import { clamp, report, value } from './world-data.js';
import { WorldRenderer } from './world-renderer.js';
import { movePlayer, readPlayerConfig, readStageConfig, stepSimulation } from './world-simulation.js';
/** @import { Control, PlayerConfig, StageConfig, World } from './world-data.js' */

/**
 * Ordered world stage inside game-screen. Contains game-layer tilemaps, palette and pattern-bank definitions, and scenery/enemy game-sprite records. Score and shield carry between stages. CSS native sector controls can select stages before upgrade.
 * @attr {string} id - Document-unique stage identifier.
 * @attr {string} name - Readable name used by the instruments and status.
 * @attr {number} [length=480] - Stage distance in world units, clamped to 10–10000.
 * @attr {number} [speed=18] - Forward world units per second, clamped to 1–60.
 * @attr {number} [draw-distance=90] - Scenery far plane, clamped to 10–160.
 * @attr {number} [repair=1] - Shield restored when entering this stage, capped at max-health.
 * @attr {string} [sky=#182b55] - Top sky CSS color.
 * @attr {string} [haze=#d6b8b9] - Sky color near the horizon.
 * @attr {boolean} active - Reflected presence on the current stage.
 * @fires {CustomEvent<{ stage: string, index: number, name: string }>} game-stage-change - Bubbles and is composed. Emitted from the stage on entry, including initialization and restart. Index is zero-based.
 * @markup data-stage-index - Native stage number. The starter stylesheet shows the first stage by default and supports native radio selections for indices 1 and 2.
 */
export class GameStage extends HTMLElement {}
/**
 * Palette RAM record. Whitespace-separated colors define the indexed pattern colors. CSS variables --palette-0 through --palette-3 provide the native rendering values. The sample cycles the two grid entries using step-end keyframes.
 * @attr {string} id - Document-unique bank reference.
 * @attr {string} colors - Whitespace-separated #rrggbb colors.
 * @attr {number} [cycle-start=2] - First rotating palette entry.
 * @attr {number} [cycle-rate=5] - Palette changes per second, reflected in the authored CSS --cycle-rate.
 */
export class GamePalette extends HTMLElement {}
/**
 * Pattern bank shared by background tilemaps and sprites. A direct image stores equal-sized tiles in row-major order. Alternatively, child game-tile records contain whitespace-separated palette indices. Pattern banks are data and are hidden visually.
 * @attr {string} id - Document-unique bank reference.
 * @attr {number} [tile-width=8] - Pattern width in pixels, integer 1–64.
 * @attr {number} [tile-height=8] - Pattern height in pixels, integer 1–64.
 */
export class GameTileset extends HTMLElement {}
/**
 * In a tileset, this record contains row-major pixel palette indices. In a tilemap, its index references one pattern-bank entry. Native atlas rendering uses CSS image positions. A hardware interpreter can read the same index and palette data.
 * @attr {number} [index=0] - Zero-based pattern-bank index.
 * @cssprop --tile-x - Pattern-bank column for CSS atlas rendering.
 * @cssprop --tile-y - Pattern-bank row for CSS atlas rendering.
 */
export class GameTile extends HTMLElement {}

/**
 * Coordinates an HTML/CSS perspective world. Pattern banks supply tilemaps and sprites. The screen contains ordered stages, layer tilemaps and the player sprite. CSS owns 3D projection, palette changes, scrolling, transitions and sprite animation. Native inputs support course motion, steering, targeting and sector choice without JavaScript. Upgrade adds fixed-step movement, aimed projectiles, collisions and controller input. The simulation pauses on blur or hidden tabs.
 * @attr {string} state - Reflected runtime state: loading, ready, playing, paused, won, lost, or error.
 * @attr {number} score - Reflected total score, reset when restarting.
 * @attr {string} stage - Reflected ID of the current stage.
 * @fires {CustomEvent<{ state: string, score: number, health: number, stage: string }>} game-world-change - Bubbles and is composed. Emitted on state changes.
 * @fires {CustomEvent<{ reason: "assets-or-definitions" }>} game-world-error - Bubbles and is composed. Reports an incomplete world, failed image, invalid sheet or unknown sprite reference.
 * @cssprop [--distance-blur=0px] - Optional sprite blur per depth unit beyond 80, applied by CSS.
 * @markup data-world-controls - Wrap launch, pause, and movement buttons in this container. The stylesheet shows it after the world is ready.
 * @markup data-world-status - Text updated for loading failure, stage changes, pause, victory, and defeat. Use role="status" to announce changes.
 * @markup data-world-hud - Contains the instrument outputs. The native stylesheet displays only score before upgrade.
 * @markup data-world-shield - Optional output hooks for health, points, stage name, and percent of the current stage completed.
 * @markup data-world-score - Optional output hooks for health, points, stage name, and percent of the current stage completed.
 * @markup data-world-sector - Optional output hooks for health, points, stage name, and percent of the current stage completed.
 * @markup data-world-progress - Optional output hooks for health, points, stage name, and percent of the current stage completed.
 * @markup data-world-controller - Optional text hook for the active controller or keyboard/touch.
 * @markup data-world-poster - Marks an image the world can skip while decoding gameplay artwork.
 * @markup data-native-controls - Marks the native controls and instructions that remain visible until full controls are ready.
 * @markup data-native-run - Mark checkboxes for running the course and pausing its CSS animations.
 * @markup data-native-pause - Mark checkboxes for running the course and pausing its CSS animations.
 * @markup data-axis - Use x or y on a radio input with value -1, 0, or 1 to move the native player in that direction.
 * @markup data-stage-choice - On a radio input, selects the stage with the same data-stage-index while native controls are active.
 * @markup data-native-cleared - Mark text shown when all targets are cleared in the stage or course, respectively.
 * @markup data-native-victory - Mark text shown when all targets are cleared in the stage or course, respectively.
 * @listens {CustomEvent<{ x: number, y: number, fire: boolean, source: string, command?: string }>} game-input - Listens to descendant input. Valid finite axes and a boolean fire are required. Controls in nested worlds retain ownership.
 */
export class GameWorld extends HTMLElement {
	/** @type {World | null} */
	#world = null;
	/** @type {WorldRenderer | null} */
	#renderer = null;
	/** @type {Control} */
	#control = { x: 0, y: 0, fire: false, source: 'Keyboard / touch' };
	/** @type {HTMLElement[]} */
	#stages = [];
	/** @type {StageConfig} */
	#stageConfig = { speed: 18, length: 480, name: '', waves: [] };
	/** @type {PlayerConfig} */
	#playerConfig = { speed: 3.2, minX: -2.7, maxX: 2.7, minY: 0.3, maxY: 2.4, radius: 0.18, fireRate: 0.16, shotSpeed: 70, recovery: 1.2, maxHealth: 5 };
	#stageIndex = 0;
	#frame = 0;
	#lastFrame = 0;
	#accumulator = 0;
	#cooldown = 0;
	#hudTime = 0;
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {AbortController | null} */
	#loadController = null;
	#state = 'loading';
	/** @type {Element | null} */
	#statusEl = null;
	/** @type {Element | null} */
	#controllerEl = null;
	/** @type {Record<string, Element | null>} */
	#hudEls = {};
	/** @type {HTMLButtonElement | null} */
	#pauseBtn = null;
	/** @type {HTMLButtonElement | null} */
	#launchBtn = null;
	/** @type {HTMLButtonElement[]} */
	#actionButtons = [];
	/** @type {HTMLElement | null} */
	#viewport = null;
	#children = new MutationObserver(() => { void this.#load(); });

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		this.addEventListener('game-input', this.#input, { signal });
		document.addEventListener('visibilitychange', this.#visibility, { signal });
		window.addEventListener('blur', this.#pause, { signal });
		this.#children.observe(this, { childList: true });
		queueMicrotask(() => { if (this.isConnected) { void this.#load(); } });
	}

	/** @internal */
	disconnectedCallback() {
		this.#loadController?.abort();
		this.#loadController = null;
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#children.disconnect();
		this.#connection?.abort();
		this.#connection = null;
		this.#world = null;
		this.#renderer = null;
		this.removeAttribute('data-world-ready');
	}

	/** @param {string} selector */
	#own(selector) {
		for (const el of this.querySelectorAll(selector)) {
			if (el.closest('game-world') === this) { return el; }
		}
		return null;
	}

	/** @param {string} selector */
	#ownAll(selector) {
		return Array.from(this.querySelectorAll(selector)).filter((el) => { return el.closest('game-world') === this; });
	}

	async #load() {
		this.#loadController?.abort();
		const { signal } = (this.#loadController = new AbortController());
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#state = 'loading';
		this.setAttribute('state', 'loading');
		this.#world = null;
		this.#renderer = null;
		this.#statusEl = this.#own('[data-world-status]');
		this.#controllerEl = this.#own('[data-world-controller]');
		this.#hudEls = {
			shield: this.#own('[data-world-shield]'),
			score: this.#own('[data-world-score]'),
			sector: this.#own('[data-world-sector]'),
			progress: this.#own('[data-world-progress]'),
		};
		const pauseEl = this.#own('button[data-action="pause"]');
		this.#pauseBtn = pauseEl instanceof HTMLButtonElement ? pauseEl : null;
		const launchEl = this.#own('button[data-action="start"]');
		this.#launchBtn = launchEl instanceof HTMLButtonElement ? launchEl : null;
		this.#actionButtons = this.#ownAll('game-input button[data-action]').filter((el) => { return el instanceof HTMLButtonElement; });
		const viewportEl = this.#own('game-screen[data-world-viewport]');
		this.#viewport = viewportEl instanceof HTMLElement ? viewportEl : null;
		this.removeAttribute('data-world-ready');
		this.#buttons(false);
		try {
			const viewport = this.#viewport;
			const player = this.#own('game-screen > game-sprite[actor="player"]');
			this.#stages = this.#ownAll('game-screen > game-stage').filter((stage) => { return stage instanceof HTMLElement; });
			if (!(viewport instanceof HTMLElement) || !(player instanceof HTMLElement) || !this.#stages.length) {
				throw new Error('A world screen needs a player sprite and at least one stage.');
			}
			const images = Array.from(this.querySelectorAll('img')).filter((image) => { return !image.hasAttribute('data-world-poster'); });
			await Promise.all(images.map((image) => { return image.decode(); }));
			if (signal.aborted || !this.isConnected) { return; }
			this.#renderer = new WorldRenderer(viewport);
			this.#renderer.prepare(this);
			for (const actor of this.querySelectorAll('game-sprite[tileset]')) {
				if (!this.#renderer.assets.has(actor.getAttribute('tileset') ?? '')) { throw new Error('Unknown pattern bank reference.'); }
			}
			this.#world = {
				player: { x: 0, y: 1.1, health: 5, immune: 0 },
				camera: { x: 0, y: 2.565 }, distance: 0, time: 0, bank: 0, score: 0,
				enemies: [], shots: [], bullets: [], explosions: [], stage: this.#stages[0], playerElement: player,
			};
			this.#reset();
			this.setAttribute('data-world-ready', '');
			this.#buttons(true);
			this.#setState('ready', 'Ready to fly. Launch when you are ready.');
			this.#renderer.draw(this.#world, false);
		} catch (error) {
			if (signal.aborted || !this.isConnected) { return; }
			console.error('World could not load', error);
			this.#state = 'error';
			this.setAttribute('state', 'error');
			this.#status('Full controls could not load. The native course controls are still available.');
			report(this, 'game-world-error', { reason: 'assets-or-definitions' });
		}
	}

	#reset() {
		const world = this.#world;
		if (!world) { return; }
		const player = world.playerElement;
		this.#playerConfig = readPlayerConfig(player);
		world.player = {
			x: value(player, 'start-x', 0),
			y: value(player, 'start-y', 1.1),
			health: this.#playerConfig.maxHealth,
			immune: 0,
		};
		movePlayer(world, this.#playerConfig, world.player.x, world.player.y);
		world.camera = { x: world.player.x * 0.32, y: 2.4 + world.player.y * 0.15 };
		world.time = 0;
		world.score = 0;
		this.#cooldown = 0;
		this.#accumulator = 0;
		this.#setStage(0);
		this.#hud();
	}

	/** @param {number} index */
	#setStage(index) {
		const world = this.#world;
		if (!world) { return; }
		this.#stageIndex = index;
		world.stage = this.#stages[index];
		world.distance = 0;
		world.enemies = [];
		world.shots = [];
		world.bullets = [];
		world.explosions = [];
		for (const instance of this.querySelectorAll('game-sprite[data-instance]')) { instance.remove(); }
		this.#renderer?.resetStage();
		this.#stageConfig = readStageConfig(world.stage);
		for (const stage of this.#stages) { stage.toggleAttribute('active', stage === world.stage); }
		this.setAttribute('stage', world.stage.id);
		report(world.stage, 'game-stage-change', { stage: world.stage.id, index, name: this.#stageConfig.name });
		this.#status(this.#stageConfig.name);
		this.#hud();
	}

	/** @param {Event} event */
	#input = (event) => {
		if (!(event instanceof CustomEvent) || event.target instanceof Element && event.target.closest('game-world') !== this) { return; }
		const detail = /** @type {Control} */ (event.detail ?? {});
		if (!Number.isFinite(detail.x) || !Number.isFinite(detail.y) || typeof detail.fire !== 'boolean') { return; }
		this.#control = { x: clamp(detail.x, -1, 1), y: clamp(detail.y, -1, 1), fire: detail.fire, source: String(detail.source) };
		if (this.#controllerEl) { this.#controllerEl.textContent = this.#control.source; }
		switch (detail.command) {
			case 'start':
				if (['ready', 'won', 'lost', 'paused'].includes(this.#state)) { this.#launch(); }
				break;
			case 'restart':
				if (this.#world) { this.#reset(); this.#launch(); }
				break;
			case 'pause':
				if (this.#state === 'playing') { this.#pause(); }
				else if (this.#state === 'paused') { this.#launch(); }
				break;
			case 'fire':
				if (this.#state === 'playing') { this.#shoot(); }
				break;
			case 'left': case 'right': case 'up': case 'down':
				if (this.#state === 'playing' && this.#world) {
					movePlayer(
						this.#world,
						this.#playerConfig,
						this.#world.player.x + Number(detail.command === 'right') * 0.18 - Number(detail.command === 'left') * 0.18,
						this.#world.player.y + Number(detail.command === 'up') * 0.18 - Number(detail.command === 'down') * 0.18,
					);
				}
				break;
		}
	};

	#launch() {
		if (!this.#world || !this.#renderer || !['ready', 'paused', 'won', 'lost'].includes(this.#state)) { return; }
		if (this.#state === 'won' || this.#state === 'lost') {
			this.#reset();
		} else {
			// Pick up any live attribute edits made while idle/paused before starting the loop.
			this.#playerConfig = readPlayerConfig(this.#world.playerElement);
			this.#stageConfig = readStageConfig(this.#world.stage, this.#state === 'paused' ? this.#stageConfig.waves : undefined);
		}
		this.#lastFrame = 0;
		this.#setState('playing', this.#stageConfig.name || 'Flying');
		if (this.#viewport) { this.#viewport.focus({ preventScroll: true }); }
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#frame = requestAnimationFrame(this.#tick);
	}

	#pause = () => {
		if (this.#state !== 'playing') { return; }
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#setState('paused', 'Paused. Resume when you are ready.');
	};

	#visibility = () => { if (document.hidden) { this.#pause(); } };

	/** @param {number} now */
	#tick = (now) => {
		if (!this.#world || !this.#renderer || this.#state !== 'playing') { return; }
		this.#accumulator += this.#lastFrame ? Math.min(0.1, (now - this.#lastFrame) / 1000) : 0;
		this.#lastFrame = now;
		// Capping catch-up work prevents background tabs and slow frames from jumping past collisions.
		while (this.#accumulator >= 1 / 60 && this.#state === 'playing') {
			this.#step(1 / 60);
			this.#accumulator -= 1 / 60;
		}
		this.#renderer.draw(this.#world);
		if (this.#state === 'playing') { this.#frame = requestAnimationFrame(this.#tick); }
	};

	/** @param {number} dt */
	#step(dt) {
		const world = this.#world;
		if (!world) { return; }
		this.#cooldown = Math.max(0, this.#cooldown - dt);
		stepSimulation(world, dt, this.#control, this.#stageConfig, this.#playerConfig, {
			onShoot: () => { this.#shoot(); },
			onEnemyHit: (element, remaining, destroyed, score) => {
				if (destroyed) { this.#hud(); }
				report(element, 'game-enemy-hit', { remaining, destroyed, score });
			},
			onHurt: (source) => { this.#hurt(source); },
		});
		this.#hudTime += dt;
		if (this.#hudTime >= 0.1) { this.#hudTime = 0; this.#hud(); }
		if (this.#state !== 'playing') { return; }
		if (world.distance >= this.#stageConfig.length) {
			if (this.#stageIndex + 1 === this.#stages.length) {
				this.#setState('won', 'Flight complete. All sectors cleared.');
			} else {
				const repair = value(this.#stages[this.#stageIndex + 1], 'repair', 1, 0, 99);
				world.player.health = Math.min(this.#playerConfig.maxHealth, world.player.health + repair);
				this.#setStage(this.#stageIndex + 1);
			}
		}
	}

	#shoot() {
		const world = this.#world;
		if (!world || this.#cooldown > 0) { return; }
		this.#cooldown = this.#playerConfig.fireRate;
		world.shots.push({
			x: world.player.x, y: world.player.y, z: 3.8, vx: 0, vy: 0,
			speed: this.#playerConfig.shotSpeed,
		});
		report(world.playerElement, 'game-shot', { x: world.player.x, y: world.player.y });
	}

	/** @param {string} source */
	#hurt(source) {
		const world = this.#world;
		if (!world || world.player.immune > 0 || this.#state !== 'playing') { return; }
		world.player.health = Math.max(0, world.player.health - 1);
		world.player.immune = this.#playerConfig.recovery;
		report(world.playerElement, 'game-player-hit', { health: world.player.health, source });
		this.#status(`Hit. ${world.player.health} shield remaining.`);
		this.#hud();
		if (!world.player.health) { this.#setState('lost', 'Ship lost. Fly again to restart from the first sector.'); }
	}

	/** @param {boolean} enabled */
	#buttons(enabled) {
		for (const button of this.#actionButtons) {
			button.disabled = !enabled;
		}
	}

	/** @param {string} state @param {string} message */
	#setState(state, message) {
		this.#state = state;
		this.setAttribute('state', state);
		this.#status(message);
		if (this.#pauseBtn) {
			this.#pauseBtn.textContent = state === 'paused' ? 'Resume' : 'Pause';
			this.#pauseBtn.disabled = !['playing', 'paused'].includes(state);
		}
		if (this.#launchBtn) {
			this.#launchBtn.hidden = ['playing', 'paused'].includes(state);
			this.#launchBtn.textContent = ['won', 'lost'].includes(state) ? 'Fly again' : 'Launch';
		}
		this.#hud();
		report(this, 'game-world-change', { state, score: this.#world?.score ?? 0, health: this.#world?.player.health ?? 0, stage: this.#world?.stage.id ?? '' });
	}

	/** @param {string} text */
	#status(text) {
		if (this.#statusEl) { this.#statusEl.textContent = text; }
	}

	#hud() {
		const world = this.#world;
		if (!world) { return; }
		const fields = {
			shield: String(world.player.health),
			score: String(world.score).padStart(6, '0'),
			sector: this.#stageConfig.name,
			progress: `${Math.min(100, Math.floor(world.distance / this.#stageConfig.length * 100))}%`,
		};
		for (const [name, text] of Object.entries(fields)) {
			const output = this.#hudEls[name];
			if (output) { output.textContent = text; }
		}
		world.playerElement.setAttribute('position-x', world.player.x.toFixed(3));
		world.playerElement.setAttribute('position-y', world.player.y.toFixed(3));
		world.playerElement.setAttribute('health', String(world.player.health));
		this.setAttribute('score', String(world.score));
	}
}
