import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Image Lightbox enlarges image with EXIF caption and dismisses via close, outside click, Escape, and Back', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.imageLightbox);
	const region = page.getByRole('region', { name: 'Expandable image with EXIF caption', exact: true });
	const trigger = region.getByRole('link', { name: 'View full image: Portrait of Jesse Hattabaugh', exact: true });
	const inlineImg = trigger.locator('img');
	await expect(inlineImg).toBeVisible();
	await expect.poll(() => {
		return inlineImg.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);
	const inlineBox = await inlineImg.boundingBox();
	if (!inlineBox) { throw new Error('Expected inline image bounding box'); }

	if (javaScriptEnabled) {
		await expect(region.locator('image-lightbox:defined')).toHaveCount(1);
		await expect(region.locator('dialog')).toBeHidden();
		await page.evaluate(() => {
			/** @type {string[]} */
			const events = [];
			Object.assign(window, { __lightboxEvents: events, __noReloadMarker: true });
			document.addEventListener('lightbox-open', (event) => {
				events.push(`open:${/** @type {CustomEvent<{ id: string }>} */ (event).detail.id}`);
			});
			document.addEventListener('lightbox-close', (event) => {
				events.push(`close:${/** @type {CustomEvent<{ id: string }>} */ (event).detail.id}`);
			});
		});

		// 1. Open via click, confirm modal, caption, and close via Close button.
		await trigger.click();
		const dialog = page.getByRole('dialog', { name: 'Image viewer', exact: true });
		await expect(dialog).toBeVisible();
		await expect(page).toHaveURL(/#media-demo-photo$/);
		await expect(dialog).toContainText('Fujifilm X-T5');
		await expect(dialog).toContainText('XF35mmF1.4 R');
		await expect(dialog).toContainText('35mm (53mm eq.)');
		await expect(dialog).toContainText('f/2');
		await expect(dialog).toContainText('1/250s');
		await expect(dialog).toContainText('ISO 400');

		// Clicking directly on the image or caption keeps the lightbox open.
		const modalImg = dialog.locator('img[data-lightbox-image]');
		const modalBox = await modalImg.boundingBox();
		if (!modalBox) { throw new Error('Expected modal image bounding box'); }
		expect(modalBox.width).toBeGreaterThanOrEqual(inlineBox.width);
		await modalImg.click();
		await expect(dialog).toBeVisible();
		await dialog.locator('[data-lightbox-caption]').click();
		await expect(dialog).toBeVisible();

		await dialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.imageLightbox}$`));

		// 2. Dismiss via clicking outside the image (on the backdrop area).
		await trigger.click();
		await expect(dialog).toBeVisible();
		await page.mouse.click(8, 8);
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.imageLightbox}$`));

		// 3. Dismiss via Escape key.
		await trigger.click();
		await expect(dialog).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.imageLightbox}$`));

		// 4. Dismiss via browser Back button without reloading the document.
		await trigger.click();
		await expect(dialog).toBeVisible();
		await page.goBack();
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.imageLightbox}$`));
		const stayedInDocument = await page.evaluate(() => {
			return Boolean(/** @type {Window & { __noReloadMarker?: boolean }} */ (window).__noReloadMarker);
		});
		expect(stayedInDocument).toBe(true);

		await expect.poll(() => {
			return page.evaluate(() => { return /** @type {Window & { __lightboxEvents?: string[] }} */ (window).__lightboxEvents; });
		}).toEqual([
			'open:media-demo-photo',
			'close:media-demo-photo',
			'open:media-demo-photo',
			'close:media-demo-photo',
			'open:media-demo-photo',
			'close:media-demo-photo',
			'open:media-demo-photo',
			'close:media-demo-photo',
		]);
		return;
	}

	// No-JS :target lightbox fallback.
	const figure = region.locator('figure[data-lightbox-item="media-demo-photo"]');
	const exifCaption = figure.locator('[data-lightbox-exif]');
	await expect(exifCaption).toBeHidden();

	await trigger.click();
	await expect(page).toHaveURL(/#media-demo-photo$/);
	await expect(exifCaption).toBeVisible();
	await expect(exifCaption).toContainText('Fujifilm X-T5');
	await expect(exifCaption).toContainText('f/2');
	await expect(exifCaption).toContainText('ISO 400');

	await figure.getByRole('link', { name: 'Close image', exact: true }).click();
	await expect(exifCaption).toBeHidden();
	await expect(page).toHaveURL(/#image-lightbox-example$/);

	// Re-open and dismiss with browser Back button.
	await trigger.click();
	await expect(exifCaption).toBeVisible();
	await page.goBack();
	await expect(exifCaption).toBeHidden();
});
