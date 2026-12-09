import { test, expect } from '@playwright/test';
import { closeLighthouseBrowser, expectLighthouseScores } from '../shared/lighthouse.js';
import { navigationRoutes, routeCatalog, paths } from '../../shared/routes.js';

const pages = routeCatalog.filter((route) => { return route.heading; });
const navigationLabels = navigationRoutes.map((route) => { return route.navigation ?? ''; });
const privateSourcePaths = [
	'/server/index.js', '/shared/data/atproto.js', '/build/assets.js',
	'/tsconfig.json', '/tsconfig.service-workers.json', '/components/AGENTS.md',
	'/branding/avatar.png', '/client/tsconfig.service-workers.json', '/client/package.json',
	'/apps/package.json', '/build/site.json', '/build/artwork/portrait.svg',
	'/dist/inputs/site.json', '/client/styles/main.css', '/client/enhance/index.js',
	'/client/components/disclosure-panel/index.js',
];
const retiredPaths = [
	'/giving', '/giving/', '/apps/messages/verify', '/apps/messages/logout',
	'/apps/messages/profile', '/components/page-counter/', '/components/retro-game/',
	'/components/rpg-actor/', '/components/disclosure-panel/', '/bluesky', '/atproto/snapshot.json',
	'/components/demo.js', '/components/rpg-actor-demo.js', '/components/site-auth.js',
	'/components/webauthn.js', '/shared/rainbow-hour/storage.js', '/icon.svg',
	'/client/shared/styles/main.css', '/client/shared/enhance/index.js',
	'/client/shared/components/disclosure-panel/index.js', '/client/icon.svg',
];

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

test('unknown URLs show the site’s 404 page', async ({ page }) => {
	const response = await page.goto(`/missing-${crypto.randomUUID()}/nested/page`);
	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Page not found');
	await expect.poll(() => { return page.getByRole('img', { name: 'Jesse Hattabaugh portrait', exact: true }).evaluate((image) => { return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0; }); }).toBe(true);
});

test('private source URLs return the standard 404 page', async ({ request }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP 404 checks do not depend on browser viewport or JS.');
	await Promise.all(privateSourcePaths.map(async (path) => {
		const response = await request.get(path, { maxRedirects: 0 });
		expect(response.status(), path).toBe(404);
		expect(await response.text(), path).toContain('Page not found');
	}));
});

test('retired URLs return 404', async ({ request }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP 404 checks do not depend on browser viewport or JS.');
	await Promise.all(retiredPaths.map(async (path) => {
		const response = await request.get(path, { maxRedirects: 0 });
		expect(response.status(), path).toBe(404);
		expect(await response.text(), path).toContain('Page not found');
	}));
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

test('Jessages explains email verification and offers sign-in beneath the form', async ({ page }) => {
	await page.goto(paths.messages);
	await expect(page.getByText('Messages to Jesse', { exact: true })).toBeVisible();
	const form = page.getByRole('form', { name: 'Send message', exact: true });
	const link = page.getByRole('link', { name: 'Sign in to your conversation', exact: true });
	const [linkBox, formBox] = await Promise.all([link.boundingBox(), form.boundingBox()]);
	if (!linkBox || !formBox) { throw new Error('Expected link and form bounding boxes'); }
	expect(linkBox.y).toBeGreaterThan(formBox.y);
	await link.click();
	await expect(page.getByRole('navigation', { name: 'Main navigation', exact: true })).toBeVisible();
	await expect(page.getByRole('contentinfo')).toBeVisible();
});

for (const appPath of [paths.crunch, paths.lightsfinder, paths.messages, paths.rainbow]) {
	test(`${appPath} hides its install button unless the browser can install it`, async ({ page, javaScriptEnabled }) => {
		await page.goto(appPath);
		const installButton = page.getByRole('button', { name: 'Install app', exact: true });
		await expect(installButton).toBeHidden();
		if (!javaScriptEnabled) { return; }
		const hasNative = await page.evaluate(() => { return 'HTMLInstallElement' in window; });
		if (hasNative) { return; }
		await page.evaluate(() => {
			const event = new Event('beforeinstallprompt', { cancelable: true });
			Object.assign(event, { prompt: () => { return Promise.resolve(); }, userChoice: Promise.resolve({ outcome: 'accepted' }) });
			window.dispatchEvent(event);
		});
		await expect(installButton).toBeVisible();
		await page.evaluate(() => { window.dispatchEvent(new Event('appinstalled')); });
		await expect(installButton).toBeHidden();
	});
}
