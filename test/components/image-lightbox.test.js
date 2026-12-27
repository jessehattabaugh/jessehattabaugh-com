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

test('navigating Back while a Forward lightbox image is decoding cancels the pending open', { tag: '@once' }, async ({ page }) => {
	await page.goto(paths.imageLightbox);
	const region = page.getByRole('region', { name: 'Expandable image with EXIF caption', exact: true });
	const trigger = region.getByRole('link', { name: 'View full image: Portrait of Jesse Hattabaugh', exact: true });
	const dialog = page.locator('dialog[data-lightbox-dialog]');
	const modalImg = dialog.locator('img[data-lightbox-image]');
	await expect(region.locator('image-lightbox:defined')).toHaveCount(1);

	// Push and pop one lightbox entry so Forward navigates back to #media-demo-photo.
	await trigger.click();
	await expect(dialog).toBeVisible();
	await page.goBack();
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(new RegExp(`${paths.imageLightbox}$`));

	await page.evaluate(() => {
		/** @type {string[]} */
		const events = [];
		const img = document.querySelector('img[data-lightbox-image]');
		if (!(img instanceof HTMLImageElement)) { throw new Error('Expected lightbox image'); }
		/** @type {() => void} */
		let resolveDecode = () => {};
		const deferred = new Promise((resolve) => {
			resolveDecode = () => { resolve(undefined); };
		});
		Object.defineProperty(img, 'complete', { configurable: true, get: () => { return false; } });
		img.decode = () => { return deferred; };
		Object.assign(window, { __cancelEvents: events, __resolveDecode: resolveDecode });
		document.addEventListener('lightbox-open', (event) => {
			events.push(`open:${/** @type {CustomEvent<{ id: string }>} */ (event).detail.id}`);
		});
		document.addEventListener('lightbox-close', (event) => {
			events.push(`close:${/** @type {CustomEvent<{ id: string }>} */ (event).detail.id}`);
		});
	});

	// Go Forward into #media-demo-photo (blocks on decode), then immediately Back before decode settles.
	const forwardState = await page.evaluate(async () => {
		const waited = new Promise((resolve) => {
			window.addEventListener('popstate', () => { resolve(location.hash); }, { once: true });
		});
		history.forward();
		const hash = await waited;
		const d = document.querySelector('dialog[data-lightbox-dialog]');
		return { hash, open: d instanceof HTMLDialogElement ? d.open : null };
	});
	expect(forwardState).toEqual({ hash: '#media-demo-photo', open: false });

	const backHash = await page.evaluate(async () => {
		const waited = new Promise((resolve) => {
			window.addEventListener('popstate', () => { resolve(location.hash); }, { once: true });
		});
		history.back();
		return waited;
	});
	expect(backHash).toBe('');

	// Resolve decode after history has already left the lightbox fragment.
	const afterDecode = await page.evaluate(async () => {
		const win = /** @type {Window & { __resolveDecode?: () => void, __cancelEvents?: string[] }} */ (window);
		win.__resolveDecode?.();
		await new Promise((resolve) => { setTimeout(resolve, 50); });
		const d = document.querySelector('dialog[data-lightbox-dialog]');
		const img = document.querySelector('img[data-lightbox-image]');
		return {
			open: d instanceof HTMLDialogElement ? d.open : null,
			hasSrc: img instanceof HTMLImageElement ? img.hasAttribute('src') : null,
			events: win.__cancelEvents ?? [],
			href: location.href,
		};
	});
	expect(afterDecode.open).toBe(false);
	expect(afterDecode.hasSrc).toBe(false);
	expect(afterDecode.events).toEqual([]);
	expect(afterDecode.href).toMatch(new RegExp(`${paths.imageLightbox}$`));

	// Restore native image behavior and verify opening + closing stays on paths.imageLightbox.
	await page.evaluate(() => {
		const img = document.querySelector('img[data-lightbox-image]');
		if (!(img instanceof HTMLImageElement)) { throw new Error('Expected lightbox image'); }
		Reflect.deleteProperty(img, 'complete');
		Reflect.deleteProperty(img, 'decode');
	});
	await trigger.click();
	await expect(dialog).toBeVisible();
	await expect(modalImg).toHaveAttribute('src', /portrait\.webp/);
	await dialog.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(new RegExp(`${paths.imageLightbox}$`));
});

