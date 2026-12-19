import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';
import { elementPixelHash } from '../shared/fixtures.js';

const game = paths.aetherWing;
const docs = paths.gameKit;

/** @param {import('@playwright/test').Page} page @param {string} url */
async function openWorld(page, url = game) {
	await page.goto(url);
	const viewport = page.getByRole('group', { name: url === docs ? 'Training world viewport' : 'Aether Wing world viewport', exact: true });
	await expect(page.getByRole('button', { name: 'Launch', exact: true })).toBeEnabled();
	return viewport;
}

/** @param {import('@playwright/test').Locator} viewport */
function playerBounds(viewport) {
	return viewport.evaluate((screen) => {
		const bounds = screen.querySelector('game-sprite[actor="player"]')?.getBoundingClientRect();
		if (!bounds) { throw new Error('Missing player sprite'); }
		return { x: bounds.x, y: bounds.y, width: bounds.width };
	});
}

test('the games showcase and component documentation link to Aether Wing', async ({ page }) => {
	await page.goto(paths.games);
	await expect(page.getByRole('heading', { name: 'Games', exact: true, level: 1 })).toBeVisible();
	await page.getByRole('heading', { name: 'Aether Wing' }).getByRole('link').click();
	await expect(page.getByRole('heading', { name: 'Aether Wing', exact: true, level: 1 })).toBeVisible();
	await page.goto(docs);
	await page.getByRole('link', { name: 'Play Aether Wing', exact: true }).click();
	await expect(page).toHaveURL(new RegExp(game));
});

