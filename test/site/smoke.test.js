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
	await expect(main.getByRole('link', { name: 'Explore the apps', exact: true })).toHaveAttribute('href', paths.apps);
	await expect(main.getByRole('link', { name: 'Send me a message', exact: true })).toHaveAttribute('href', paths.messages);
	await expect(main.locator(`a[href="${paths.games}"], a[href="${paths.aetherWing}"], a[href="${paths.gameKit}"]`)).toHaveCount(0);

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

	const footer = page.getByRole('contentinfo');
	const footerPadding = await footer.evaluate((el) => {
		const { paddingTop, paddingBottom } = getComputedStyle(el);
		return { top: Number.parseFloat(paddingTop), bottom: Number.parseFloat(paddingBottom) };
	});
	expect(footerPadding.top).toBeGreaterThan(0);
	expect(footerPadding.bottom).toBe(footerPadding.top);
	const footerBox = await footer.boundingBox();
	const counterBox = await footer.locator('web-counter').boundingBox();
	if (!footerBox || !counterBox) { throw new Error('Expected footer and web-counter bounding boxes'); }
	expect(Math.abs((counterBox.x + counterBox.width / 2) - (footerBox.x + footerBox.width / 2))).toBeLessThanOrEqual(2);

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

test('about page places webmaster email after intro and trims Elsewhere links', { tag: '@once' }, async ({ page }) => {
	await page.goto(paths.about);
	const main = page.getByRole('main');
	await expect(main.getByRole('link', { name: 'Jesse Hattabaugh', exact: true })).toHaveAttribute('href', 'mailto:webmaster@jessehattabaugh.com');
	const emailLink = main.getByRole('link', { name: 'webmaster@jessehattabaugh.com', exact: true });
	await expect(emailLink).toBeVisible();
	await expect(emailLink).toHaveAttribute('href', 'mailto:webmaster@jessehattabaugh.com');
	await expect(page.locator('a[href*="me@jessehattabaugh.com"]')).toHaveCount(0);
	const emailPlacement = await emailLink.evaluate((link) => {
		const paragraph = link.closest('p');
		const previous = paragraph?.previousElementSibling;
		const next = paragraph?.nextElementSibling;
		return {
			prevTag: previous?.tagName,
			prevPrevTag: previous?.previousElementSibling?.tagName,
			nextTag: next?.tagName,
			nextText: next?.textContent?.trim(),
		};
	});
	expect(emailPlacement).toEqual({
		prevTag: 'P',
		prevPrevTag: 'H1',
		nextTag: 'H2',
		nextText: 'What I do',
	});
	await expect(main.locator('[data-link-list] a')).toHaveText(['GitHub', 'Twitter / X', 'LinkedIn']);
	await expect(main.getByRole('link', { name: 'How I built this site' })).toHaveCount(0);
});
