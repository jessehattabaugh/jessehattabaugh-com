import { clamp, report, value } from './world-data.js';
import { WorldRenderer } from './world-renderer.js';
/** @import { Control, World } from './world-data.js' */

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
	/** @type {{ speed: number, length: number, name: string, waves: Array<{ element: HTMLElement, spawned: number, total: number, at: number, interval: number, x: number, y: number, z: number, spread: number, health: number, fireDelay: number, size: number, speed: number, behavior: string | null, frequency: number, sway: number, diveRate: number, tracking: number, fireRate: number, shotSpeed: number, radius: number, score: number }> }} */
	#stageConfig = { speed: 18, length: 480, name: '', waves: [] };
	/** @type {{ speed: number, minX: number, maxX: number, minY: number, maxY: number, radius: number, fireRate: number, shotSpeed: number, recovery: number, maxHealth: number }} */
	#playerConfig = { speed: 3.2, minX: -2.7, maxX: 2.7, minY: 0.3, maxY: 2.4, radius: 0.18, fireRate: 0.16, shotSpeed: 70, recovery: 1.2, maxHealth: 5 };
	#stageIndex = 0;
	#frame = 0;
	#lastFrame = 0;
	#accumulator = 0;
	#cooldown = 0;
	#hudTime = 0;
	#generation = 0;
	#state = 'loading';
	#children = new MutationObserver(() => { void this.#load(); });

	/** @internal */
	connectedCallback() {
		this.addEventListener('game-input', this.#input);
		document.addEventListener('visibilitychange', this.#visibility);
		window.addEventListener('blur', this.#pause);
		this.#children.observe(this, { childList: true });
		queueMicrotask(() => { if (this.isConnected) { void this.#load(); } });
	}

	/** @internal */
	disconnectedCallback() {
		this.#generation++;
		cancelAnimationFrame(this.#frame);
		this.#children.disconnect();
		this.removeEventListener('game-input', this.#input);
		document.removeEventListener('visibilitychange', this.#visibility);
		window.removeEventListener('blur', this.#pause);
		this.#world = null;
		this.#renderer = null;
		this.removeAttribute('data-world-ready');
	}

	async #load() {
		const generation = ++this.#generation;
		cancelAnimationFrame(this.#frame);
		this.#state = 'loading';
		this.setAttribute('state', 'loading');
		this.#world = null;
		this.#renderer = null;
		this.removeAttribute('data-world-ready');
		this.#buttons(false);
		try {
			const viewport = this.querySelector('game-screen[data-world-viewport]');
			const player = this.querySelector('game-screen > game-sprite[actor="player"]');
			this.#stages = Array.from(this.querySelectorAll('game-screen > game-stage')).filter((stage) => { return stage instanceof HTMLElement; });
			if (!(viewport instanceof HTMLElement) || !(player instanceof HTMLElement) || !this.#stages.length) {
				throw new Error('A world screen needs a player sprite and at least one stage.');
			}
			const images = Array.from(this.querySelectorAll('img')).filter((image) => { return !image.hasAttribute('data-world-poster'); });
			await Promise.all(images.map((image) => { return image.decode(); }));
			if (generation !== this.#generation || !this.isConnected) { return; }
			this.#renderer = new WorldRenderer(viewport);
			this.#renderer.prepare(this);
			for (const actor of this.querySelectorAll('game-sprite[tileset]')) {
				if (!this.#renderer.assets.has(actor.getAttribute('tileset') ?? '')) { throw new Error('Unknown pattern bank reference.'); }
			}
			this.#world = { player: { x: 0, y: 1.1, health: 5, immune: 0 },
				camera: { x: 0, y: 2.565 }, distance: 0, time: 0, bank: 0, score: 0,
				enemies: [], shots: [], bullets: [], explosions: [], stage: this.#stages[0], playerElement: player };
			this.#reset();
			this.setAttribute('data-world-ready', '');
			this.#buttons(true);
			this.#setState('ready', 'Ready to fly. Launch when you are ready.');
			this.#renderer.draw(this.#world, false);
		} catch (error) {
			if (generation !== this.#generation || !this.isConnected) { return; }
			console.error('World could not load', error);
			this.#state = 'error';
			this.setAttribute('state', 'error');
			this.#status('Full controls could not load. The native course controls are still available.');
			report(this, 'game-world-error', { reason: 'assets-or-definitions' });
		}
	}

	/** @param {HTMLElement} player */
	#readPlayerConfig(player) {
		const minX = value(player, 'min-x', -2.7, -10, 10);
		const minY = value(player, 'min-y', 0.3, -2, 10);
		this.#playerConfig = {
			speed: value(player, 'speed', 3.2, 0.1, 12),
			minX,
			maxX: Math.max(minX, value(player, 'max-x', 2.7, -10, 10)),
			minY,
			maxY: Math.max(minY, value(player, 'max-y', 2.4, -2, 10)),
			radius: value(player, 'radius', 0.18, 0.05, 1),
			fireRate: value(player, 'fire-rate', 0.16, 0.06, 2),
			shotSpeed: value(player, 'shot-speed', 70, 20, 180),
			recovery: value(player, 'recovery', 1.2, 0.1, 5),
			maxHealth: Math.floor(value(player, 'max-health', 5, 1, 99)),
		};
	}

	/** @param {HTMLElement} stage @param {boolean} [preserveSpawned] */
	#readStageConfig(stage, preserveSpawned = false) {
		const stageSpeed = value(stage, 'speed', 18, 1, 60);
		const stageName = stage.getAttribute('name') ?? stage.id;
		const previous = preserveSpawned ? new Map(this.#stageConfig.waves.map((wave) => { return [wave.element, wave.spawned]; })) : null;
		const waves = [];
		for (const wave of stage.querySelectorAll(':scope > game-sprite[actor="enemy"]:not([data-instance])')) {
			if (!(wave instanceof HTMLElement)) { continue; }
			const behavior = wave.getAttribute('behavior');
			waves.push({
				element: wave,
				spawned: previous?.get(wave) ?? 0,
				total: Math.floor(value(wave, 'count', 1, 0, 50)),
				at: value(wave, 'at', 30, 0, 10000),
				interval: value(wave, 'interval', 35, 1, 1000),
				x: value(wave, 'x', 0, -8, 8),
				y: value(wave, 'y', 1.1, 0.3, 5),
				z: value(wave, 'z', 55, 8, 160),
				spread: value(wave, 'spread', 0, 0, 5),
				health: Math.floor(value(wave, 'health', 1, 1, 20)),
				fireDelay: value(wave, 'fire-delay', 1.2, 0.1, 20),
				size: value(wave, 'size', 1.2, 0.1, 8),
				speed: value(wave, 'speed', 0, -0.9 * stageSpeed, 40),
				behavior,
				frequency: value(wave, 'frequency', 2, 0, 8),
				sway: value(wave, 'sway', behavior === 'dive' ? 0.5 : 1, 0, 4),
				diveRate: value(wave, 'dive-rate', 0.45, 0, 2),
				tracking: value(wave, 'tracking', 0.8, 0, 3),
				fireRate: value(wave, 'fire-rate', 0, 0, 10),
				shotSpeed: value(wave, 'shot-speed', 16, 4, 60),
				radius: value(wave, 'radius', 0.3, 0.05, 2),
				score: Math.round(value(wave, 'score', 100, 0, 10000)),
			});
		}
		this.#stageConfig = {
			speed: stageSpeed,
			length: value(stage, 'length', 480, 10, 10000),
			name: stageName,
			waves,
		};
	}

	#reset() {
		const world = this.#world;
		if (!world) { return; }
		const player = world.playerElement;
		this.#readPlayerConfig(player);
		world.player = { x: value(player, 'start-x', 0), y: value(player, 'start-y', 1.1),
			health: this.#playerConfig.maxHealth, immune: 0 };
		this.#move(world.player.x, world.player.y);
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
		this.#readStageConfig(world.stage);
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
		const source = this.querySelector('[data-world-controller]');
		if (source) { source.textContent = this.#control.source; }
		switch (detail.command) {
			case 'start':
				if (['ready', 'won', 'lost', 'paused'].includes(this.#state)) { this.#launch(); }
				break;
			case 'restart':
				if (this.#world) { this.#reset(); this.#launch(); }
				break;
			case 'pause':
				if (this.#state === 'playing') { this.#pause(); } else { this.#launch(); }
				break;
			case 'fire':
				if (this.#state === 'playing') { this.#shoot(); }
				break;
			case 'left': case 'right': case 'up': case 'down':
				if (this.#state === 'playing' && this.#world) {
					this.#move(this.#world.player.x + Number(detail.command === 'right') * 0.18 - Number(detail.command === 'left') * 0.18,
						this.#world.player.y + Number(detail.command === 'up') * 0.18 - Number(detail.command === 'down') * 0.18);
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
			this.#readPlayerConfig(this.#world.playerElement);
			this.#readStageConfig(this.#world.stage, this.#state === 'paused');
		}
		this.#lastFrame = 0;
		this.#setState('playing', this.#stageConfig.name || 'Flying');
		const viewport = this.querySelector('[data-world-viewport]');
		if (viewport instanceof HTMLElement) { viewport.focus({ preventScroll: true }); }
		cancelAnimationFrame(this.#frame);
		this.#frame = requestAnimationFrame(this.#tick);
	}

	#pause = () => {
		if (this.#state !== 'playing') { return; }
		cancelAnimationFrame(this.#frame);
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
		world.time += dt;
		const { speed, length } = this.#stageConfig;
		world.distance += speed * dt;
		const input = this.#control;
		const diagonal = Math.max(1, Math.hypot(input.x, input.y));
		const movement = this.#playerConfig.speed * dt;
		this.#move(world.player.x + input.x / diagonal * movement, world.player.y + input.y / diagonal * movement);
		world.player.immune = Math.max(0, world.player.immune - dt);
		world.camera.x += (world.player.x * 0.32 - world.camera.x) * (1 - Math.exp(-dt * 5));
		world.camera.y += (2.4 + world.player.y * 0.15 - world.camera.y) * (1 - Math.exp(-dt * 5));
		world.bank += (input.x - world.bank) * (1 - Math.exp(-dt * 10));
		this.#cooldown = Math.max(0, this.#cooldown - dt);
		if (input.fire) { this.#shoot(); }
		this.#spawn();
		this.#enemies(dt, speed);
		this.#projectiles(dt, speed);
		world.explosions = world.explosions.filter((burst) => { burst.age += dt; return burst.age < 0.4; });
		this.#hudTime += dt;
		if (this.#hudTime >= 0.1) { this.#hudTime = 0; this.#hud(); }
		if (this.#state !== 'playing') { return; }
		if (world.distance >= length) {
			if (this.#stageIndex + 1 === this.#stages.length) {
				this.#setState('won', 'Flight complete. All sectors cleared.');
			} else {
				const repair = value(this.#stages[this.#stageIndex + 1], 'repair', 1, 0, 99);
				world.player.health = Math.min(this.#playerConfig.maxHealth, world.player.health + repair);
				this.#setStage(this.#stageIndex + 1);
			}
		}
	}

	/** Authored bounds support ground-bound and airborne actors with the same input.
	 * @param {number} x @param {number} y */
	#move(x, y) {
		const world = this.#world;
		if (!world) { return; }
		const { minX, maxX, minY, maxY } = this.#playerConfig;
		world.player.x = clamp(x, minX, maxX);
		world.player.y = clamp(y, minY, maxY);
	}

	#spawn() {
		const world = this.#world;
		if (!world) { return; }
		for (const wave of this.#stageConfig.waves) {
			while (wave.spawned < wave.total && world.distance >= wave.at + wave.spawned * wave.interval) {
				const x = wave.x + ((wave.spawned % 2) * 2 - 1) * wave.spread;
				const { y } = wave;
				if (world.enemies.length < 64) {
					world.enemies.push({
						element: wave.element, x, y, z: wave.z,
						originX: x, originY: y, age: 0, health: wave.health,
						nextShot: wave.fireDelay, size: wave.size, speed: wave.speed,
						behavior: wave.behavior, frequency: wave.frequency, sway: wave.sway,
						diveRate: wave.diveRate, tracking: wave.tracking, fireRate: wave.fireRate,
						shotSpeed: wave.shotSpeed, radius: wave.radius, score: wave.score,
					});
				}
				wave.spawned++;
			}
		}
	}

	/** @param {number} dt @param {number} speed */
	#enemies(dt, speed) {
		const world = this.#world;
		if (!world) { return; }
		const playerRadius = this.#playerConfig.radius;
		for (const enemy of world.enemies) {
			enemy.age += dt;
			enemy.z -= (speed + enemy.speed) * dt;
			if (enemy.behavior === 'sine') {
				enemy.x = enemy.originX + Math.sin(enemy.age * enemy.frequency) * enemy.sway;
				enemy.y = enemy.originY + Math.sin(enemy.age * 3) * 0.2;
			} else if (enemy.behavior === 'dive') {
				enemy.x = enemy.originX + Math.sin(enemy.age * 2) * enemy.sway;
				enemy.y = Math.max(0.3, enemy.originY - enemy.age * enemy.diveRate);
			} else if (enemy.behavior === 'chase') {
				enemy.x += (world.player.x - enemy.x) * dt * enemy.tracking;
				enemy.y += (world.player.y - enemy.y) * dt * enemy.tracking;
			}
			if (enemy.fireRate && enemy.age >= enemy.nextShot && enemy.z > 6 && world.bullets.length < 96) {
				const travel = (enemy.z - 3) / (enemy.shotSpeed + speed);
				world.bullets.push({ x: enemy.x, y: enemy.y, z: enemy.z,
					vx: (world.player.x - enemy.x) / travel, vy: (world.player.y - enemy.y) / travel, speed: enemy.shotSpeed });
				enemy.nextShot = enemy.age + enemy.fireRate;
			}
			if (Math.abs(enemy.z - 3) < 0.8 && Math.hypot(enemy.x - world.player.x, enemy.y - world.player.y) <
				enemy.radius + playerRadius) {
				this.#hurt('enemy');
				enemy.z = -1;
			}
		}
		world.enemies = world.enemies.filter((enemy) => { return enemy.z > 0.5 && enemy.health > 0; });
	}

	#shoot() {
		const world = this.#world;
		if (!world || this.#cooldown > 0) { return; }
		this.#cooldown = this.#playerConfig.fireRate;
		world.shots.push({ x: world.player.x, y: world.player.y, z: 3.8, vx: 0, vy: 0,
			speed: this.#playerConfig.shotSpeed });
		report(world.playerElement, 'game-shot', { x: world.player.x, y: world.player.y });
	}

	/** @param {number} dt @param {number} speed */
	#projectiles(dt, speed) {
		const world = this.#world;
		if (!world) { return; }
		const playerHitRadius = this.#playerConfig.radius + 0.16;
		for (const shot of world.shots) {
			const previousZ = shot.z;
			shot.z += shot.speed * dt;
			const enemy = world.enemies.find((target) => {
				return target.health > 0 && target.z >= previousZ - 1 && target.z <= shot.z + 1 &&
					Math.hypot(shot.x - target.x, shot.y - target.y) < target.radius + 0.14;
			});
			if (!enemy) { continue; }
			shot.z = 200;
			enemy.health--;
			if (enemy.health === 0) {
				world.score += enemy.score;
				world.explosions.push({ x: enemy.x, y: enemy.y, z: enemy.z, age: 0 });
				this.#hud();
			}
			report(enemy.element, 'game-enemy-hit', { remaining: enemy.health, destroyed: enemy.health === 0, score: world.score });
		}
		world.shots = world.shots.filter((shot) => { return shot.z < 160; });
		for (const bullet of world.bullets) {
			const previousZ = bullet.z;
			bullet.z -= (bullet.speed + speed) * dt;
			bullet.x += bullet.vx * dt;
			bullet.y += bullet.vy * dt;
			if (previousZ >= 3 && bullet.z <= 3 && Math.hypot(bullet.x - world.player.x, bullet.y - world.player.y) < playerHitRadius) {
				this.#hurt('projectile');
				bullet.z = -1;
			}
		}
		world.bullets = world.bullets.filter((bullet) => { return bullet.z > 0.5; });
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
		for (const button of this.querySelectorAll('game-input button[data-action]')) {
			if (button instanceof HTMLButtonElement) { button.disabled = !enabled; }
		}
	}

	/** @param {string} state @param {string} message */
	#setState(state, message) {
		this.#state = state;
		this.setAttribute('state', state);
		this.#status(message);
		const pause = this.querySelector('button[data-action="pause"]');
		if (pause instanceof HTMLButtonElement) {
			pause.textContent = state === 'paused' ? 'Resume' : 'Pause';
			pause.disabled = !['playing', 'paused'].includes(state);
		}
		const launch = this.querySelector('button[data-action="start"]');
		if (launch instanceof HTMLButtonElement) {
			launch.hidden = ['playing', 'paused'].includes(state);
			launch.textContent = ['won', 'lost'].includes(state) ? 'Fly again' : 'Launch';
		}
		this.#hud();
		report(this, 'game-world-change', { state, score: this.#world?.score ?? 0, health: this.#world?.player.health ?? 0, stage: this.#world?.stage.id ?? '' });
	}

	/** @param {string} text */
	#status(text) {
		const status = this.querySelector('[data-world-status]');
		if (status) { status.textContent = text; }
	}

	#hud() {
		const world = this.#world;
		if (!world) { return; }
		const fields = {
			shield: String(world.player.health), score: String(world.score).padStart(6, '0'),
			sector: this.#stageConfig.name,
			progress: `${Math.min(100, Math.floor(world.distance / this.#stageConfig.length * 100))}%`,
		};
		for (const [name, text] of Object.entries(fields)) {
			const output = this.querySelector(`[data-world-${name}]`);
			if (output) { output.textContent = text; }
		}
		world.playerElement.setAttribute('position-x', world.player.x.toFixed(3));
		world.playerElement.setAttribute('position-y', world.player.y.toFixed(3));
		world.playerElement.setAttribute('health', String(world.player.health));
		this.setAttribute('score', String(world.score));
	}
}
