import { test, expect } from '@playwright/test';
import { daySolarSummary } from '../../shared/rainbow-hour/solar.js';

// No weather fixtures or intercepted requests: use the deployed Worker and live
// Open-Meteo. Both a forecast verdict and the documented service-unavailable
// alert are legitimate outcomes alongside Rainbow Hour timing.
test('initial page hides coordinate inputs and notifications until a location is provided', async ({ page, javaScriptEnabled }) => {
	await page.goto('/apps/rainbow-hour/');
	await expect(page.getByLabel('Latitude', { exact: true })).toBeHidden();
	await expect(page.getByLabel('Longitude', { exact: true })).toBeHidden();
	await expect(page.getByText('Enable Rainbow Hour Notifications', { exact: true })).toHaveCount(0);
	if (javaScriptEnabled) {
		await expect(page.getByRole('button', { name: 'Is it Rainbow Hour?', exact: true })).toBeVisible();
	} else {
		await expect(page.getByRole('button', { name: 'Is it Rainbow Hour?', exact: true })).toBeHidden();
	}
	const guideImages = page.locator('[data-rainbow-guide] img');
	await expect(guideImages).toHaveCount(3);
	/** @param {number} index */
	async function checkGuideImage(index) {
		const img = guideImages.nth(index);
		await img.scrollIntoViewIfNeeded();
		await expect.poll(() => {
			return img.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
		}).toBe(true);
	}
	await checkGuideImage(0);
	await checkGuideImage(1);
	await checkGuideImage(2);
});

test('manual coordinates reveal hidden inputs and render a forecast with or without JavaScript', async ({ page }) => {
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('link', { name: 'Manually input latitude/longitude', exact: true }).click();
	await expect(page.getByLabel('Latitude', { exact: true })).toBeVisible();
	await page.getByLabel('Latitude', { exact: true }).fill('40.7128');
	await page.getByLabel('Longitude', { exact: true }).fill('-74.006');
	await page.getByRole('button', { name: 'Check this location', exact: true }).click();
	const verdict = page.locator('[data-verdict]');
	await expect(verdict).toBeVisible({ timeout: 20000 });
	await expect(verdict).toContainText(/Rainbow Hour/);
	await expect(page.getByRole('button', { name: 'Is it Rainbow Hour?', exact: true })).toHaveCount(0);
	const art = page.locator('[data-sky-art]');
	await expect(art).toBeVisible();
	await expect.poll(() => {
		return art.evaluate((img) => { return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0; });
	}).toBe(true);
	await expect(page.locator('[data-calculated-at]')).toContainText('sun height shifts daily with your latitude and the seasons');
	await expect(page.locator('[data-solar-note]')).toContainText('Today’s sun peaks at');
	await expect(page.locator('[data-solar-note]')).toContainText('20°');
	const skyChecks = page.locator('[data-sky-checks]');
	const isUnavailable = (await page.locator('[role="alert"]').count()) > 0;
	if (!isUnavailable) {
		await expect(skyChecks).toBeVisible();
		await expect(skyChecks).toContainText('Sun side');
		await expect(skyChecks).toContainText('Rain curtain');
		await expect(skyChecks).toContainText('Viewpoint & Earth’s curve');
	}
	await expect(page.getByRole('link', { name: 'Enable Rainbow Hour Notifications', exact: true })).toBeVisible();
	// Fragment content appears before the View Transition finishes updating history.
	await expect(page).toHaveURL(/lat=40\.7128&lon=-74\.006/);
	await page.reload();
	await expect(page.locator('[data-verdict]')).toBeVisible();
});

test('invalid coordinates keep submitted values, reveal manual inputs, and explain the error', async ({ page }) => {
	const response = await page.goto('/apps/rainbow-hour/?lat=100&lon=-74.006');
	expect(response?.status()).toBe(422);
	await expect(page.getByRole('alert')).toContainText('latitude within ±90');
	await expect(page.getByLabel('Latitude', { exact: true })).toBeVisible();
	await expect(page.getByLabel('Latitude', { exact: true })).toHaveValue('100');
	await expect(page.getByLabel('Longitude', { exact: true })).toHaveValue('-74.006');
});

