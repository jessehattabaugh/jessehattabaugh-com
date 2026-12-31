import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Image Thumbnail enlarges image with EXIF caption and dismisses via close, outside click, Escape, and Back', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.imageThumbnail);
	const region = page.getByRole('region', { name: 'Expandable thumbnail with EXIF caption', exact: true });
	const trigger = region.getByRole('link', { name: 'View full image: Portrait of Jesse Hattabaugh', exact: true });
	const inlineImg = trigger.locator('img');
	await expect(inlineImg).toBeVisible();
	await expect.poll(() => {
		return inlineImg.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);
	const inlineBox = await inlineImg.boundingBox();
	if (!inlineBox) { throw new Error('Expected inline image bounding box'); }

	if (javaScriptEnabled) {
		await expect(region.locator('image-thumbnail[lightbox]:defined')).toHaveCount(1);
		await expect(page.locator('dialog[data-lightbox-dialog]')).toBeHidden();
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
		await expect(dialog.locator('[data-lightbox-stage]')).toHaveCSS('touch-action', 'auto');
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
		await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));

		// 2. Dismiss via clicking outside the image (on the backdrop area).
		await trigger.click();
		await expect(dialog).toBeVisible();
		await page.mouse.click(8, 8);
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));

		// 3. Dismiss via Escape key.
		await trigger.click();
		await expect(dialog).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));

		// 4. Dismiss via browser Back button without reloading the document.
		await trigger.click();
		await expect(dialog).toBeVisible();
		await page.goBack();
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));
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
	await expect(page).toHaveURL(/#image-thumbnail-example$/);

	// Re-open and dismiss with browser Back button.
	await trigger.click();
	await expect(exifCaption).toBeVisible();
	await page.goBack();
	await expect(exifCaption).toBeHidden();
});

test('Image Thumbnail without lightbox renders rounded static preview and toggles dynamically', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.imageThumbnail);
	const region = page.getByRole('region', { name: 'Thumbnail without lightbox', exact: true });
	const thumbnail = region.locator('image-thumbnail');
	const img = thumbnail.locator('img');

	await expect(thumbnail).not.toHaveAttribute('lightbox', '');
	await expect(thumbnail.locator('[data-lightbox-trigger]')).toHaveCount(0);
	await expect(img).toBeVisible();
	await expect(img).toHaveCSS('border-top-left-radius', '16px');

	await img.click();
	await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));
	await expect(page.locator('dialog[data-lightbox-dialog][open]')).toHaveCount(0);

	if (!javaScriptEnabled) { return; }

	await expect(thumbnail).toHaveJSProperty('lightbox', false);

	// Enable lightbox dynamically -> generates trigger button and opens shared modal.
	await thumbnail.evaluate((el) => { el.setAttribute('lightbox', ''); });
	await expect(thumbnail).toHaveJSProperty('lightbox', true);
	const trigger = thumbnail.getByRole('button', { name: 'View full image: Static thumbnail without lightbox', exact: true });
	await expect(trigger).toBeVisible();
	await trigger.click();
	const dialog = page.getByRole('dialog', { name: 'Image viewer', exact: true });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(dialog).toBeHidden();

	// Disable lightbox dynamically -> removes generated trigger and ignores clicks.
	await thumbnail.evaluate((el) => { el.removeAttribute('lightbox'); });
	await expect(thumbnail).toHaveJSProperty('lightbox', false);
	await expect(thumbnail.locator('[data-lightbox-trigger]')).toHaveCount(0);
	await img.click();
	await expect(dialog).toBeHidden();
});

test('legacy /components/image-lightbox/ redirects permanently to /components/image-thumbnail/', { tag: '@once' }, async ({ request }) => {
	const redirect = await request.get('/components/image-lightbox/', { maxRedirects: 0 });
	expect(redirect.status()).toBe(301);
	expect(redirect.headers().location).toBe(paths.imageThumbnail);
});

