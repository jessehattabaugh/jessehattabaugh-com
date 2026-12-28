import { test, expect } from '@playwright/test';

/** @param {import('@playwright/test').Page} page */
async function openAdvanced(page) {
	const drawer = page.locator('details[data-advanced-tuning]');
	if (!(await drawer.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; }))) {
		await drawer.locator('summary').click();
	}
}

/** @param {import('@playwright/test').Page} page */
async function openSkyDetails(page) {
	const details = page.locator('details[data-sky-details]');
	if ((await details.count()) > 0 && !(await details.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; }))) {
		await details.locator('summary').click();
	}
}

test('alert threshold slider and quick-select presets update the reactive infographic and persist', async ({ page, javaScriptEnabled }) => {
	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006');
	const output = page.locator('[data-threshold-output]');
	const tier = page.locator('[data-threshold-tier]');
	const diagram = page.locator('[data-threshold-diagram]');
	await expect(output).toHaveText('70%+', { timeout: 20000 });
	await expect(tier).toHaveText('Balanced');
	await expect(diagram.locator('svg[data-sim-overlay]')).toBeVisible();
	await expect(page.locator('[data-threshold-bars]')).toContainText('Sun Angle');
	await expect(page.locator('[data-threshold-bars]')).not.toContainText('Sun Low');

	if (javaScriptEnabled) {
		const slider = page.locator('#score-threshold');
		await slider.evaluate((el) => {
			if (!(el instanceof HTMLInputElement)) { return; }
			el.value = '60';
			el.dispatchEvent(new Event('input', { bubbles: true }));
		});
		await expect(output).toHaveText('60%+');
		expect(page.url()).not.toContain('threshold=60');
		await slider.evaluate((el) => {
			el.dispatchEvent(new Event('change', { bubbles: true }));
		});
		await expect(page).toHaveURL(/threshold=60/);
		await expect(page.locator('rainbow-hour')).toHaveAttribute('data-threshold', '60');
	}

	/** @param {string} name */
	const readVar = (name) => {
		return diagram.evaluate((el, prop) => { return Number(getComputedStyle(el).getPropertyValue(prop)); }, name);
	};

	await page.getByRole('link', { name: 'Frequent 45%', exact: true }).click();
	await expect(page).toHaveURL(/threshold=45/, { timeout: 20000 });
	await expect(output).toHaveText('45%+');
	await expect(tier).toHaveText('Frequent');
	const freqSunY = await readVar('--sim-sun-y');
	const freqCloudX = await readVar('--sim-cloud-x');
	const freqCloudOpacity = await readVar('--sim-cloud-opacity');
	const freqRainX = await readVar('--sim-rain-x');
	const freqRainbowY = await readVar('--sim-rainbow-y');
	const freqRainbowScale = await readVar('--sim-rainbow-scale');
	await expect(diagram.locator('[data-sim-angle-text]')).toHaveText('29°');

	await page.getByRole('link', { name: 'Infrequent 85%', exact: true }).click();
	await expect(page).toHaveURL(/threshold=85/, { timeout: 20000 });
	await expect(output).toHaveText('85%+');
	await expect(tier).toHaveText('Infrequent');
	// Higher threshold = lower sun (larger sunY), higher rainbow (smaller rainbowY), clearer sky (smaller cloudX/opacity), closer rain (smaller rainX, larger rainbowScale).
	expect(await readVar('--sim-sun-y')).toBeGreaterThan(freqSunY);
	expect(await readVar('--sim-rainbow-y')).toBeLessThan(freqRainbowY);
	expect(await readVar('--sim-cloud-x')).toBeLessThan(freqCloudX);
	expect(await readVar('--sim-cloud-opacity')).toBeLessThan(freqCloudOpacity);
	expect(await readVar('--sim-rain-x')).toBeLessThan(freqRainX);
	expect(await readVar('--sim-rainbow-scale')).toBeGreaterThan(freqRainbowScale);
	await expect(diagram.locator('[data-sim-angle-text]')).toHaveText('20°');

	await page.locator('nav[data-feed-tabs]').getByRole('link', { name: 'Most Recent', exact: true }).click();
	await expect(page).toHaveURL(/feed=recent/, { timeout: 20000 });
	await expect(page).toHaveURL(/threshold=85/);
	await expect(page.locator('[data-threshold-output]')).toHaveText('85%+');
	await expect(page.locator('[data-threshold-tier]')).toHaveText('Infrequent');

	await openAdvanced(page);
	await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
	await expect(page).toHaveURL(/threshold=85/, { timeout: 20000 });
	await expect(page.locator('[data-threshold-output]')).toHaveText('85%+');
	await expect(page.locator('[data-threshold-tier]')).toHaveText('Infrequent');

	await page.reload();
	await expect(page.locator('[data-threshold-output]')).toHaveText('85%+');
	await expect(page.locator('[data-threshold-tier]')).toHaveText('Infrequent');

	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/');
		await expect(page.locator('[data-threshold-output]')).toHaveText('85%+', { timeout: 20000 });
	}
});