test('zero latitude and longitude are valid coordinates', async ({ page }) => {
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('link', { name: 'Manually input latitude/longitude', exact: true }).click();
	await page.getByLabel('Latitude', { exact: true }).fill('0');
	await page.getByLabel('Longitude', { exact: true }).fill('0');
	await page.getByRole('button', { name: 'Check this location', exact: true }).click();
	await expect(page.locator('[data-verdict]')).toBeVisible({ timeout: 20000 });
});

test('Is it Rainbow Hour CTA uses geolocation, hides itself, persists in localStorage, and updates location', async ({ page, context, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Geolocation and localStorage require browser JavaScript.');
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation({ latitude: 40.7128, longitude: -74.006 });
	await page.goto('/apps/rainbow-hour/');
	const cta = page.getByRole('button', { name: 'Is it Rainbow Hour?', exact: true });
	await cta.click();
	await expect(cta).toHaveCount(0, { timeout: 20000 });
	await expect(page.locator('[data-verdict]')).toBeVisible({ timeout: 20000 });
	await expect(page.locator('[data-coords]')).toContainText('40.71°, -74.01°');
	await expect(page.locator('[data-rainbow]')).toHaveAttribute('data-sky', /^(rainbow|too-cloudy|rain-soon|clear-sky)$/);
	await expect(page.getByRole('status', { name: 'Sun position' })).toHaveText(/Sun -?\d+° above the horizon\./);
	await expect(page.getByRole('link', { name: 'Enable Rainbow Hour Notifications', exact: true })).toBeVisible();

	// Revisit the clean URL and confirm localStorage restores the location automatically.
	await page.goto('/apps/rainbow-hour/');
	await expect(page.locator('[data-coords]')).toContainText('40.71°, -74.01°', { timeout: 20000 });
	await expect(page.getByRole('button', { name: 'Is it Rainbow Hour?', exact: true })).toHaveCount(0);

	// Update location from current geolocation.
	await context.setGeolocation({ latitude: 47.6062, longitude: -122.3321 });
	await page.getByRole('button', { name: 'Update from my location', exact: true }).click();
	await expect(page.locator('[data-coords]')).toContainText('47.61°, -122.33°', { timeout: 20000 });

	// Update location manually from the result view.
	await page.getByRole('link', { name: 'Manually input latitude/longitude', exact: true }).click();
	await page.getByLabel('Latitude', { exact: true }).fill('35.6762');
	await page.getByLabel('Longitude', { exact: true }).fill('139.6503');
	await page.getByRole('button', { name: 'Update location', exact: true }).click();
	await expect(page.locator('[data-coords]')).toContainText('35.6762°, 139.6503°', { timeout: 20000 });
});

test('geolocation denial reveals the manual coordinate form', async ({ page, context, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Geolocation is a browser JavaScript API; manual coordinates are covered in all projects.');
	await context.clearPermissions();
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('button', { name: 'Is it Rainbow Hour?', exact: true }).click();
	await expect(page.getByRole('status', { name: 'Location' })).toContainText('Location unavailable', { timeout: 15000 });
	await expect(page.getByLabel('Latitude', { exact: true })).toBeVisible();
	await expect(page.getByLabel('Latitude', { exact: true })).toBeEditable();
});

test('enhanced requests fall back to native navigation when offline', async ({ page, context, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Exercises fetch fallback; native forms are covered in all projects.');
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('link', { name: 'Manually input latitude/longitude', exact: true }).click();
	await page.getByLabel('Latitude', { exact: true }).fill('0');
	await page.getByLabel('Longitude', { exact: true }).fill('0');
	await context.setOffline(true);
	const navigation = page.waitForEvent('framenavigated', { predicate: (frame) => { return frame === page.mainFrame(); } });
	try {
		await page.getByRole('button', { name: 'Check this location', exact: true }).click();
		await navigation;
	} finally { await context.setOffline(false); }
	await page.reload();
	await expect(page.locator('[data-verdict]')).toBeVisible({ timeout: 20000 });
});

test('maximum sun angle and radar tuning settings can be customized and persist across reloads and saved sessions', async ({ page, javaScriptEnabled }) => {
	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006');
	const angleInput = page.getByLabel('Maximum sun angle (°)', { exact: true });
	const radiusInput = page.getByLabel('Rain search radius (miles)', { exact: true });
	const cloudInput = page.getByLabel('Max sun-side clouds (%)', { exact: true });
	const rainProbInput = page.getByLabel('Minimum rain chance (%)', { exact: true });
	const altInput = page.getByLabel('Your altitude (m, optional)', { exact: true });

	await expect(angleInput).toHaveValue('20', { timeout: 20000 });
	await expect(radiusInput).toHaveValue('15');
	await expect(cloudInput).toHaveValue('65');
	await expect(rainProbInput).toHaveValue('30');
	await expect(page.locator('[data-angle-hint]')).toContainText('At 20°, arcs reach at least 22° high.');

	await angleInput.fill('42');
	await radiusInput.fill('22');
	await cloudInput.fill('45');
	await rainProbInput.fill('50');
	await altInput.fill('350');
	await page.getByRole('button', { name: 'Apply settings', exact: true }).click();

	await expect(page).toHaveURL(/maxAngle=42/, { timeout: 20000 });
	await expect(page).toHaveURL(/rainRadius=22/);
	await expect(page).toHaveURL(/maxCloud=45/);
	await expect(page).toHaveURL(/minRainProb=50/);
	await expect(page).toHaveURL(/alt=350/);
	await expect(angleInput).toHaveValue('42');
	await expect(radiusInput).toHaveValue('22');
	await expect(cloudInput).toHaveValue('45');
	await expect(rainProbInput).toHaveValue('50');
	await expect(altInput).toHaveValue('350');
	await expect(page.locator('[data-solar-note]')).toContainText('42°');
	await expect(page.locator('[data-angle-hint]')).toContainText('At 42°, arcs reach at least 0° high.');
	if ((await page.locator('[data-sky-checks]').count()) > 0) {
		await expect(page.locator('[data-sky-checks]')).toContainText('350 m');
		await expect(page.locator('[data-sky-checks]')).toContainText('Manual height');
	}

	await page.reload();
	await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42');
	await expect(page.getByLabel('Rain search radius (miles)', { exact: true })).toHaveValue('22');
	await expect(page.getByLabel('Max sun-side clouds (%)', { exact: true })).toHaveValue('45');
	await expect(page.getByLabel('Minimum rain chance (%)', { exact: true })).toHaveValue('50');
	await expect(page.getByLabel('Your altitude (m, optional)', { exact: true })).toHaveValue('350');

	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/');
		await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42', { timeout: 20000 });
		await expect(page.getByLabel('Rain search radius (miles)', { exact: true })).toHaveValue('22');
		await expect(page.getByLabel('Max sun-side clouds (%)', { exact: true })).toHaveValue('45');
		await expect(page.getByLabel('Minimum rain chance (%)', { exact: true })).toHaveValue('50');
		await expect(page.getByLabel('Your altitude (m, optional)', { exact: true })).toHaveValue('350');
	}
});

test('low-latitude sun splits Rainbow Hour into morning and evening windows excluding midday', async ({ page }) => {
	await page.goto('/apps/rainbow-hour/?lat=0&lon=0');
	const note = page.locator('[data-solar-note]');
	await expect(note).toBeVisible({ timeout: 20000 });
	await expect(note).toContainText('midday is excluded and Rainbow Hour splits into morning');
	await expect(note).toContainText('20°');
});

test('invalid maximum sun angle returns 422, preserves the submitted value, and keeps saved preferences intact', async ({ page, javaScriptEnabled }) => {
	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&maxAngle=42');
		await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42', { timeout: 20000 });
	}
	/** @param {string} badAngle */
	async function assertInvalidAngle(badAngle) {
		const response = await page.goto(`/apps/rainbow-hour/?lat=40.7128&lon=-74.006&maxAngle=${badAngle}`);
		expect(response?.status()).toBe(422);
		await expect(page.getByRole('alert')).toContainText('between 10° and 42°');
		const angleInput = page.getByLabel('Maximum sun angle (°)', { exact: true });
		await expect(angleInput).toBeVisible();
		await expect(angleInput).toHaveValue(badAngle);
		await expect(page.getByText('Enable Rainbow Hour Notifications', { exact: true })).toHaveCount(0);
	}
	await assertInvalidAngle('60');
	await assertInvalidAngle('5');
	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/');
		await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42', { timeout: 20000 });
	}
});

