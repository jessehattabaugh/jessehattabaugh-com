import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('App Install keeps a fallback link without JavaScript and upgrades to the install prompt when enhanced', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.appInstall);
	const buttonRegion = page.getByRole('region', { name: 'Prompt button with instructions fallback', exact: true });
	const nativeRegion = page.getByRole('region', { name: 'Native install element with fallback', exact: true });
	const button = buttonRegion.getByRole('button', { name: 'Install app', exact: true });
	const fallbackLink = buttonRegion.getByRole('link', { name: 'Install app', exact: true });

	if (!javaScriptEnabled) {
		await expect(button).toBeHidden();
		await expect(fallbackLink).toBeVisible();
		await expect(fallbackLink.locator('svg')).toBeVisible();
		await expect(fallbackLink.locator('svg use')).toHaveAttribute('href', `${paths.appInstall}icons.svg#install`);
		await expect(fallbackLink).toHaveAttribute('href', paths.install);
		await expect(fallbackLink).toHaveCSS('min-height', '44px');
		await expect(nativeRegion.locator('install')).toBeVisible();
		const nativeFallback = nativeRegion.locator('install > a[data-install-instructions]');
		await expect(nativeFallback).toHaveAttribute('href', paths.install);
		await expect(nativeFallback).toHaveText('Install app');
		// Native <install> hides its light-DOM fallback in supporting browsers, so verify the icon contract directly.
		await expect(nativeFallback.locator('svg use')).toHaveAttribute('href', `${paths.appInstall}icons.svg#install`);
		return;
	}

	await expect(buttonRegion.locator('app-install:defined')).toHaveCount(1);
	const hasWebInstall = await page.evaluate(() => { return typeof /** @type {Navigator & { install?: unknown }} */ (navigator).install === 'function'; });
	if (hasWebInstall) {
		await expect(button).toBeVisible();
		await expect(button.locator('svg')).toBeVisible();
		await expect(button.locator('svg use')).toHaveAttribute('href', `${paths.appInstall}icons.svg#install`);
		return;
	}
	await expect(button).toBeHidden();
	await expect(fallbackLink).toBeVisible();
	await expect(fallbackLink.locator('svg')).toBeVisible();
	await expect(fallbackLink.locator('svg use')).toHaveAttribute('href', `${paths.appInstall}icons.svg#install`);
	await expect(fallbackLink).toHaveAttribute('href', `${paths.install}#chrome`);
	await expect(fallbackLink).toHaveCSS('min-height', '44px');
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
	await expect(fallbackLink).toBeHidden();
	await expect(button).toBeVisible();
	await expect(button.locator('svg')).toBeVisible();
	await expect(button.locator('svg use')).toHaveAttribute('href', `${paths.appInstall}icons.svg#install`);
	await button.click();
	await expect(page.locator('html')).toHaveAttribute('data-install-prompted', 'true');
	await expect(button).toBeHidden();
	await expect(fallbackLink).toBeHidden();
});
