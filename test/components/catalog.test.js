import { test, expect } from '@playwright/test';
import { gameKitElements, paths } from '../../shared/routes.js';

/** @param {import('@playwright/test').APIRequestContext} request @param {string[]} files */
async function expectPublished(request, files) {
	for (const file of files) {
		// Avoid concurrent downloads of the entire component library.
		// eslint-disable-next-line no-await-in-loop
		expect((await request.head(file)).ok(), file).toBe(true);
	}
}

test('catalog showcases components and links to documentation', async ({ page }) => {
	await page.goto(paths.components);
	await expect(page.getByRole('heading', { name: 'Elements', exact: true })).toHaveCount(0);
	await expect(page.locator('[data-components] .card')).toHaveCount(0);
	await expect(page.getByRole('separator')).toHaveCount(13);
	await Promise.all([
		['app-install', 'App Install'],
		['code-block', 'Code Block'],
		['compose-dialog', 'Compose Dialog'],
		['geo-location', 'Geo Location'],
		['image-carousel', 'Image Carousel'],
		['image-thumbnail', 'Image Thumbnail'],
		['post-card', 'Post Card'],
		['post-composer', 'Post Composer'],
		['post-like', 'Post Like'],
		['push-subscription', 'Push Subscription'],
		['relative-time', 'Relative Time'],
		['site-account', 'Site Account'],
		['web-counter', 'Web Counter'],
	].map(async ([tag, name]) => {
		const region = page.getByRole('region', { name: tag, exact: true });
		await expect(region).toBeVisible();
		await expect(region.getByRole('heading', { name, level: 2, exact: true })).toBeVisible();
	}));
	await expect(page.getByRole('region', { name: 'Kits' })).toHaveCount(0);
	await expect(page.getByRole('link', { name: /Game Kit/i })).toHaveCount(0);
	await page.getByRole('region', { name: 'web-counter', exact: true }).getByRole('link', { name: 'Documentation and examples for Web Counter' }).click();
	await expect(page.getByRole('heading', { name: 'Web Counter', level: 1 })).toBeVisible();
});

test('catalog image-thumbnail Close link stays on the catalog page without JS', { tag: ['@no-js', '@desktop'] }, async ({ page }) => {
	await page.goto(paths.components);
	const section = page.getByRole('region', { name: 'image-thumbnail', exact: true });
	await section.getByRole('link', { name: 'View full image: Portrait of Jesse Hattabaugh', exact: true }).click();
	await expect(page).toHaveURL(new RegExp(`${paths.components}#media-catalog-demo$`));
	await expect(section.locator('a[data-lightbox-backdrop]')).toHaveAttribute('href', '#catalog-thumbnail-demo');
	const closeLink = section.getByRole('link', { name: 'Close image', exact: true });
	await expect(closeLink).toBeVisible();
	await expect(closeLink).toHaveAttribute('href', '#catalog-thumbnail-demo');
	await closeLink.click();
	await expect(page).toHaveURL(new RegExp(`${paths.components}#catalog-thumbnail-demo$`));
	await expect(page.getByRole('heading', { name: 'Components', level: 1 })).toBeVisible();
	await expect(closeLink).toBeHidden();
});

test('catalog exposes the site-wide IDE manifest with resolvable registrations', { tag: '@once' }, async ({ page, request }) => {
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
			'app-install',
			'code-block',
			'compose-dialog',
			'email-code-input',
			'email-sign-in',
			'game-world',
			'geo-location',
			'image-carousel',
			'image-thumbnail',
			'post-card',
			'post-composer',
			'post-like',
			'push-subscription',
			'relative-time',
			'site-account',
			'web-counter',
		]),
	);
	for (const { name, declaration } of definitions) {
		const source = modules.find((module) => { return module.path === declaration.module; });
		expect(source?.declarations).toContainEqual(
			expect.objectContaining({ name: declaration.name, tagName: name }),
		);
	}
	await expectPublished(request, modules.map(({ path }) => { return `/${path}`; }));
});

test('published components and kits ship their manifests, modules, stylesheets, and metadata', { tag: '@once' }, async ({ request }) => {
	const catalogResponse = await request.get('/components/catalog.json');
	expect(catalogResponse.ok()).toBe(true);
	const catalog = await catalogResponse.json();
	expect(catalog.components.map((/** @type {{ tag: string }} */ entry) => { return entry.tag; })).toEqual([
		'app-install',
		'code-block',
		'compose-dialog',
		'geo-location',
		'image-carousel',
		'image-thumbnail',
		'post-card',
		'post-composer',
		'post-like',
		'push-subscription',
		'relative-time',
		'site-account',
		'web-counter',
	]);

	await Promise.all([
		['app-install', paths.appInstall],
		['code-block', paths.codeBlock],
		['compose-dialog', paths.composeDialog],
		['geo-location', paths.geoLocation],
		['image-carousel', paths.imageCarousel],
		['image-thumbnail', paths.imageThumbnail],
		['post-card', paths.postCard],
		['post-composer', paths.postComposer],
		['post-like', paths.postLike],
		['push-subscription', paths.pushSubscription],
		['relative-time', paths.relativeTime],
		['site-account', paths.siteAccount],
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
		const files = [entry.module, entry.stylesheet, `${basePath}README.md`, `${basePath}LICENSE`];
		if (['app-install', 'compose-dialog', 'geo-location', 'image-carousel', 'image-thumbnail', 'post-composer', 'post-like', 'site-account'].includes(tag)) {
			files.push(`${basePath}icons.svg`);
		}
		await expectPublished(request, files);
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
	await expectPublished(request, ['index.js', 'styles.css', 'README.md', 'LICENSE'].map((file) => { return paths.gameKit + file; }));
});