test('invalid tuning parameters return 422, preserve submitted values, and hide notifications', async ({ page }) => {
	/** @param {string} param @param {string} label @param {string} value @param {string} text */
	async function assertInvalidParam(param, label, value, text) {
		const response = await page.goto(`/apps/rainbow-hour/?lat=40.7128&lon=-74.006&${param}`);
		expect(response?.status()).toBe(422);
		await expect(page.getByRole('alert')).toContainText(text);
		await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
		await expect(page.getByText('Enable Rainbow Hour Notifications', { exact: true })).toHaveCount(0);
	}
	await assertInvalidParam('rainRadius=99', 'Rain search radius (miles)', '99', 'between 5 and 25 miles');
	await assertInvalidParam('maxCloud=10', 'Max sun-side clouds (%)', '10', 'between 20% and 95%');
	await assertInvalidParam('minRainProb=95', 'Minimum rain chance (%)', '95', 'between 10% and 80%');
	await assertInvalidParam('alt=99999', 'Your altitude (m, optional)', '99999', 'between -500 and 9000 meters');
});

test('polar summer above-ceiling days are distinguished from below-horizon days', async ({ page }) => {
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
		const note = page.locator('[data-solar-note]');
		await expect(note).toBeVisible({ timeout: 20000 });
		await expect(note).toContainText('above your 10° maximum all day');
		await expect(note).toContainText('Increase the maximum sun angle');
		await expect(note).not.toContainText('below the 2° horizon threshold');

		await page.getByLabel('Maximum sun angle (°)', { exact: true }).fill('42');
		await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
		await expect(page.locator('[data-window]')).toBeVisible({ timeout: 20000 });
	}

	if (winterLat !== undefined) {
		await page.goto(`/apps/rainbow-hour/?lat=${winterLat}&lon=0&maxAngle=10`);
		await expect(page.locator('[data-solar-note]')).toContainText('stays below the 2° horizon threshold', { timeout: 20000 });
	}
});

