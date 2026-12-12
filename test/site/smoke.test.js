import { test, expect } from '@playwright/test';
import { closeLighthouseBrowser, expectLighthouseScores } from '../shared/lighthouse.js';
import { navigationRoutes, routeCatalog, paths } from '../../shared/routes.js';

const pages = routeCatalog.filter((route) => { return route.heading; });
const navigationLabels = navigationRoutes.map((route) => { return route.navigation ?? ''; });

test.afterAll(closeLighthouseBrowser);

for (const { path, heading, handler } of pages) {
	test(`${path} renders its heading and navigation`, async ({ page }) => {
		await page.goto(path);
		await expect(page.getByRole('heading', { name: heading, level: 1, exact: true })).toBeVisible();
		const footer = page.getByRole('contentinfo');
		await expect(footer.getByRole('status', { name: 'Page views' })).toBeVisible();
		const portrait = page.getByRole('img', { name: 'Jesse Hattabaugh portrait', exact: true });
		await expect(portrait).toBeVisible();
		await expect.poll(() => { return portrait.evaluate((img) => { return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0; }); }).toBe(true);
		if (handler && path.startsWith('/apps/')) {
			const account = page.getByRole('navigation', { name: 'Site account', exact: true });
			await expect(account.getByRole('link', { name: 'Jesse Hattabaugh home', exact: true })).toBeVisible();
			await expect(account.getByText('Signed out', { exact: true })).toBeVisible();
			await expect(account.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
			await expect(page.getByRole('navigation', { name: 'Main navigation', exact: true })).toHaveCount(0);
			await account.getByRole('link', { name: 'Jesse Hattabaugh home', exact: true }).click();
			await expect(page.getByRole('heading', { level: 1, name: 'Useful tools and web experiments', exact: true })).toBeVisible();
			return;
		}
		const nav = page.getByRole('navigation', { name: 'Main navigation' });
		await Promise.all(navigationLabels.map((name) => {
			return expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
		}));
		await expect(nav.getByRole('listitem').getByRole('link')).toHaveText(navigationLabels);
		if (path === paths.home) {
			const main = page.getByRole('main');
			await expect(main.getByRole('link', { name: 'Explore the apps', exact: true })).toBeVisible();
			await expect(main.getByRole('link', { name: 'Contact', exact: true })).toHaveAttribute('href', paths.messages);
		}
	});
	test(`${path} scores at least 90 in every Lighthouse category`, async ({ baseURL }, testInfo) => {
		test.skip(testInfo.project.name !== 'Lighthouse', 'Lighthouse runs in the dedicated Lighthouse project.');
		test.setTimeout(90000);
		await expectLighthouseScores(new URL(path, baseURL).href);
	});
}

test('unknown URLs show the site’s 404 page and link back home', async ({ page }) => {
	const response = await page.goto(`/missing-${crypto.randomUUID()}/nested/page`);
	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Page not found');
	await expect.poll(() => { return page.getByRole('img', { name: 'Jesse Hattabaugh portrait', exact: true }).evaluate((image) => { return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0; }); }).toBe(true);
	await page.getByRole('link', { name: 'Back to home', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Useful tools and web experiments', exact: true })).toBeVisible();
});

test('contact redirects permanently to Jessages', async ({ page, request }) => {
	const redirect = await request.get(paths.contact, { maxRedirects: 0 });
	expect(redirect.status()).toBe(301);
	expect(redirect.headers().location).toBe(paths.messages);
	await page.goto(paths.contact);
	await expect(page).toHaveURL(new URL(paths.messages, page.url()).href);
	await expect(page.getByRole('heading', { name: 'Jessages', level: 1, exact: true })).toBeVisible();
});

test('apps gallery links open the apps and their documentation pages', async ({ page }) => {
	await page.goto(paths.apps);
	await Promise.all(['About Crunch Time', 'About Lightsfinder', 'About Jessages', 'About Rainbow Hour'].map((label) => {
		return expect(page.getByRole('link', { name: label, exact: true })).toBeVisible();
	}));
	await page.getByRole('link', { name: 'About Rainbow Hour', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'About Rainbow Hour', level: 1, exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Open Rainbow Hour', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
});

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
