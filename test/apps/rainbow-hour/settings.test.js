import { test, expect } from '@playwright/test';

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

test('invalid maximum sun angle returns 422, preserves the submitted value, and keeps saved preferences intact', { tag: '@desktop' }, async ({ page, javaScriptEnabled }) => {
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

test('invalid tuning parameters return 422, preserve submitted values, and hide notifications', { tag: '@once' }, async ({ page }) => {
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
