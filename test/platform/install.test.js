import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('gallery shows native install controls only when supported and app pages omit install instructions', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.apps);
	const hasNative = await page.evaluate(() => { return 'HTMLInstallElement' in window; });
	// Playwright does not map native <install> elements to buttons.
	const nativeInstall = page.getByLabel('Install Crunch Time', { exact: true });
	await expect(page.getByRole('link', { name: 'Install Crunch Time', exact: true })).toHaveCount(0);
	if (javaScriptEnabled && hasNative) {
		await expect(nativeInstall.filter({ visible: true })).toHaveCount(1);
	} else {
		await expect(nativeInstall).toBeHidden();
	}
	await page.getByRole('link', { name: 'Open Crunch Time', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Crunch Time', exact: true })).toBeVisible();
	await expect(page.locator('#install')).toHaveCount(0);
});

test('app install button stays hidden unless the browser can install it and triggers the prompt on click', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.crunch);
	await expect(page.locator('#install')).toHaveCount(0);
	const installButton = page.getByRole('button', { name: 'Install app', exact: true });
	if (!javaScriptEnabled) {
		await expect(installButton).toBeHidden();
		return;
	}
	const hasNative = await page.evaluate(() => { return 'HTMLInstallElement' in window; });
	const hasWebInstall = await page.evaluate(() => { return typeof /** @type {Navigator & { install?: unknown }} */ (navigator).install === 'function'; });
	if (hasNative || hasWebInstall) { return; }
	await expect(installButton).toBeHidden();
	await page.evaluate(() => {
		const event = new Event('beforeinstallprompt', { cancelable: true });
		Object.assign(event, {
			prompt: () => {
				document.documentElement.dataset.installPrompted = 'true';
				return Promise.resolve();
			},
			userChoice: Promise.resolve({ outcome: 'accepted' }),
		});
		window.dispatchEvent(event);
	});
	await expect(installButton).toBeVisible();
	await installButton.click();
	await expect(page.locator('html')).toHaveAttribute('data-install-prompted', 'true');
	await expect(installButton).toBeHidden();
});
