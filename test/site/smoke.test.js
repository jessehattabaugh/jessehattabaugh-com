import { test, expect } from '@playwright/test';
import { expectImageLoaded } from '../shared/fixtures.js';
import { navigationRoutes, routeCatalog, routes, paths } from '../../shared/routes.js';

const pages = routeCatalog.filter((route) => { return route.heading; });
const navigationLabels = navigationRoutes.map((route) => { return route.navigation ?? ''; });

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
