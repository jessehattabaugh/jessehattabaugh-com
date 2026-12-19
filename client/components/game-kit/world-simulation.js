import { clamp, value } from './world-data.js';
/** @import { Control, EnemyWave, PlayerConfig, StageConfig, World } from './world-data.js' */

/** Parse player movement, combat, and health limits once from the player element.
 * @param {HTMLElement} player @returns {PlayerConfig} */
export function readPlayerConfig(player) {
	const minX = value(player, 'min-x', -2.7, -10, 10);
	const minY = value(player, 'min-y', 0.3, -2, 10);
	return {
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

/** Parse stage speed, length, name, and enemy wave definitions once on stage entry.
 * @param {HTMLElement} stage @param {EnemyWave[]} [previousWaves] @returns {StageConfig} */
export function readStageConfig(stage, previousWaves) {
	const stageSpeed = value(stage, 'speed', 18, 1, 60);
	const stageName = stage.getAttribute('name') ?? stage.id;
	const previous = previousWaves ? new Map(previousWaves.map((wave) => { return [wave.element, wave.spawned]; })) : null;
	/** @type {EnemyWave[]} */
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
	return {
		speed: stageSpeed,
		length: value(stage, 'length', 480, 10, 10000),
		name: stageName,
		waves,
	};
}

/** Clamp player movement to the authored bounds.
 * @param {World} world @param {PlayerConfig} playerConfig @param {number} x @param {number} y */
export function movePlayer(world, playerConfig, x, y) {
	world.player.x = clamp(x, playerConfig.minX, playerConfig.maxX);
	world.player.y = clamp(y, playerConfig.minY, playerConfig.maxY);
}

/**
 * Remove items failing predicate in place so fixed ticks avoid per-frame array allocations.
 * @template T
 * @param {T[]} list
 * @param {(item: T) => boolean} keep
 */
function compact(list, keep) {
	let write = 0;
	for (let read = 0; read < list.length; read++) {
		const item = list[read];
		if (keep(item)) {
			if (write !== read) { list[write] = item; }
			write++;
		}
	}
	list.length = write;
}

let cachedDecayDt = -1;
let cachedCameraDecay = 0;
let cachedBankDecay = 0;

/** Spawn scheduled enemy instances whose distance threshold has been reached.
 * @param {World} world @param {StageConfig} stageConfig */
function spawnEnemies(world, stageConfig) {
	for (const wave of stageConfig.waves) {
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

/** Advance enemies, fire enemy projectiles, and report direct collisions.
 * @param {World} world @param {number} dt @param {number} speed @param {PlayerConfig} playerConfig
 * @param {(source: string) => void} onHurt */
function stepEnemies(world, dt, speed, playerConfig, onHurt) {
	const playerRadius = playerConfig.radius;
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
			world.bullets.push({
				x: enemy.x, y: enemy.y, z: enemy.z,
				vx: (world.player.x - enemy.x) / travel, vy: (world.player.y - enemy.y) / travel,
				speed: enemy.shotSpeed,
			});
			enemy.nextShot = enemy.age + enemy.fireRate;
		}
		if (Math.abs(enemy.z - 3) < 0.8 && Math.hypot(enemy.x - world.player.x, enemy.y - world.player.y) <
			enemy.radius + playerRadius) {
			onHurt('enemy');
			enemy.z = -1;
		}
	}
	compact(world.enemies, (enemy) => { return enemy.z > 0.5 && enemy.health > 0; });
}

/** Advance player shots and enemy bullets, resolving hits and explosions.
 * @param {World} world @param {number} dt @param {number} speed @param {PlayerConfig} playerConfig
 * @param {{ onEnemyHit: (element: HTMLElement, remaining: number, destroyed: boolean, score: number) => void, onHurt: (source: string) => void }} callbacks */
function stepProjectiles(world, dt, speed, playerConfig, { onEnemyHit, onHurt }) {
	const playerHitRadius = playerConfig.radius + 0.16;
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
		const destroyed = enemy.health === 0;
		if (destroyed) {
			world.score += enemy.score;
			world.explosions.push({ x: enemy.x, y: enemy.y, z: enemy.z, age: 0 });
		}
		onEnemyHit(enemy.element, enemy.health, destroyed, world.score);
	}
	compact(world.shots, (shot) => { return shot.z < 160; });
	for (const bullet of world.bullets) {
		const previousZ = bullet.z;
		bullet.z -= (bullet.speed + speed) * dt;
		bullet.x += bullet.vx * dt;
		bullet.y += bullet.vy * dt;
		if (previousZ >= 3 && bullet.z <= 3 && Math.hypot(bullet.x - world.player.x, bullet.y - world.player.y) < playerHitRadius) {
			onHurt('projectile');
			bullet.z = -1;
		}
	}
	compact(world.bullets, (bullet) => { return bullet.z > 0.5; });
}

/** Advance one fixed simulation step for movement, camera smoothing, spawning, and collisions.
 * @param {World} world @param {number} dt @param {Control} input
 * @param {StageConfig} stageConfig @param {PlayerConfig} playerConfig
 * @param {{ onShoot: () => void, onEnemyHit: (element: HTMLElement, remaining: number, destroyed: boolean, score: number) => void, onHurt: (source: string) => void }} callbacks */
export function stepSimulation(world, dt, input, stageConfig, playerConfig, callbacks) {
	world.time += dt;
	const { speed } = stageConfig;
	world.distance += speed * dt;
	const diagonal = Math.max(1, Math.hypot(input.x, input.y));
	const movement = playerConfig.speed * dt;
	movePlayer(world, playerConfig, world.player.x + input.x / diagonal * movement, world.player.y + input.y / diagonal * movement);
	world.player.immune = Math.max(0, world.player.immune - dt);
	if (dt !== cachedDecayDt) {
		cachedDecayDt = dt;
		cachedCameraDecay = 1 - Math.exp(-dt * 5);
		cachedBankDecay = 1 - Math.exp(-dt * 10);
	}
	world.camera.x += (world.player.x * 0.32 - world.camera.x) * cachedCameraDecay;
	world.camera.y += (2.4 + world.player.y * 0.15 - world.camera.y) * cachedCameraDecay;
	world.bank += (input.x - world.bank) * cachedBankDecay;
	if (input.fire) { callbacks.onShoot(); }
	spawnEnemies(world, stageConfig);
	stepEnemies(world, dt, speed, playerConfig, callbacks.onHurt);
	stepProjectiles(world, dt, speed, playerConfig, callbacks);
	compact(world.explosions, (burst) => { burst.age += dt; return burst.age < 0.4; });
}