test('fragment links targeting a container around an image do not open or reopen the lightbox', { tag: '@once' }, async ({ page }) => {
	await page.goto(`${paths.imageLightbox}#lightbox-example-scope`);
	const region = page.getByRole('region', { name: 'Expandable image with EXIF caption', exact: true });
	const trigger = region.getByRole('link', { name: 'View full image: Portrait of Jesse Hattabaugh', exact: true });
	const dialog = page.locator('dialog[data-lightbox-dialog]');
	await expect(region.locator('image-lightbox:defined')).toHaveCount(1);
	await expect(dialog).toBeHidden();

	await trigger.click();
	await expect(dialog).toBeVisible();
	await expect(page).toHaveURL(/#media-demo-photo$/);

	await page.goBack();
	await expect(page).toHaveURL(/#lightbox-example-scope$/);
	await expect(dialog).toBeHidden();
});

test('rapid Back navigation while a View Transition is pending does not open an empty modal', { tag: '@once' }, async ({ page }) => {
	await page.goto(paths.imageLightbox);
	const region = page.getByRole('region', { name: 'Expandable image with EXIF caption', exact: true });
	const trigger = region.getByRole('link', { name: 'View full image: Portrait of Jesse Hattabaugh', exact: true });
	const inlineImg = trigger.locator('img');
	const dialog = page.locator('dialog[data-lightbox-dialog]');
	await expect(region.locator('image-lightbox:defined')).toHaveCount(1);
	await expect.poll(() => {
		return inlineImg.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);

	await page.evaluate(() => {
		/** @type {string[]} */
		const events = [];
		/** @type {Array<{ run: () => void, finish: () => void }>} */
		const pending = [];
		Object.assign(window, { __vtEvents: events, __vtPending: pending });
		document.addEventListener('lightbox-open', (event) => {
			const { detail } = /** @type {CustomEvent<{ id: string, dialog: HTMLDialogElement }>} */ (event);
			events.push(`open:${detail.id}:${detail.dialog.open}`);
		});
		document.addEventListener('lightbox-close', (event) => {
			events.push(`close:${/** @type {CustomEvent<{ id: string }>} */ (event).detail.id}`);
		});
		Object.defineProperty(document, 'startViewTransition', {
			configurable: true,
			value: (/** @type {() => void} */ callback) => {
				/** @type {() => void} */
				let finish = () => {};
				const finished = new Promise((resolve) => {
					finish = () => { resolve(undefined); };
				});
				pending.push({
					run: () => { callback(); },
					finish,
				});
				return {
					finished,
					ready: Promise.resolve(),
					updateCallbackDone: Promise.resolve(),
					skipTransition: () => { finish(); },
				};
			},
		});
	});

	await trigger.click();
	await expect(page).toHaveURL(/#media-demo-photo$/);
	await expect(dialog).toBeHidden();

	const beforeBack = await page.evaluate(() => {
		const win = /** @type {Window & { __vtEvents?: string[], __vtPending?: unknown[] }} */ (window);
		return { events: win.__vtEvents ?? [], pendingCount: win.__vtPending?.length ?? 0 };
	});
	expect(beforeBack).toEqual({ events: [], pendingCount: 1 });

	const backHash = await page.evaluate(async () => {
		const waited = new Promise((resolve) => {
			window.addEventListener('popstate', () => { resolve(location.hash); }, { once: true });
		});
		history.back();
		return waited;
	});
	expect(backHash).toBe('');

	const afterFlush = await page.evaluate(async () => {
		const win = /** @type {Window & { __vtEvents?: string[], __vtPending?: Array<{ run: () => void, finish: () => void }> }} */ (window);
		for (const item of win.__vtPending ?? []) {
			item.run();
			item.finish();
		}
		await new Promise((resolve) => { setTimeout(resolve, 20); });
		const d = document.querySelector('dialog[data-lightbox-dialog]');
		const img = document.querySelector('img[data-lightbox-image]');
		return {
			open: d instanceof HTMLDialogElement ? d.open : null,
			hasSrc: img instanceof HTMLImageElement ? img.hasAttribute('src') : null,
			events: win.__vtEvents ?? [],
			href: location.href,
		};
	});
	expect(afterFlush.open).toBe(false);
	expect(afterFlush.hasSrc).toBe(false);
	expect(afterFlush.events).toEqual([]);
	expect(afterFlush.href).toMatch(new RegExp(`${paths.imageLightbox}$`));

	await page.evaluate(() => {
		Reflect.deleteProperty(document, 'startViewTransition');
	});
	await trigger.click();
	await expect(dialog).toBeVisible();
	await expect.poll(() => {
		return page.evaluate(() => {
			return /** @type {Window & { __vtEvents?: string[] }} */ (window).__vtEvents;
		});
	}).toEqual(['open:media-demo-photo:true']);
});

test('closing a direct #media-* lightbox link hides fallback controls and preserves inline image sizing', { tag: '@js' }, async ({ page }) => {
	await page.goto(`${paths.imageLightbox}#media-demo-photo`);
	const region = page.getByRole('region', { name: 'Expandable image with EXIF caption', exact: true });
	const figure = region.locator('figure[data-lightbox-item="media-demo-photo"]');
	const inlineImg = figure.locator('a[data-lightbox-trigger] img');
	const dialog = page.getByRole('dialog', { name: 'Image viewer', exact: true });

	await expect(region.locator('image-lightbox:defined')).toHaveCount(1);
	await expect(dialog).toBeVisible();
	await expect(dialog).toContainText('Fujifilm X-T5');

	await dialog.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(new RegExp(`${paths.imageLightbox}$`));

	await expect(figure.locator('[data-lightbox-close]')).toBeHidden();
	await expect(figure.locator('[data-lightbox-exif]')).toBeHidden();
	await expect(figure.locator('[data-lightbox-backdrop]')).toBeHidden();

	await expect.poll(() => {
		return inlineImg.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);
	const box = await inlineImg.boundingBox();
	if (!box) { throw new Error('Expected inline image bounding box'); }
	expect(box.width).toBeLessThanOrEqual(260);
	expect(Math.abs(box.width / box.height - 640 / 805)).toBeLessThan(0.05);
});
