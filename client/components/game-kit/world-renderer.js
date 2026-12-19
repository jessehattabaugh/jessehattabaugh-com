import { clamp, value } from './world-data.js';
/** @import { Bitmap, World } from './world-data.js' */

/** @typedef {{ source: HTMLElement, spacing: number, offset: number, copies: number, loopLength: number, x: number, y: number, idPrefix: string }} ScenerySpec */

/** Updates world coordinates. CSS owns projection, tile painting, palette and sheet animation. */
export class WorldRenderer {
	/** @type {Map<string, Bitmap>} */
	assets = new Map();
	/** @type {HTMLElement} */
	#screen;
	/** @type {Map<object, HTMLElement>} */
	#nodes = new Map();
	/** @type {Set<object>} */
	#live = new Set();
	/** @type {WeakMap<HTMLElement, { x: string, y: string, z: string }>} */
	#coords = new WeakMap();
	/** @type {HTMLElement | null} */
	#sceneryStage = null;
	/** @type {ScenerySpec[]} */
	#scenerySpecs = [];
	/** @type {Map<string, HTMLElement>} */
	#sceneryNodes = new Map();
	/** @type {HTMLElement | null} */
	#playerNode = null;
	#playerFrames = 1;
	#lastCameraX = '';
	#lastCameraY = '';
	#lastPlayerFrame = '';
	#lastInvulnerable = false;

