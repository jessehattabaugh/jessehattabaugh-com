import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

for (const path of [paths.home, paths.messages, paths.rainbow, paths.lightsfinder, paths.crunch]) {
	const root = path === paths.home ? '/branding' : path.slice(0, -1);
	test(`${path} serves valid favicon and install manifest icons`, { tag: '@once' }, async ({ page }) => {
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
		if (path === paths.home) {
			const svgResponse = await page.request.get(icons[1].href);
			expect(svgResponse.ok()).toBe(true);
			const svgText = await svgResponse.text();
			expect(svgText).toContain('id="globe"');
			expect(svgText).not.toContain('<clipPath');
			const headerIcon = page.getByRole('navigation', { name: 'Main', exact: true }).locator('a img').first();
			await expect(headerIcon).toHaveAttribute('src', paths.siteIcon);
			await expect(headerIcon).toHaveCSS('border-radius', '0px');
		}
		if (path === paths.crunch) {
			const footerIcon = page.getByRole('link', { name: 'Jesse Hattabaugh home', exact: true }).locator('img');
			await expect(footerIcon).toHaveAttribute('src', paths.siteIcon);
			await expect(footerIcon).toHaveCSS('border-radius', '0px');
		}
		const manifestLink = links.find((link) => { return link.rel === 'manifest'; });
		if (!manifestLink) { throw new Error('Manifest link missing'); }
		expect(manifestLink.path).toBe(`${path}manifest.webmanifest`);
		const response = await page.request.get(manifestLink.href);
		expect(response.ok()).toBe(true);
		const manifest = await response.json();
		expect(new URL(manifest.scope, manifestLink.href).pathname).toBe(path);
		expect(manifest.id).toBe(path);
		await Promise.all([192, 512].map(async (size) => {
			const icon = manifest.icons.find((/** @type {{ sizes?: string }} */ item) => { return item.sizes === `${size}x${size}`; });
			expect(icon).toBeTruthy();
			const url = new URL(icon.src, manifestLink.href);
			expect(url.pathname).toBe(`${root}/icon-${size}.png`);
			expect(await dimensions(url.href)).toEqual([size, size]);
		}));
	});
}
