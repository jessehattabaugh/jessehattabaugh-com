import { test, expect } from '@playwright/test';
import { paths, sitemapPaths as pages } from '../../shared/routes.js';

test('the root sitemap lists every canonical public document and robots advertises it', { tag: '@once' }, async ({ page, request }) => {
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
	expect(pages).not.toContain(paths.games);
	expect(pages).not.toContain(paths.aetherWing);
	expect(pages).not.toContain(paths.gameKit);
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
