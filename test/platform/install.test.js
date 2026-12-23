import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

for (const name of ['Jessages', 'Rainbow Hour', 'Crunch Time', 'Lightsfinder']) {
	test(`gallery offers installation for ${name}`, async ({ page }) => {
		await page.goto(paths.apps);
		const link = page.getByRole('link', { name: `Install ${name}`, exact: true });
		if (!await link.isVisible()) {
			// Playwright doesn't yet map native <install> elements to buttons.
			await expect(page.getByLabel(`Install ${name}`, { exact: true }).filter({ visible: true })).toHaveCount(1);
			return;
		}
		await link.click();
		await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
		const instructions = page.getByText(/Use the Install app button/);
		await expect(instructions).toBeVisible();
		await page.getByRole('link', { name: 'Continue to app' }).click();
		await expect(instructions).toBeHidden();
	});
}

test('app install button stays hidden unless the browser can install it and triggers the prompt on click', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.crunch);
	const installButton = page.getByRole('button', { name: 'Install app', exact: true });
	await expect(installButton).toBeHidden();
	if (!javaScriptEnabled) { return; }
	const hasNative = await page.evaluate(() => { return 'HTMLInstallElement' in window; });
	if (hasNative) { return; }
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