test('CSS projection, steering, targeting and sector completion work without scripting', async ({ page, javaScriptEnabled }) => {
	test.skip(javaScriptEnabled, 'Exercises native HTML controls and CSS animation.');
	await page.goto(game);
	const viewport = page.getByRole('group', { name: 'Aether Wing world viewport' });
	await expect(viewport).toBeVisible();
	const initial = await playerBounds(viewport);
	await page.getByRole('radio', { name: 'Left', exact: true }).check();
	await expect.poll(async () => { return (await playerBounds(viewport)).x; }).toBeLessThan(initial.x);
	const paletteColor = () => { return viewport.evaluate((screen) => {
		const ground = screen.querySelector('game-stage:first-of-type game-layer[mode="perspective"] > game-tilemap');
		return ground ? getComputedStyle(ground).getPropertyValue('--grid-color') : '';
	}); };
	const initialColor = await paletteColor();
	await page.getByRole('checkbox', { name: 'Run course' }).check();
	await expect.poll(paletteColor).not.toBe(initialColor);
	await page.getByRole('checkbox', { name: 'Pause motion' }).check();
	await page.getByRole('checkbox', { name: 'Shoot moth', exact: true }).check();
	await expect(viewport.getByText(/Sector cleared/).filter({ visible: true })).toBeVisible();
	await page.getByRole('radio', { name: 'Amber Expanse', exact: true }).check();
	await page.getByRole('checkbox', { name: 'Shoot scarab', exact: true }).check();
	await page.getByRole('checkbox', { name: 'Shoot moth', exact: true }).check();
	await page.getByRole('radio', { name: 'Violet Citadel', exact: true }).check();
	const runway = viewport.getByRole('img', { name: 'Violet Citadel runway' });
	await expect(runway).toBeVisible();
	await expect(runway).toHaveCSS('background-image', /\/games\/aether-wing\/citadel-runway\.png/);
	const runwayPosition = await runway.evaluate((tilemap) => { return getComputedStyle(tilemap).backgroundPositionY; });
	await page.getByRole('checkbox', { name: 'Pause motion' }).uncheck();
	await expect(runway).not.toHaveCSS('background-position-y', runwayPosition);
	await page.getByRole('checkbox', { name: 'Pause motion' }).check();
	await page.getByRole('checkbox', { name: 'Shoot sentinel', exact: true }).check();
	await page.getByRole('checkbox', { name: 'Shoot scarab', exact: true }).check();
	await expect(page.getByRole('status').filter({ hasText: 'All sectors cleared.' })).toBeVisible();
	await page.getByRole('button', { name: 'Reset course' }).click();
	await expect(page.getByRole('radio', { name: 'Emerald Reach', exact: true })).toBeChecked();
	await expect(page.getByRole('checkbox', { name: 'Shoot moth', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Launch', exact: true })).toBeHidden();
	expect(await page.getByRole('main').evaluate(() => { return document.documentElement.scrollWidth <= innerWidth; })).toBe(true);
});

test('forward motion, palette cycling and player movement animate the projected world', async ({ page, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Real-time simulation requires scripting.');
	const viewport = await openWorld(page);
	const pixels = () => { return elementPixelHash(viewport, { animations: 'allow' }); };
	const initial = await pixels();
	await page.getByRole('button', { name: 'Launch', exact: true }).click();
	await expect.poll(pixels).not.toBe(initial);
	await expect(page.getByLabel('Route progress', { exact: true })).not.toHaveText('0%');
	await viewport.focus();
	const beforeMove = await playerBounds(viewport);
	await page.keyboard.down('ArrowRight');
	await expect.poll(async () => { return (await playerBounds(viewport)).x; }).toBeGreaterThan(beforeMove.x);
	await page.keyboard.up('ArrowRight');
	await page.keyboard.down('ArrowUp');
	await expect.poll(async () => { return (await playerBounds(viewport)).y; }).toBeLessThan(beforeMove.y);
	await page.keyboard.up('ArrowUp');
	await viewport.press('Escape');
	await expect(page.getByRole('status', { name: 'Flight status' })).toContainText('Paused');
	const paused = await pixels();
	await page.waitForTimeout(300);
	expect(await pixels()).toBe(paused);
	await page.getByRole('button', { name: 'Resume', exact: true }).click();
	await expect.poll(pixels).not.toBe(paused);
});

test('held fire destroys real enemies and awards score in the documented training world', async ({ page, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Real-time combat requires scripting.');
	const viewport = await openWorld(page, docs);
	await page.getByRole('button', { name: 'Launch', exact: true }).click();
	await viewport.focus();
	await page.keyboard.down('Space');
	await expect(page.getByLabel('Score', { exact: true })).not.toHaveText('000000', { timeout: 8000 });
	await page.keyboard.up('Space');
	await page.getByRole('button', { name: 'Pause', exact: true }).click();
	await expect(page.getByLabel('Shield', { exact: true })).toHaveText('3');
});

test('projectiles and enemy contact drain shield and restart restores the player', async ({ page, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Real-time combat requires scripting.');
	const viewport = await openWorld(page, docs);
	// This is an authoring use case. Tune the live HTML definition before launch.
	await viewport.evaluate((canvas) => {
		const world = canvas.closest('game-world');
		world?.querySelector('game-sprite[actor="player"]')?.setAttribute('max-health', '1');
		world?.addEventListener('game-player-hit', (event) => { canvas.dataset.hitSource = /** @type {CustomEvent<{ source: string }>} */ (event).detail.source; });
	});
	await page.getByRole('button', { name: 'Restart flight' }).click();
	await expect(page.getByRole('status', { name: 'Flight status' })).toContainText('Ship lost', { timeout: 10000 });
	await expect(page.getByLabel('Shield', { exact: true })).toHaveText('0');
	await expect(viewport).toHaveAttribute('data-hit-source', 'projectile');
	await viewport.evaluate((screen) => {
		const enemy = screen.querySelector('game-sprite[actor="enemy"]:not([data-instance])');
		enemy?.setAttribute('fire-rate', '0');
		enemy?.setAttribute('z', '8');
	});
	await page.getByRole('button', { name: 'Fly again', exact: true }).click();
	await expect(page.getByLabel('Shield', { exact: true })).toHaveText('1');
	await expect(page.getByRole('status', { name: 'Flight status' })).toContainText('Ship lost', { timeout: 10000 });
	await expect(viewport).toHaveAttribute('data-hit-source', 'enemy');
});

test('authored stage lengths advance through distinct scenery and culminate in a replayable win', async ({ page, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Real-time stage progression requires scripting.');
	const viewport = await openWorld(page);
	await viewport.evaluate((canvas) => {
		const world = canvas.closest('game-world');
		if (!world) { return; }
		for (const stage of world.querySelectorAll('game-stage')) {
			stage.setAttribute('length', '18');
			stage.setAttribute('speed', '12');
			for (const wave of stage.querySelectorAll('game-sprite[actor="enemy"]:not([data-instance])')) { wave.setAttribute('count', '0'); }
		}
	});
	await page.getByRole('button', { name: 'Launch', exact: true }).click();
	await expect(page.getByLabel('Sector', { exact: true })).toHaveText('Amber Expanse', { timeout: 6000 });
	await expect(page.getByLabel('Sector', { exact: true })).toHaveText('Violet Citadel', { timeout: 6000 });
	await expect(viewport.getByRole('img', { name: 'Violet Citadel runway' })).toBeVisible();
	await expect(page.getByRole('status', { name: 'Flight status' })).toHaveText('Flight complete. All sectors cleared.', { timeout: 6000 });
	await page.getByRole('button', { name: 'Fly again', exact: true }).click();
	await expect(page.getByLabel('Sector', { exact: true })).toHaveText('Emerald Reach');
	await expect(page.getByLabel('Score', { exact: true })).toHaveText('000000');
});

test('Space activates focused lifecycle buttons', async ({ page, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Exercises the lifecycle controls in the enhanced game.');
	const viewport = await openWorld(page);
	const launch = page.getByRole('button', { name: 'Launch', exact: true });
	const pause = page.getByRole('button', { name: 'Pause', exact: true });
	const resume = page.getByRole('button', { name: 'Resume', exact: true });
	const restart = page.getByRole('button', { name: 'Restart flight', exact: true });
	const progress = page.getByLabel('Route progress', { exact: true });
	const percent = async () => { return Number.parseInt(await progress.innerText(), 10); };

	await viewport.focus();
	await page.keyboard.press('Tab');
	await expect(launch).toBeFocused();
	await page.keyboard.press('Space');
	await expect(viewport).toBeFocused();
	await expect.poll(percent).toBeGreaterThanOrEqual(3);

	await page.keyboard.press('Tab');
	await expect(pause).toBeFocused();
	await page.keyboard.press('Space');
	await expect(resume).toBeFocused();
	await page.keyboard.press('Space');
	await expect(viewport).toBeFocused();

	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	await expect(restart).toBeFocused();
	const beforeRestart = await percent();
	await page.keyboard.press('Space');
	await expect.poll(percent).toBeLessThan(beforeRestart);
});

test('native direction and fire buttons support touch and keyboard activation', async ({ page, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Real-time controls require scripting.');
	const viewport = await openWorld(page);
	const initial = await playerBounds(viewport);
	await page.getByRole('button', { name: 'Launch', exact: true }).click();
	await page.getByRole('button', { name: 'Fly left', exact: true }).click();
	await page.getByRole('button', { name: 'Fly up', exact: true }).click();
	await expect.poll(async () => { return (await playerBounds(viewport)).x; }).toBeLessThan(initial.x);
	await page.getByRole('button', { name: 'Fire', exact: true }).press('Enter');
	await viewport.press('p');
	await expect(page.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
});
