import { test, expect } from '@playwright/test';
import { daySolarSummary } from '../../../shared/rainbow-hour/solar.js';

/** @param {import('@playwright/test').Page} page */
async function openSkyDetails(page) {
	const details = page.locator('details[data-sky-details]');
	if ((await details.count()) > 0 && !(await details.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; }))) {
		await details.locator('summary').click();
	}
}

/** @param {import('@playwright/test').Page} page */
async function openAdvanced(page) {
	const drawer = page.locator('details[data-advanced-tuning]');
	if (!(await drawer.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; }))) {
		await drawer.locator('summary').click();
	}
}

test('zero coordinates give morning and evening windows excluding midday', { tag: '@desktop' }, async ({ page }) => {
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('link', { name: 'Manually input latitude/longitude', exact: true }).click();
	await page.getByLabel('Latitude', { exact: true }).fill('0');
	await page.getByLabel('Longitude', { exact: true }).fill('0');
	await page.getByRole('button', { name: 'Check this location', exact: true }).click();
	await expect(page.locator('[data-verdict]')).toBeVisible({ timeout: 20000 });
	await openSkyDetails(page);
	const note = page.locator('[data-solar-note]');
	await expect(note).toBeVisible({ timeout: 20000 });
	await expect(note).toContainText('midday is excluded and Rainbow Hour splits into morning');
	await expect(note).toContainText('20°');
});

test('polar summer above-ceiling days are distinguished from below-horizon days', { tag: '@once' }, async ({ page }) => {
	const nowMs = Date.now();
	const summerLat = [80, -80, 90, -90].find((lat) => {
		const summary = daySolarSummary(nowMs, lat, 0, { maxAltitudeDeg: 10 });
		return summary.windows.length === 0 && summary.troughAltitudeDeg >= 10;
	});
	const winterLat = [80, -80].find((lat) => {
		const summary = daySolarSummary(nowMs, lat, 0, { maxAltitudeDeg: 10 });
		return summary.windows.length === 0 && summary.peakAltitudeDeg <= 2;
	});
	test.skip(summerLat === undefined && winterLat === undefined, 'Polar midnight-sun / polar-night test requires a non-equinox date.');

	if (summerLat !== undefined) {
		await page.goto(`/apps/rainbow-hour/?lat=${summerLat}&lon=0&maxAngle=10`);
		await openSkyDetails(page);
		const note = page.locator('[data-solar-note]');
		await expect(note).toBeVisible({ timeout: 20000 });
		await expect(note).toContainText('above your 10° maximum all day');
		await expect(note).toContainText('Increase the maximum sun angle');
		await expect(note).not.toContainText('below the 2° horizon threshold');

		await openAdvanced(page);
		await page.getByLabel('Maximum sun angle (°)', { exact: true }).fill('42');
		await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
		await expect(page).toHaveURL(/maxAngle=42/, { timeout: 20000 });
		await openSkyDetails(page);
		await expect(page.locator('[data-window]')).toBeVisible({ timeout: 20000 });
	}

	if (winterLat !== undefined) {
		await page.goto(`/apps/rainbow-hour/?lat=${winterLat}&lon=0&maxAngle=10`);
		await openSkyDetails(page);
		await expect(page.locator('[data-solar-note]')).toContainText('stays below the 2° horizon threshold', { timeout: 20000 });
	}
});

test('elevated viewpoint widens the solar window and surfaces the elevation allowance', { tag: '@once' }, async ({ page }) => {
	/** @returns {Promise<number>} */
	async function windowDurationMs() {
		const times = page.locator('[data-window] time');
		await expect(times).toHaveCount(2, { timeout: 20000 });
		const startIso = await times.nth(0).getAttribute('datetime');
		const endIso = await times.nth(1).getAttribute('datetime');
		return Date.parse(endIso ?? '') - Date.parse(startIso ?? '');
	}

	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&maxAngle=20&alt=0');
	await openSkyDetails(page);
	const baseNote = page.locator('[data-solar-note]');
	await expect(baseNote).toBeVisible({ timeout: 20000 });
	await expect(baseNote).not.toContainText('from your elevation');
	const baseDurationMs = await windowDurationMs();

	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&maxAngle=20&alt=1000');
	await openSkyDetails(page);
	const elevatedNote = page.locator('[data-solar-note]');
	await expect(elevatedNote).toBeVisible({ timeout: 20000 });
	await expect(elevatedNote).toContainText(/plus ~(0\.9|1\.0)° from your elevation/);
	const elevatedDurationMs = await windowDurationMs();
	expect(elevatedDurationMs).toBeGreaterThan(baseDurationMs);
});

test('all-day polar summer window fetches multi-bearing directional samples cleanly', { tag: '@once' }, async ({ page }) => {
	const nowMs = Date.now();
	const polarSummerLat = [80, -80].find((lat) => {
		return daySolarSummary(nowMs, lat, 0, { maxAltitudeDeg: 42 }).isMergedAllDay;
	});
	test.skip(polarSummerLat === undefined, 'All-day polar summer test requires a non-equinox date.');

	await page.goto(`/apps/rainbow-hour/?lat=${polarSummerLat}&lon=0&maxAngle=42`);
	await expect(page.locator('[data-verdict]')).toBeVisible({ timeout: 20000 });
	await openSkyDetails(page);
	await expect(page.locator('[data-solar-note]')).toContainText('merge into one all-day window');
	if ((await page.locator('#rainbow-error[role="alert"]').count()) === 0) {
		await expect(page.locator('[data-sky-checks]')).toBeVisible();
	}
});
