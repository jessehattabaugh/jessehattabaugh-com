import { test, expect } from '@playwright/test';
import { expectImageLoaded } from '../shared/fixtures.js';
import { navigationRoutes, routeCatalog, routes, paths } from '../../shared/routes.js';

// Check each public destination once. Exercise the shared layout on the home page.
for (const { path, heading, sitemap } of routeCatalog) {
	if ((!heading && !sitemap) || path === paths.home) { continue; }
	test(`${path} loads directly with its heading`, { tag: '@once' }, async ({ page }) => {
		const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
		expect(response?.status()).toBe(200);
		expect(response?.request().redirectedFrom()).toBeNull();
		await expect(page.getByRole('heading', { name: heading, level: 1, exact: true })).toBeVisible();
	});
}

test('home shows the main navigation, portrait and app links', async ({ page }) => {
	const response = await page.goto(paths.home);
	expect(response?.status()).toBe(200);
	expect(response?.request().redirectedFrom()).toBeNull();
	await expect(page.getByRole('heading', { name: routes.home.heading, level: 1, exact: true })).toBeVisible();
	const nav = page.getByRole('navigation', { name: 'Main', exact: true });
	const portrait = nav.locator('a img').first();
	await expect(portrait).toBeVisible();
	await expectImageLoaded(portrait);
	const labels = navigationRoutes.map((route) => { return route.navigation ?? ''; });
	await expect(nav.getByRole('listitem').getByRole('link')).toHaveText(labels);
	await Promise.all(labels.map((name) => {
		return expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
	}));
	const main = page.getByRole('main');
	await expect(main.getByRole('link', { name: 'Explore the apps', exact: true })).toHaveAttribute('href', paths.apps);
	await expect(main.getByRole('link', { name: 'Send me a message', exact: true })).toHaveAttribute('href', paths.messages);
});

test('unknown URLs show the site’s 404 page and link back home', async ({ page }) => {
	const response = await page.goto(`/missing-${crypto.randomUUID()}/nested/page`);
	expect(response?.status()).toBe(404);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Page not found');
	await expectImageLoaded(page.getByRole('navigation', { name: 'Main', exact: true }).locator('a img').first());
	await page.getByRole('link', { name: 'Back to home', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: routes.home.heading, exact: true })).toBeVisible();
});

test('contact redirects permanently to Jessages', { tag: '@once' }, async ({ page, request }) => {
	const redirect = await request.get(paths.contact, { maxRedirects: 0 });
	expect(redirect.status()).toBe(301);
	expect(redirect.headers().location).toBe(paths.messages);
	await page.goto(paths.contact);
	await expect(page).toHaveURL(new URL(paths.messages, page.url()).href);
	await expect(page.getByRole('heading', { name: 'Jessages', level: 1, exact: true })).toBeVisible();
});
