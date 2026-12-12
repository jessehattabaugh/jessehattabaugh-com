import { test, expect } from '@playwright/test';
import { sitemapPaths as pages } from '../../shared/routes.js';

test('the root sitemap lists every canonical public document and robots advertises it', async ({ page, request }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'Sitemap and robots checks do not depend on browser viewport or JS.');
	await page.goto('/');
	const response = await request.get('/sitemap.xml');
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toContain('xml');
	const locations = await page.evaluate((xml) => {
		const document = new DOMParser().parseFromString(xml, 'application/xml');
		if (document.querySelector('parsererror')) { throw new Error('Invalid sitemap XML'); }
		if (document.documentElement.namespaceURI !== 'http://www.sitemaps.org/schemas/sitemap/0.9') { throw new Error('Missing sitemap namespace'); }
		return [...document.getElementsByTagName('loc')].map((element) => { return element.textContent; });
	}, await response.text());
	const urls = locations.map((location) => { return new URL(location); });
	expect(new Set(locations).size).toBe(locations.length);
	expect(urls.map((url) => { return url.pathname; }).sort()).toEqual([...pages].sort());
	for (const url of urls) {
		expect(url.protocol).toBe('https:');
		expect(url.hostname.endsWith('.workers.dev')).toBe(false);
		expect(url.search).toBe('');
		expect(url.hash).toBe('');
	}
	const robots = await request.get('/robots.txt');
	expect(robots.status()).toBe(200);
	expect(await robots.text()).toContain(`Sitemap: ${urls[0].origin}/sitemap.xml`);
});

test('sitemap destinations render directly without redirects', async ({ request }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'Direct HTTP checks do not depend on browser viewport or JS.');
	await Promise.all(pages.map(async (path) => {
		const response = await request.get(path, { maxRedirects: 0 });
		expect(response.status(), path).toBe(200);
		expect(await response.text(), path).toMatch(/<h1[\s>]/i);
	}));
});
