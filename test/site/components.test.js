import { test, expect } from '@playwright/test';
import { gameKitElements, paths } from '../../shared/routes.js';

test('catalog showcases components, links to documentation, and exposes catalog JSON', async ({ page, request }) => {
	await page.goto(paths.components);
	await expect(page.getByRole('region', { name: 'code-block', exact: true })).toBeVisible();
	await expect(page.getByRole('region', { name: 'web-counter', exact: true })).toBeVisible();
	await page.getByRole('region', { name: 'web-counter', exact: true }).getByRole('link', { name: 'Documentation and examples for Web Counter' }).click();
	await expect(page.getByRole('heading', { name: 'Web Counter', level: 1 })).toBeVisible();
	const catalog = await request.get('/components/catalog.json');
	expect(catalog.ok()).toBe(true);
	const body = await catalog.json();
	expect(body.components.map((/** @type {{ tag: string }} */ entry) => { return entry.tag; })).toEqual(['code-block', 'web-counter']);
});

test('catalog exposes the site-wide IDE manifest with resolvable registrations', async ({
	page,
	request,
}, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'Manifest verification does not depend on browser viewport or JS.');
	await page.goto(paths.components);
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

test('published components and kits ship their manifests, modules, stylesheets, and metadata', async ({ request }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'Artifact availability checks do not depend on browser viewport or JS.');
	const catalogResponse = await request.get('/components/catalog.json');
	expect(catalogResponse.ok()).toBe(true);
	const catalog = await catalogResponse.json();

	await Promise.all([
		['code-block', paths.codeBlock],
		['web-counter', paths.webCounter],
	].map(async ([tag, basePath]) => {
		const entry = catalog.components.find((/** @type {{ tag: string }} */ item) => { return item.tag === tag; });
		expect(entry).toMatchObject({
			path: basePath,
			module: `${basePath}index.js`,
			stylesheet: `${basePath}styles.css`,
			manifest: `${basePath}custom-elements.json`,
		});
		const manifest = await request.get(entry.manifest);
		expect(manifest.ok(), entry.manifest).toBe(true);
		expect((await manifest.json()).modules.flatMap((/** @type {{ declarations?: unknown[] }} */ { declarations = [] }) => { return declarations; }))
			.toContainEqual(expect.objectContaining({ tagName: tag }));
		await Promise.all([entry.module, entry.stylesheet, `${basePath}README.md`, `${basePath}LICENSE`].map(async (file) => {
			expect((await request.get(file)).ok(), file).toBe(true);
		}));
	}));

	const kit = catalog.kits.find((/** @type {{ id: string }} */ { id }) => { return id === 'game-kit'; });
	expect(kit).toMatchObject({ name: 'Game Kit', path: paths.gameKit, dependencies: {} });
	const metadata = await (await request.get(kit.package)).json();
	expect(metadata.dependencies).toEqual(kit.dependencies);
	const manifestResponse = await request.get(kit.manifest);
	expect(manifestResponse.ok()).toBe(true);
	/** @type {{ schemaVersion: string, modules: Array<{ declarations?: Array<{ tagName?: string }>, exports: Array<{ kind: string, name: string }> }> }} */
	const manifest = await manifestResponse.json();
	const tags = [...gameKitElements].sort();
	expect(manifest.schemaVersion).toBe('1.0.0');
	expect(
		manifest.modules
			.flatMap((module) => {
				return (module.declarations ?? []).flatMap(({ tagName }) => {
					return tagName ? [tagName] : [];
				});
			})
			.sort(),
	).toEqual(tags);
	expect(manifest.modules.flatMap((module) => {
		return module.exports.filter((entry) => { return entry.kind === 'custom-element-definition'; }).map(({ name }) => { return name; });
	}).sort()).toEqual(tags);
	await Promise.all(['index.js', 'styles.css', 'package.json', 'README.md', 'LICENSE'].map(async (file) => {
		expect((await request.get(paths.gameKit + file)).ok(), file).toBe(true);
	}));
});
