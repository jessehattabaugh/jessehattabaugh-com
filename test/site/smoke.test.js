import { test, expect } from '@playwright/test';
import { closeLighthouseBrowser, expectLighthouseScores } from '../shared/lighthouse.js';
import { expectImageLoaded } from '../shared/fixtures.js';
import { navigationRoutes, routeCatalog, routes, paths } from '../../shared/routes.js';

const pages = routeCatalog.filter((route) => { return route.heading; });
const navigationLabels = navigationRoutes.map((route) => { return route.navigation ?? ''; });

test.afterAll(closeLighthouseBrowser);

for (const { path, heading, handler } of pages) {
	test(`${path} renders its heading and navigation`, async ({ page }) => {
		await page.goto(path);
		await expect(page.getByRole('heading', { name: heading, level: 1, exact: true })).toBeVisible();
		const footer = page.getByRole('contentinfo');
		await expect(footer.getByRole('status', { name: 'Page views' })).toBeVisible();
		if (path === paths.messages) {
			const account = page.getByRole('navigation', { name: 'Site account' });
			await account.getByRole('button', { name: /Account menu/ }).click();
			await expect(account.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
			await expect(account.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
			await account.getByRole('link', { name: 'Back to jessehattabaugh.com' }).click();
			await expect(page.getByRole('heading', { level: 1, name: routes.home.heading, exact: true })).toBeVisible();
			return;
		}
		const portrait = page.getByRole('navigation', { name: /Main|Site account/ }).locator('a img').first();
		await expect(portrait).toBeVisible();
		await expectImageLoaded(portrait);
		if (path.startsWith(paths.apps) && (handler || path.endsWith('/about/'))) {
			const account = page.getByRole('navigation', { name: 'Site account', exact: true });
			await expect(account.getByRole('link', { name: 'Jesse Hattabaugh home', exact: true })).toBeVisible();
			await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toHaveCount(0);
			if (!handler) {
				const root = new URL('../', page.url());
				await expect(page.getByRole('link', { name: /^Open / })).toHaveAttribute('href', root.pathname);
				await account.getByRole('link', { name: 'Your account' }).click();
				await expect(page).toHaveURL(new URL(`${paths.login}?returnTo=${encodeURIComponent(root.pathname)}`, root).href);
				return;
			}
			await expect(account.getByText('Signed out', { exact: true })).toBeVisible();
			await expect(account.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
			await account.getByRole('link', { name: 'Jesse Hattabaugh home', exact: true }).click();
			await expect(page.getByRole('heading', { level: 1, name: routes.home.heading, exact: true })).toBeVisible();
			return;
		}
		const nav = page.getByRole('navigation', { name: 'Main', exact: true });
		await Promise.all(navigationLabels.map((name) => {
			return expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
		}));
		await expect(nav.getByRole('listitem').getByRole('link')).toHaveText(navigationLabels);
		if (path === paths.home) {
			const main = page.getByRole('main');
			await expect(main.getByRole('link', { name: 'Explore the apps', exact: true })).toBeVisible();
			await expect(main.getByRole('link', { name: 'Send me a message', exact: true })).toHaveAttribute('href', paths.messages);
		}
	});
	test(`${path} scores at least 90 in every Lighthouse category`, { tag: '@lighthouse' }, async ({ baseURL }) => {
		test.setTimeout(90000);
		await expectLighthouseScores(new URL(path, baseURL).href);
	});
}

test('unknown URLs show the site’s 404 page and link back home', async ({ page }) => {
	const response = await page.goto(`/missing-${crypto.randomUUID()}/nested/page`);
	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Page not found');
	await expectImageLoaded(page.getByRole('navigation', { name: 'Main', exact: true }).locator('a img').first());
	await page.getByRole('link', { name: 'Back to home', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: routes.home.heading, exact: true })).toBeVisible();
});

test('contact redirects permanently to Jessages', async ({ page, request }) => {
	const redirect = await request.get(paths.contact, { maxRedirects: 0 });
	expect(redirect.status()).toBe(301);
	expect(redirect.headers().location).toBe(paths.messages);
	await page.goto(paths.contact);
	await expect(page).toHaveURL(new URL(paths.messages, page.url()).href);
	await expect(page.getByRole('heading', { name: 'Jessages', level: 1, exact: true })).toBeVisible();
});

test('apps gallery highlights web features and opens each app directly', async ({ page }) => {
	await page.goto(paths.apps);
	const main = page.getByRole('main');
	const names = ['Jessages', 'Rainbow Hour', 'Crunch Time', 'Lightsfinder'];
	await expect(main.getByRole('heading', { level: 2 })).toHaveText(names);
	const features = ['Passkeys (WebAuthn)', 'Web Storage', 'DeviceMotion', 'Web Share'];
	await Promise.all(names.map(async (name, index) => {
		const link = main.getByRole('link', { name: `Open ${name}`, exact: true });
		await expect(link).toBeVisible();
		const row = main.getByRole('listitem').filter({ has: page.getByRole('link', { name: `Open ${name}`, exact: true }) });
		await expect(row.getByText(features[index], { exact: true })).toBeVisible();
	}));
	await main.getByRole('link', { name: 'Open Jessages', exact: true }).click({ position: { x: 24, y: 48 } });
	await expect(page.getByRole('heading', { name: 'Jessages', level: 1, exact: true })).toBeVisible();
	await page.goBack();
	await main.getByRole('link', { name: 'Open Rainbow Hour', exact: true }).click();
	await page.getByRole('link', { name: 'About Rainbow Hour', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'About Rainbow Hour', level: 1, exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Open Rainbow Hour', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
});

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