test('elevated viewpoint widens the solar window and surfaces the elevation allowance', async ({ page }) => {
	/** @returns {Promise<number>} */
	async function windowDurationMs() {
		const times = page.locator('[data-window] time');
		await expect(times).toHaveCount(2, { timeout: 20000 });
		const startIso = await times.nth(0).getAttribute('datetime');
		const endIso = await times.nth(1).getAttribute('datetime');
		return Date.parse(endIso ?? '') - Date.parse(startIso ?? '');
	}

	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&maxAngle=20&alt=0');
	const baseNote = page.locator('[data-solar-note]');
	await expect(baseNote).toBeVisible({ timeout: 20000 });
	await expect(baseNote).not.toContainText('from your elevation');
	const baseDurationMs = await windowDurationMs();

	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&maxAngle=20&alt=1000');
	const elevatedNote = page.locator('[data-solar-note]');
	await expect(elevatedNote).toBeVisible({ timeout: 20000 });
	await expect(elevatedNote).toContainText(/plus ~(0\.9|1\.0)° from your elevation/);
	const elevatedDurationMs = await windowDurationMs();
	expect(elevatedDurationMs).toBeGreaterThan(baseDurationMs);
});

test('all-day polar summer window fetches multi-bearing directional samples cleanly', async ({ page }) => {
	const nowMs = Date.now();
	const polarSummerLat = [80, -80].find((lat) => {
		return daySolarSummary(nowMs, lat, 0, { maxAltitudeDeg: 42 }).isMergedAllDay;
	});
	test.skip(polarSummerLat === undefined, 'All-day polar summer test requires a non-equinox date.');

	await page.goto(`/apps/rainbow-hour/?lat=${polarSummerLat}&lon=0&maxAngle=42`);
	await expect(page.locator('[data-verdict]')).toBeVisible({ timeout: 20000 });
	await expect(page.locator('[data-solar-note]')).toContainText('merge into one all-day window');
	if ((await page.locator('[role="alert"]').count()) === 0) {
		await expect(page.locator('[data-sky-checks]')).toBeVisible();
	}
});