test('navigating Back while a Forward lightbox image is loading cancels the pending open', { tag: '@once' }, async ({ page }) => {
	await page.goto(paths.imageThumbnail);
	const region = page.getByRole('region', { name: 'Expandable thumbnail with EXIF caption', exact: true });
	const trigger = region.getByRole('link', { name: 'View full image: Portrait of Jesse Hattabaugh', exact: true });
	const inlineImg = trigger.locator('img');
	const dialog = page.locator('dialog[data-lightbox-dialog]');
	const modalImg = dialog.locator('img[data-lightbox-image]');
	await expect(region.locator('image-thumbnail[lightbox]:defined')).toHaveCount(1);

	// Push and pop one lightbox entry so Forward navigates back to #media-demo-photo.
	await trigger.click();
	await expect(dialog).toBeVisible();
	await page.goBack();
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));

	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

	/** @type {() => void} */
	let markRequested = () => {};
	const imageRequested = new Promise((resolve) => {
		markRequested = () => { resolve(undefined); };
	});
	/** @type {() => void} */
	let release = () => {};
	const releaseImage = new Promise((resolve) => {
		release = () => { resolve(undefined); };
	});

	await page.route('**/branding/portrait.webp*', async (route) => {
		markRequested();
		await releaseImage;
		await route.continue();
	});

	try {
		await page.reload({ waitUntil: 'domcontentloaded' });
		await expect(region.locator('image-thumbnail[lightbox]:defined')).toHaveCount(1);
		await imageRequested;

		await page.evaluate(() => {
			/** @type {string[]} */
			const events = [];
			Object.assign(window, { __cancelEvents: events });
			document.addEventListener('lightbox-open', (event) => {
				events.push(`open:${/** @type {CustomEvent<{ id: string }>} */ (event).detail.id}`);
			});
			document.addEventListener('lightbox-close', (event) => {
				events.push(`close:${/** @type {CustomEvent<{ id: string }>} */ (event).detail.id}`);
			});
		});

		// Go Forward into #media-demo-photo (native decode awaits the real in-flight preview image), then Back before it finishes.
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

		release();
		await expect.poll(() => {
			return inlineImg.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
		}).toBe(true);

		const afterLoad = await page.evaluate(async () => {
			await new Promise((resolve) => {
				requestAnimationFrame(() => { requestAnimationFrame(resolve); });
			});
			const win = /** @type {Window & { __cancelEvents?: string[] }} */ (window);
			const d = document.querySelector('dialog[data-lightbox-dialog]');
			const img = document.querySelector('img[data-lightbox-image]');
			return {
				open: d instanceof HTMLDialogElement ? d.open : null,
				hasSrc: img instanceof HTMLImageElement ? img.hasAttribute('src') : null,
				events: win.__cancelEvents ?? [],
				href: location.href,
			};
		});
		expect(afterLoad.open).toBe(false);
		expect(afterLoad.hasSrc).toBe(false);
		expect(afterLoad.events).toEqual([]);
		expect(afterLoad.href).toMatch(new RegExp(`${paths.imageThumbnail}$`));
	} finally {
		release();
		await page.unroute('**/branding/portrait.webp*');
		await cdp.send('Network.setCacheDisabled', { cacheDisabled: false }).catch(() => {});
		await cdp.detach().catch(() => {});
	}

	await trigger.click();
	await expect(dialog).toBeVisible();
	await expect(modalImg).toHaveAttribute('src', /portrait\.webp/);
	await dialog.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));
});