test('non-multiple-of-5 score threshold is preserved without rounding', { tag: '@desktop' }, async ({ page }) => {
	const response = await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&threshold=72');
	expect(response?.status()).toBe(200);
	await expect(page).toHaveURL(/threshold=72/);
	await expect(page.locator('#score-threshold')).toHaveValue('72', { timeout: 20000 });
	await expect(page.locator('rainbow-hour')).toHaveAttribute('data-threshold', '72');
	await expect(page.locator('[data-threshold-output]')).toHaveText('72%+');
});

test('invalid score threshold returns 422 and explains the valid range', { tag: '@once' }, async ({ page }) => {
	const response = await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&threshold=150');
	expect(response?.status()).toBe(422);
	await expect(page.getByRole('alert')).toContainText('between 0% and 100%');
	await expect(page.getByText('Enable Rainbow Hour Notifications', { exact: true })).toHaveCount(0);
});

test('advanced radar tuning settings live in a collapsed drawer, persist across reloads, and auto-open on 422', async ({ page, javaScriptEnabled }) => {
	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006');
	const drawer = page.locator('details[data-advanced-tuning]');
	await expect(drawer).toBeVisible({ timeout: 20000 });
	expect(await drawer.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; })).toBe(false);
	await openAdvanced(page);

	const angleInput = page.getByLabel('Maximum sun angle (°)', { exact: true });
	const radiusInput = page.getByLabel('Rain search radius (miles)', { exact: true });
	const cloudInput = page.getByLabel('Max sun-side clouds (%)', { exact: true });
	const rainProbInput = page.getByLabel('Minimum rain chance (%)', { exact: true });
	const altInput = page.getByLabel('Your altitude (m, optional)', { exact: true });

	await expect(angleInput).toHaveValue('20');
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
	await openAdvanced(page);
	await expect(angleInput).toHaveValue('42');
	await expect(radiusInput).toHaveValue('22');
	await expect(cloudInput).toHaveValue('45');
	await expect(rainProbInput).toHaveValue('50');
	await expect(altInput).toHaveValue('350');
	await openSkyDetails(page);
	await expect(page.locator('[data-solar-note]')).toContainText('42°');
	await expect(page.locator('[data-angle-hint]')).toContainText('At 42°, arcs reach at least 0° high.');

	await page.reload();
	await openAdvanced(page);
	await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42');
	await expect(page.getByLabel('Rain search radius (miles)', { exact: true })).toHaveValue('22');
	await expect(page.getByLabel('Max sun-side clouds (%)', { exact: true })).toHaveValue('45');
	await expect(page.getByLabel('Minimum rain chance (%)', { exact: true })).toHaveValue('50');
	await expect(page.getByLabel('Your altitude (m, optional)', { exact: true })).toHaveValue('350');

	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/');
		await openAdvanced(page);
		await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42', { timeout: 20000 });
		await expect(page.getByLabel('Rain search radius (miles)', { exact: true })).toHaveValue('22');
		await expect(page.getByLabel('Max sun-side clouds (%)', { exact: true })).toHaveValue('45');
		await expect(page.getByLabel('Minimum rain chance (%)', { exact: true })).toHaveValue('50');
		await expect(page.getByLabel('Your altitude (m, optional)', { exact: true })).toHaveValue('350');
	}
});

test('invalid maximum sun angle returns 422, auto-opens Advanced drawer, preserves value, and keeps saved preferences', { tag: '@desktop' }, async ({ page, javaScriptEnabled }) => {
	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&maxAngle=42');
		await openAdvanced(page);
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
		await openAdvanced(page);
		await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42', { timeout: 20000 });
	}
});

test('invalid tuning parameters return 422, auto-open Advanced drawer, preserve submitted values, and hide notifications', { tag: '@once' }, async ({ page }) => {
	/** @param {string} param @param {string} label @param {string} value @param {string} text */
	async function assertInvalidParam(param, label, value, text) {
		const response = await page.goto(`/apps/rainbow-hour/?lat=40.7128&lon=-74.006&${param}`);
		expect(response?.status()).toBe(422);
		await expect(page.getByRole('alert')).toContainText(text);
		await expect(page.getByLabel(label, { exact: true })).toBeVisible();
		await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
		await expect(page.getByText('Enable Rainbow Hour Notifications', { exact: true })).toHaveCount(0);
	}
	await assertInvalidParam('rainRadius=99', 'Rain search radius (miles)', '99', 'between 5 and 25 miles');
	await assertInvalidParam('maxCloud=10', 'Max sun-side clouds (%)', '10', 'between 20% and 95%');
	await assertInvalidParam('minRainProb=95', 'Minimum rain chance (%)', '95', 'between 10% and 80%');
	await assertInvalidParam('alt=99999', 'Your altitude (m, optional)', '99999', 'between -500 and 9000 meters');
});
