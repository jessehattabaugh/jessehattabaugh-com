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

test('home shows the main navigation, site icon and app links', async ({ page }) => {
	const response = await page.goto(paths.home);
	expect(response?.status()).toBe(200);
	expect(response?.request().redirectedFrom()).toBeNull();
	await expect(page.getByRole('heading', { name: routes.home.heading, level: 1, exact: true })).toBeVisible();
	const nav = page.getByRole('navigation', { name: 'Main', exact: true });
	const siteIcon = nav.locator('a img').first();
	await expect(siteIcon).toBeVisible();
	await expect(siteIcon).toHaveAttribute('src', paths.siteIcon);
	await expectImageLoaded(siteIcon);
	const labels = navigationRoutes.map((route) => { return route.navigation ?? ''; });
	expect(labels).toEqual(['About', 'Apps', 'Components']);
	await expect(nav.getByRole('listitem').getByRole('link')).toHaveText(labels);
	await expect(nav.getByRole('link', { name: 'Contact' })).toHaveCount(0);
	await expect(nav.getByRole('link', { name: 'Games' })).toHaveCount(0);
	await Promise.all(labels.map((name) => {
		return expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
	}));
	const main = page.getByRole('main');
	await expect(main.getByRole('link', { name: 'Apps', exact: true })).toHaveAttribute('href', paths.apps);
	await expect(main.getByRole('link', { name: 'Send me a message', exact: true })).toHaveAttribute('href', paths.messages);
	await expect(main.locator(`a[href="${paths.games}"], a[href="${paths.aetherWing}"], a[href="${paths.gameKit}"]`)).toHaveCount(0);
	const heroViewport = page.viewportSize();
	if (!heroViewport) { throw new Error('Expected viewport size'); }
	const heroGlobe = main.locator('[data-hero-art] img');
	await expectImageLoaded(heroGlobe);
	const heroGlobeBox = await heroGlobe.boundingBox();
	if (!heroGlobeBox) { throw new Error('Expected hero globe bounding box'); }
	expect(heroGlobeBox.x).toBeGreaterThanOrEqual(0);
	expect(heroGlobeBox.x + heroGlobeBox.width).toBeLessThanOrEqual(heroViewport.width + 1);

	const rainbowLink = main.getByRole('link', { name: 'Rainbow Hour', exact: true });
	await expect(rainbowLink).toBeVisible();
	await expect(rainbowLink).toHaveAttribute('href', paths.rainbow);
	const rainbowArt = main.locator('[data-card="wide"] img');
	await rainbowArt.scrollIntoViewIfNeeded();
	await expect(rainbowArt).toBeVisible();
	await expect(rainbowArt).toHaveAttribute('src', `${paths.rainbow}icon.svg`);
	await expectImageLoaded(rainbowArt);
	const rainbowArtBox = await rainbowArt.boundingBox();
	if (!rainbowArtBox) { throw new Error('Expected Rainbow Hour card artwork bounding box'); }
	expect(rainbowArtBox.width).toBeGreaterThan(100);
	expect(rainbowArtBox.height).toBeGreaterThan(100);
	const rainbowArtX = rainbowArtBox.x + rainbowArtBox.width / 2;
	const rainbowArtY = rainbowArtBox.y + rainbowArtBox.height / 2;
	await page.mouse.move(rainbowArtX, rainbowArtY);
	await page.mouse.click(rainbowArtX, rainbowArtY);
	await expect(page.getByRole('heading', { name: 'Rainbow Hour', level: 1, exact: true })).toBeVisible();
	await page.goBack();
	await expect(page.getByRole('heading', { name: routes.home.heading, level: 1, exact: true })).toBeVisible();

	const launcher = page.getByRole('complementary', { name: 'Jessages', exact: true }).getByRole('link', { name: 'Open Jessages', exact: true });
	await expect(launcher).toBeVisible();
	await expect(launcher).toHaveAttribute('href', paths.messages);
	await expectImageLoaded(launcher.locator('img'));
	const viewport = page.viewportSize();
	if (!viewport) { throw new Error('Expected viewport size'); }
	const launcherBox = await launcher.boundingBox();
	if (!launcherBox) { throw new Error('Expected Jessages launcher bounding box'); }
	expect(launcherBox.x + launcherBox.width).toBeGreaterThanOrEqual(viewport.width - 40);
	expect(launcherBox.y + launcherBox.height).toBeGreaterThanOrEqual(viewport.height - 40);
	await launcher.click();
	await expect(page.getByRole('heading', { name: 'Jessages', level: 1, exact: true })).toBeVisible();
	await expect(page.locator('[data-jessages-launcher]')).toHaveCount(0);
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