	/** @param {HTMLElement} screen */
	constructor(screen) { this.#screen = screen; }

	/** Clear cached stage instances when entering or restarting a stage. */
	resetStage() {
		this.#nodes.clear();
		this.#sceneryStage = null;
		this.#scenerySpecs = [];
		this.#sceneryNodes.clear();
	}

	/** @param {HTMLElement} root */
	prepare(root) {
		for (const bank of root.querySelectorAll('game-tileset[id]')) {
			const image = bank.querySelector(':scope > img');
			if (!(image instanceof HTMLImageElement)) { continue; }
			const tileWidth = Math.floor(value(bank, 'tile-width', 8, 1, 64));
			const tileHeight = Math.floor(value(bank, 'tile-height', 8, 1, 64));
			if (image.naturalWidth % tileWidth || image.naturalHeight % tileHeight) { throw new Error('Pattern bank dimensions must be divisible by tile dimensions.'); }
			const columns = image.naturalWidth / tileWidth;
			this.assets.set(bank.id, { image, tileWidth, tileHeight, columns,
				frames: columns * image.naturalHeight / tileHeight });
		}
	}

	/** @param {World} world @param {boolean} [renderActors] */
	draw(world, renderActors = true) {
		const cameraX = world.camera.x.toFixed(3);
		if (this.#lastCameraX !== cameraX) {
			this.#screen.style.setProperty('--camera-x', cameraX);
			this.#lastCameraX = cameraX;
		}
		const cameraY = world.camera.y.toFixed(3);
		if (this.#lastCameraY !== cameraY) {
			this.#screen.style.setProperty('--camera-y', cameraY);
			this.#lastCameraY = cameraY;
		}
		const player = world.playerElement;
		this.#position(player, world.player.x, world.player.y - 0.3, 3);
		if (this.#playerNode !== player) {
			this.#playerNode = player;
			const bank = this.assets.get(player.getAttribute('tileset') ?? '');
			this.#playerFrames = Math.floor(value(player, 'frames', bank?.frames ?? 1, 1, 32));
			this.#lastPlayerFrame = player.getAttribute('frame') ?? '';
			this.#lastInvulnerable = player.hasAttribute('invulnerable');
		}
		const frame = String(clamp(Math.round((world.bank + 1) * (this.#playerFrames - 1) / 2), 0, this.#playerFrames - 1));
		if (this.#lastPlayerFrame !== frame) {
			player.setAttribute('frame', frame);
			this.#lastPlayerFrame = frame;
		}
		const invulnerable = world.player.immune > 0;
		if (this.#lastInvulnerable !== invulnerable) {
			this.#lastInvulnerable = invulnerable;
			player.toggleAttribute('invulnerable', invulnerable);
		}
		if (!renderActors) { return; }

		this.#live.clear();
		for (const enemy of world.enemies) {
			this.#live.add(enemy);
			const node = this.#node(enemy, enemy.element, 'enemy', world.stage);
			this.#position(node, enemy.x, enemy.y - enemy.size / 2, enemy.z);
		}
		this.#drawEntities(world.shots, 'shot', world.stage);
		this.#drawEntities(world.bullets, 'projectile', world.stage);
		this.#drawEntities(world.explosions, 'burst', world.stage);
		for (const [entity, node] of this.#nodes) {
			if (!this.#live.has(entity)) { node.remove(); this.#nodes.delete(entity); }
		}
		if (this.#sceneryStage !== world.stage) {
			this.#prepareScenery(world.stage);
		}
		// Recycle only objects beyond the far plane. Their ground positions stay fixed.
		for (const spec of this.#scenerySpecs) {
			for (let index = 0; index < spec.copies; index++) {
				const id = `${spec.idPrefix}${index}`;
				let node = this.#sceneryNodes.get(id);
				if (!node || !node.isConnected) {
					node = this.#copy(spec.source, 'scenery');
					node.setAttribute('data-scenery', id);
					world.stage.append(node);
					this.#sceneryNodes.set(id, node);
				}
				const far = (index + 1) * spec.spacing;
				const z = ((far + spec.offset - world.distance) % spec.loopLength + spec.loopLength) % spec.loopLength + 1;
				this.#position(node, spec.x, spec.y, z);
			}
		}
	}

	/** @param {HTMLElement} stage */
	#prepareScenery(stage) {
		this.#sceneryStage = stage;
		this.#sceneryNodes.clear();
		const drawDistance = value(stage, 'draw-distance', 90, 10, 160);
		/** @type {ScenerySpec[]} */
		const specs = [];
		for (const sprite of stage.querySelectorAll(':scope > game-sprite[actor="scenery"]:not([data-instance])')) {
			if (!(sprite instanceof HTMLElement)) { continue; }
			const spacing = value(sprite, 'spacing', 16, 2, 200);
			const copies = Math.ceil(drawDistance / spacing);
			specs.push({
				source: sprite,
				spacing,
				offset: value(sprite, 'offset', 0, 0, 200),
				copies,
				loopLength: copies * spacing,
				x: value(sprite, 'x', 4),
				y: value(sprite, 'y', 0),
				idPrefix: `${stage.id}scenery-${specs.length}-${sprite.getAttribute('tileset')}-${sprite.getAttribute('x')}-`,
			});
		}
		this.#scenerySpecs = specs;
		for (const existing of stage.querySelectorAll(':scope > game-sprite[data-scenery]')) {
			const id = existing.getAttribute('data-scenery');
			if (existing instanceof HTMLElement && id) { this.#sceneryNodes.set(id, existing); }
		}
	}

	/** @param {Array<{ x: number, y: number, z: number }>} entities @param {string} kind @param {HTMLElement} stage */
	#drawEntities(entities, kind, stage) {
		for (const entity of entities) {
			this.#live.add(entity);
			const node = this.#node(entity, null, kind, stage);
			this.#position(node, entity.x, entity.y, entity.z);
		}
	}

	/** @param {HTMLElement} node @param {number} x @param {number} y @param {number} z */
	#position(node, x, y, z) {
		const fx = x.toFixed(3);
		const fy = y.toFixed(3);
		const fz = z.toFixed(3);
		let prev = this.#coords.get(node);
		if (!prev) {
			prev = {
				x: node.getAttribute('x') ?? '',
				y: node.getAttribute('y') ?? '',
				z: node.getAttribute('z') ?? '',
			};
			this.#coords.set(node, prev);
		}
		if (prev.x !== fx) { node.setAttribute('x', fx); prev.x = fx; }
		if (prev.y !== fy) { node.setAttribute('y', fy); prev.y = fy; }
		if (prev.z !== fz) { node.setAttribute('z', fz); prev.z = fz; }
	}

	/** @param {HTMLElement} source @param {string} kind */
	#copy(source, kind) {
		const node = document.createElement('game-sprite');
		for (const { name, value: content } of source.attributes) { node.setAttribute(name, content); }
		node.removeAttribute('id');
		node.setAttribute('data-instance', kind);
		node.setAttribute('aria-hidden', 'true');
		const image = source.querySelector('img');
		if (image) { node.append(image.cloneNode()); }
		return node;
	}

	/** @param {object} entity @param {HTMLElement | null} source @param {string} kind @param {HTMLElement} parent */
	#node(entity, source, kind, parent) {
		let node = this.#nodes.get(entity);
		if (!node) {
			node = source ? this.#copy(source, kind) : document.createElement('game-sprite');
			node.setAttribute('data-instance', kind);
			node.setAttribute('aria-hidden', 'true');
			parent.append(node);
			this.#nodes.set(entity, node);
		}
		return node;
	}
}
