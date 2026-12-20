import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

for (const [path, scope] of [
	[paths.home, paths.home],
	[paths.messages, paths.messages],
	[paths.rainbow, paths.rainbow],
	[paths.lightsfinder, paths.lightsfinder],
	[paths.crunch, paths.crunch],
	[paths.messagesDocs, paths.messages],
	[paths.rainbowDocs, paths.rainbow],
	[paths.lightsfinderDocs, paths.lightsfinder],
	[paths.crunchDocs, paths.crunch],
]) {
	const root = path === paths.home ? '/branding' : scope.slice(0, -1);
	test(`${path} serves valid favicon and install manifest icons`, async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== 'Desktop Chrome', 'Favicon and manifest checks do not depend on viewport or JS.');
		await page.goto(path);
		// Head metadata has no semantic/ARIA selector. Read the native link controls
		// and decode their actual images in the deployed browser, without mocks.
		const links = await page.evaluate(() => {
			return Array.from(document.head.getElementsByTagName('link')).map((link) => {
				return { rel: link.rel, href: link.href, path: new URL(link.href).pathname };
			});
		});
		const icons = links.filter((link) => { return link.rel === 'icon' || link.rel === 'apple-touch-icon'; });
		expect(icons.map((link) => { return link.path; })).toEqual([`${root}/icon-32.png`, `${root}/icon.svg`, `${root}/apple-touch-icon.png`]);
		/** @param {string} src */
		const dimensions = (src) => {
			return page.evaluate(async (url) => {
				const image = new Image(); image.src = url; await image.decode();
				return [image.naturalWidth, image.naturalHeight];
			}, src);
		};
		expect(await dimensions(icons[0].href)).toEqual([32, 32]);
		expect((await dimensions(icons[1].href))[0]).toBeGreaterThan(0);
		expect(await dimensions(icons[2].href)).toEqual([180, 180]);
		const manifestLink = links.find((link) => { return link.rel === 'manifest'; });
		if (!manifestLink) { throw new Error('Manifest link missing'); }
		expect(manifestLink.path).toMatch(/\/manifest\.webmanifest$/);
		const response = await page.request.get(manifestLink.href);
		expect(response.ok()).toBe(true);
		const manifest = await response.json();
		expect(new URL(manifest.scope, manifestLink.href).pathname).toBe(scope);
		expect(manifest.id).toBe(scope);
		await Promise.all([192, 512].map(async (size) => {
			const icon = manifest.icons.find((/** @type {{ sizes?: string }} */ item) => { return item.sizes === `${size}x${size}`; });
			expect(icon).toBeTruthy();
			const url = new URL(icon.src, manifestLink.href);
			expect(url.pathname).toBe(`${root}/icon-${size}.png`);
			expect(await dimensions(url.href)).toEqual([size, size]);
		}));
	});
}
