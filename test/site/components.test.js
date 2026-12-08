import { test, expect } from '@playwright/test';

test('catalog showcases components, links to documentation, and exposes catalog JSON', async ({ page, request }) => {
	await page.goto('/components/');
	await expect(page.getByRole('region', { name: 'code-block', exact: true })).toBeVisible();
	await expect(page.getByRole('region', { name: 'web-counter', exact: true })).toBeVisible();
	await expect(page.getByRole('region', { name: 'disclosure-panel', exact: true })).toHaveCount(0);
	await page.getByRole('region', { name: 'web-counter', exact: true }).getByRole('link', { name: 'Documentation and examples' }).click();
	await expect(page.getByRole('heading', { name: 'Web Counter', level: 1 })).toBeVisible();
	const catalog = await request.get('/components/catalog.json');
	expect(catalog.ok()).toBe(true);
	const body = await catalog.json();
	expect(body.components.map((/** @type {{ tag: string }} */ entry) => { return entry.tag; })).not.toContain('disclosure-panel');
});

test('catalog exposes the site-wide IDE manifest with resolvable registrations', async ({
	page,
	request,
}) => {
	await page.goto('/components/');
	const manifestLink = page.getByRole('link', { name: 'site-wide Custom Elements Manifest' });
	await expect(manifestLink).toBeVisible();
	const href = await manifestLink.getAttribute('href');
	if (!href) { throw new Error('Manifest link missing href'); }
	const response = await request.get(href);
	expect(response.ok()).toBe(true);
	/** @type {{ modules: Array<{ path: string, declarations?: Array<{ name?: string, tagName?: string }>, exports?: Array<{ kind?: string, name?: string, declaration: { module: string, name: string } }> }> }} */
	const { modules } = await response.json();
	const definitions = modules.flatMap(({ exports = [] }) => {
		return exports.filter(({ kind }) => {
			return kind === 'custom-element-definition';
		});
	});
	expect(
		definitions.map(({ name }) => {
			return name;
		}),
	).toEqual(
		expect.arrayContaining([
			'account-settings',
			'code-block',
			'email-sign-in',
			'game-world',
			'site-account',
			'web-counter',
		]),
	);
	await Promise.all(
		modules.map(async ({ path, exports = [] }) => {
			expect((await request.get(`/${path}`)).ok(), path).toBe(true);
			for (const { name, declaration } of exports.filter(({ kind }) => {
				return kind === 'custom-element-definition';
			})) {
				const source = modules.find((module) => {
					return module.path === declaration.module;
				});
				expect(source?.declarations).toContainEqual(
					expect.objectContaining({ name: declaration.name, tagName: name }),
				);
			}
		}),
	);
});
