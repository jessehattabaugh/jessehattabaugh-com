import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

const SAMPLE_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64',
);

test('Post Composer renders file inputs and enhances local image previews and events', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.postComposer);
	const region = page.getByRole('region', { name: 'Media preview and validation', exact: true });
	const fileInput = region.getByLabel('Photo', { exact: true });
	await expect(fileInput).toBeVisible();
	await expect(region.getByRole('button', { name: 'Post', exact: true })).toBeVisible();

	if (!javaScriptEnabled) { return; }

	await expect(region.locator('post-composer:defined')).toHaveCount(1);
	await expect(region.getByLabel('Alt text', { exact: true })).toBeHidden();
	await page.evaluate(() => {
		/** @type {Array<{ name: string | null, error: string | null }>} */
		const events = [];
		Object.assign(window, { __composerEvents: events });
		document.addEventListener('composer-file-change', (event) => {
			const { detail } = /** @type {CustomEvent<{ file: File | null, error: string | null }>} */ (event);
			events.push({ name: detail.file?.name ?? null, error: detail.error });
		});
	});

	await fileInput.setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: SAMPLE_PNG });
	await expect(region.getByRole('img', { name: 'Selected media preview', exact: true })).toBeVisible();
	await expect(region.getByLabel('Alt text', { exact: true })).toBeVisible();
	await expect.poll(() => {
		return page.evaluate(() => { return /** @type {Window & { __composerEvents?: Array<{ name: string | null, error: string | null }> }} */ (window).__composerEvents; });
	}).toEqual([{ name: 'sample.png', error: null }]);

	await region.getByRole('button', { name: 'Remove attachment', exact: true }).click();
	await expect(region.getByRole('img', { name: 'Selected media preview', exact: true })).toBeHidden();
	await expect(region.getByLabel('Alt text', { exact: true })).toBeHidden();

	await fileInput.setInputFiles({ name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') });
	await expect(region.getByRole('alert')).toContainText('JPEG, PNG, WebP, or GIF photo up to 20 MB');
});