test('fragment links targeting a container around an image do not open or reopen the lightbox', { tag: '@once' }, async ({ page }) => {
	await page.goto(`${paths.imageThumbnail}#thumbnail-example-scope`);
	const region = page.getByRole('region', { name: 'Expandable thumbnail with EXIF caption', exact: true });
	const trigger = region.getByRole('link', { name: 'View full image: Portrait of Jesse Hattabaugh', exact: true });
	const dialog = page.locator('dialog[data-lightbox-dialog]');
	await expect(region.locator('image-thumbnail[lightbox]:defined')).toHaveCount(1);
	await expect(dialog).toBeHidden();

	await trigger.click();
	await expect(dialog).toBeVisible();
	await expect(page).toHaveURL(/#media-demo-photo$/);

	await page.goBack();
	await expect(page).toHaveURL(/#thumbnail-example-scope$/);
	await expect(dialog).toBeHidden();
});

test('rapid Back and Forward navigation during View Transitions keeps modal and history consistent', { tag: '@once' }, async ({ page }) => {
	await page.goto(paths.imageThumbnail);
	const region = page.getByRole('region', { name: 'Expandable thumbnail with EXIF caption', exact: true });
	const trigger = region.getByRole('link', { name: 'View full image: Portrait of Jesse Hattabaugh', exact: true });
	const inlineImg = trigger.locator('img');
	const dialog = page.locator('dialog[data-lightbox-dialog]');
	const modalImg = dialog.locator('img[data-lightbox-image]');
	await expect(region.locator('image-thumbnail[lightbox]:defined')).toHaveCount(1);
	await expect.poll(() => {
		return inlineImg.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);

	await page.evaluate(() => {
		/** @type {Array<{ type: 'open' | 'close', id: string, open: boolean }>} */
		const events = [];
		Object.assign(window, { __vtEvents: events });
		document.addEventListener('lightbox-open', (event) => {
			const { detail } = /** @type {CustomEvent<{ id: string, dialog: HTMLDialogElement }>} */ (event);
			events.push({ type: 'open', id: detail.id, open: detail.dialog.open });
		});
		document.addEventListener('lightbox-close', (event) => {
			const { detail } = /** @type {CustomEvent<{ id: string, dialog: HTMLDialogElement }>} */ (event);
			events.push({ type: 'close', id: detail.id, open: detail.dialog.open });
		});
	});

	// Click the real trigger and immediately go Back to race the browser's native View Transition.
	const raceResult = await page.evaluate(async () => {
		const link = document.querySelector('#thumbnail-example-scope a[data-lightbox-trigger]');
		if (!(link instanceof HTMLAnchorElement)) { throw new Error('Expected lightbox trigger'); }
		link.click();
		while (location.hash !== '#media-demo-photo') {
			// eslint-disable-next-line no-await-in-loop
			await new Promise((resolve) => { requestAnimationFrame(resolve); });
		}
		const hashAfterClick = location.hash;
		const waited = new Promise((resolve) => {
			window.addEventListener('popstate', () => { resolve(location.hash); }, { once: true });
		});
		history.back();
		const hashAfterBack = await waited;
		await new Promise((resolve) => {
			requestAnimationFrame(() => { requestAnimationFrame(resolve); });
		});
		const vtAnimations = document.getAnimations().filter((animation) => {
			return animation.effect instanceof KeyframeEffect
				&& Boolean(animation.effect.pseudoElement?.startsWith('::view-transition'));
		});
		await Promise.allSettled(vtAnimations.map((animation) => { return animation.finished; }));
		const win = /** @type {Window & { __vtEvents?: Array<{ type: 'open' | 'close', id: string, open: boolean }> }} */ (window);
		const d = document.querySelector('dialog[data-lightbox-dialog]');
		const img = document.querySelector('img[data-lightbox-image]');
		return {
			hashAfterClick,
			hashAfterBack,
			open: d instanceof HTMLDialogElement ? d.open : null,
			hasSrc: img instanceof HTMLImageElement ? img.hasAttribute('src') : null,
			vtCount: document.querySelectorAll('[data-lightbox-vt]').length,
			href: location.href,
			events: win.__vtEvents ?? [],
		};
	});
	expect(raceResult.hashAfterClick).toBe('#media-demo-photo');
	expect(raceResult.hashAfterBack).toBe('');
	expect(raceResult.open).toBe(false);
	expect(raceResult.hasSrc).toBe(false);
	expect(raceResult.vtCount).toBe(0);
	expect(raceResult.href).toMatch(new RegExp(`${paths.imageThumbnail}$`));
	expect(raceResult.events.length % 2).toBe(0);
	for (let i = 0; i < raceResult.events.length; i += 2) {
		expect(raceResult.events[i]).toEqual({ type: 'open', id: 'media-demo-photo', open: true });
		expect(raceResult.events[i + 1]).toEqual({ type: 'close', id: 'media-demo-photo', open: false });
	}

	await trigger.click();
	await expect(dialog).toBeVisible();
	await expect.poll(() => {
		return modalImg.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);
	await page.evaluate(async () => {
		const vtAnimations = document.getAnimations().filter((animation) => {
			return animation.effect instanceof KeyframeEffect
				&& Boolean(animation.effect.pseudoElement?.startsWith('::view-transition'));
		});
		await Promise.allSettled(vtAnimations.map((animation) => { return animation.finished; }));
	});

	// Navigate Back (queues a closing View Transition) and immediately Forward before its callback closes the dialog.
	const backForwardResult = await page.evaluate(async () => {
		const result = await new Promise((resolve) => {
			window.addEventListener('popstate', () => {
				const d = document.querySelector('dialog[data-lightbox-dialog]');
				const openAfterBack = d instanceof HTMLDialogElement ? d.open : false;
				window.addEventListener('popstate', () => {
					resolve({ openAfterBack, hashAfterForward: location.hash });
				}, { once: true });
				history.forward();
			}, { once: true });
			history.back();
		});
		await new Promise((resolve) => {
			requestAnimationFrame(() => { requestAnimationFrame(resolve); });
		});
		const vtAnimations = document.getAnimations().filter((animation) => {
			return animation.effect instanceof KeyframeEffect
				&& Boolean(animation.effect.pseudoElement?.startsWith('::view-transition'));
		});
		await Promise.allSettled(vtAnimations.map((animation) => { return animation.finished; }));
		const win = /** @type {Window & { __vtEvents?: Array<{ type: 'open' | 'close', id: string, open: boolean }> }} */ (window);
		const d = document.querySelector('dialog[data-lightbox-dialog]');
		const img = document.querySelector('img[data-lightbox-image]');
		return {
			...result,
			open: d instanceof HTMLDialogElement ? d.open : null,
			src: img instanceof HTMLImageElement ? img.getAttribute('src') : null,
			vtCount: document.querySelectorAll('[data-lightbox-vt]').length,
			href: location.href,
			events: win.__vtEvents ?? [],
		};
	});
	expect(backForwardResult.openAfterBack).toBe(true);
	expect(backForwardResult.hashAfterForward).toBe('#media-demo-photo');
	expect(backForwardResult.open).toBe(true);
	expect(backForwardResult.src).toMatch(/portrait\.webp/);
	expect(backForwardResult.vtCount).toBe(0);
	expect(backForwardResult.href).toMatch(/#media-demo-photo$/);
	expect(backForwardResult.events.length % 2).toBe(1);
	for (let i = 0; i < backForwardResult.events.length; i += 1) {
		expect(backForwardResult.events[i]).toEqual(
			i % 2 === 0
				? { type: 'open', id: 'media-demo-photo', open: true }
				: { type: 'close', id: 'media-demo-photo', open: false },
		);
	}

	await dialog.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));

	const eventsAfterClose = await page.evaluate(() => {
		return /** @type {Window & { __vtEvents?: Array<{ type: 'open' | 'close', id: string, open: boolean }> }} */ (window).__vtEvents ?? [];
	});
	expect(eventsAfterClose.slice(-2)).toEqual([
		{ type: 'open', id: 'media-demo-photo', open: true },
		{ type: 'close', id: 'media-demo-photo', open: false },
	]);
});

test('closing a direct #media-* lightbox link hides fallback controls and preserves inline image sizing', { tag: '@js' }, async ({ page }) => {
	await page.goto(`${paths.imageThumbnail}#media-demo-photo`);
	const region = page.getByRole('region', { name: 'Expandable thumbnail with EXIF caption', exact: true });
	const figure = region.locator('figure[data-lightbox-item="media-demo-photo"]');
	const inlineImg = figure.locator('a[data-lightbox-trigger] img');
	const dialog = page.getByRole('dialog', { name: 'Image viewer', exact: true });

	await expect(region.locator('image-thumbnail[lightbox]:defined')).toHaveCount(1);
	await expect(dialog).toBeVisible();
	await expect(dialog).toContainText('Fujifilm X-T5');

	await dialog.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));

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

test('multi-image gallery lightbox supports carousel navigation, keyboard, markers, and browser Back/Forward', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.imageThumbnail);
	const region = page.getByRole('region', { name: 'Multi-image gallery carousel', exact: true });
	const trigger2 = region.getByRole('link', { name: 'View full image: Gallery photo two', exact: true });
	const inlineBox2 = await trigger2.locator('img').boundingBox();
	if (!inlineBox2) { throw new Error('Expected gallery thumbnail 2 bounding box'); }

	if (javaScriptEnabled) {
		await expect(region.locator('image-thumbnail[lightbox]:defined')).toHaveCount(3);
		await trigger2.click();
		const dialog = page.getByRole('dialog', { name: 'Image viewer', exact: true });
		const counter = dialog.locator('[data-lightbox-counter]');
		const prevBtn = dialog.getByRole('button', { name: 'Previous image', exact: true });
		const nextBtn = dialog.getByRole('button', { name: 'Next image', exact: true });
		const modalImg = dialog.locator('img[data-lightbox-image]');

		await expect(dialog).toBeVisible();
		await expect(dialog.locator('[data-lightbox-stage]')).toHaveCSS('touch-action', 'pan-y pinch-zoom');
		await expect(page).toHaveURL(/#media-gallery-2$/);
		await expect(counter).toHaveText('2 / 3');
		await expect(prevBtn).toBeEnabled();
		await expect(nextBtn).toBeEnabled();

		// Horizontal touch swipe left navigates to the next image.
		await dialog.locator('[data-lightbox-stage]').evaluate((stage) => {
			stage.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 240, clientY: 200, bubbles: true }));
			stage.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', pointerId: 1, clientX: 140, clientY: 200, bubbles: true }));
		});
		await expect(page).toHaveURL(/#media-gallery-3$/);
		await expect(counter).toHaveText('3 / 3');
		await expect(nextBtn).toBeDisabled();
		await prevBtn.click();
		await expect(page).toHaveURL(/#media-gallery-2$/);
		await expect(counter).toHaveText('2 / 3');

		const modalBox = await modalImg.boundingBox();
		if (!modalBox) { throw new Error('Expected modal image bounding box'); }
		expect(modalBox.width).toBeGreaterThanOrEqual(inlineBox2.width);

		// Next -> image 3, Next disables and redirects focus to Previous.
		await nextBtn.click();
		await expect(page).toHaveURL(/#media-gallery-3$/);
		await expect(counter).toHaveText('3 / 3');
		await expect(nextBtn).toBeDisabled();
		await expect(prevBtn).toBeFocused();

		// Keyboard ArrowLeft -> image 2.
		await page.keyboard.press('ArrowLeft');
		await expect(page).toHaveURL(/#media-gallery-2$/);
		await expect(counter).toHaveText('2 / 3');

		// Marker click -> image 1, Previous disables.
		await dialog.getByRole('button', { name: 'Go to image 1 of 3', exact: true }).click();
		await expect(page).toHaveURL(/#media-gallery-1$/);
		await expect(counter).toHaveText('1 / 3');
		await expect(prevBtn).toBeDisabled();
		await expect(dialog.getByRole('button', { name: 'Go to image 1 of 3', exact: true })).toHaveAttribute('aria-current', 'true');

		// Browser Back and Forward step through lightbox history entries.
		await page.goBack();
		await expect(page).toHaveURL(/#media-gallery-2$/);
		await expect(counter).toHaveText('2 / 3');
		await page.goForward();
		await expect(page).toHaveURL(/#media-gallery-1$/);
		await expect(counter).toHaveText('1 / 3');

		// Close unwinds the entire lightbox session back to the base URL.
		await dialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.imageThumbnail}$`));

		// 2-image gallery transfers keyboard focus cleanly between Previous and Next at both ends.
		const thirdThumb = region.locator('image-thumbnail').nth(2);
		await thirdThumb.evaluate((el) => { el.removeAttribute('lightbox'); });
		await region.getByRole('link', { name: 'View full image: Gallery photo one', exact: true }).click();
		await expect(dialog).toBeVisible();
		await expect(counter).toHaveText('1 / 2');
		await expect(prevBtn).toBeDisabled();
		await nextBtn.focus();
		await page.keyboard.press('Enter');
		await expect(counter).toHaveText('2 / 2');
		await expect(nextBtn).toBeDisabled();
		await expect(prevBtn).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(counter).toHaveText('1 / 2');
		await expect(prevBtn).toBeDisabled();
		await expect(nextBtn).toBeFocused();
		await dialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(dialog).toBeHidden();
		await thirdThumb.evaluate((el) => { el.setAttribute('lightbox', ''); });
		return;
	}

	// No-JS :target gallery navigation with browser Back and Forward.
	const figure2 = region.locator('figure[data-lightbox-item="media-gallery-2"]');
	const figure3 = region.locator('figure[data-lightbox-item="media-gallery-3"]');
	await trigger2.click();
	await expect(page).toHaveURL(/#media-gallery-2$/);
	await expect(figure2.locator('[data-lightbox-counter]')).toHaveText('2 / 3');
	await figure2.getByRole('link', { name: 'Next image', exact: true }).click();
	await expect(page).toHaveURL(/#media-gallery-3$/);
	await expect(figure3.locator('[data-lightbox-counter]')).toHaveText('3 / 3');
	await page.goBack();
	await expect(page).toHaveURL(/#media-gallery-2$/);
	await expect(figure2.locator('[data-lightbox-counter]')).toBeVisible();
	await page.goForward();
	await expect(page).toHaveURL(/#media-gallery-3$/);
	await expect(figure3.locator('[data-lightbox-counter]')).toBeVisible();
	await figure3.getByRole('link', { name: 'Close image', exact: true }).click();
	await expect(page).toHaveURL(/#image-thumbnail-carousel$/);
});
