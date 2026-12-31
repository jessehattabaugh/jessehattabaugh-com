import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Post Card renders custom badge and photo details inline when wide, collapses them when narrow, and enlarges photos via image-thumbnail', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.postCard);

	const wideRegion = page.getByRole('region', { name: 'Wide photo post card', exact: true });
	const narrowRegion = page.getByRole('region', { name: 'Narrow masonry photo post card', exact: true });
	const textRegion = page.getByRole('region', { name: 'Standard text post card', exact: true });

	// Wide photo card displays inline badge, rounded corners, right padding matching text, and metadata without toggles.
	await page.setViewportSize({ width: 1024, height: 800 });
	const wideCard = wideRegion.locator('post-card');
	const wideTrigger = wideCard.locator('[data-badge-trigger]');
	const wideBadgeContent = wideCard.locator('[data-badge-content]');
	const wideSummary = wideCard.locator('details[data-photo-meta-details] > summary');
	const wideDetails = wideCard.locator('details[data-photo-meta-details]');
	const wideMeta = wideCard.locator('[data-photo-meta]');
	const widePhotoImg = wideCard.locator('[data-photo-stage] figure[data-media="image"] img');
	const wideBody = wideCard.locator('[data-post-body]');

	await expect(widePhotoImg).toHaveCSS('border-top-left-radius', '16px');
	const wideCardBox = await wideCard.boundingBox();
	const widePhotoBox = await widePhotoImg.boundingBox();
	const wideBodyBox = await wideBody.boundingBox();
	if (!wideCardBox || !widePhotoBox || !wideBodyBox) { throw new Error('Expected wide card, photo, and body bounding boxes'); }
	const photoRight = widePhotoBox.x + widePhotoBox.width;
	const bodyRight = wideBodyBox.x + wideBodyBox.width;
	const cardRight = wideCardBox.x + wideCardBox.width;
	expect(Math.abs(photoRight - bodyRight)).toBeLessThanOrEqual(2);
	expect(cardRight - photoRight).toBeGreaterThanOrEqual(10);

	await expect(wideTrigger).toBeHidden();
	await expect(wideBadgeContent).toBeVisible();
	await expect(wideBadgeContent).toContainText('📷');
	await expect(wideBadgeContent).toContainText('Shot on 35mm');
	await expect(wideBadgeContent).toContainText('Fujifilm X-T5 · f/2 · ISO 400');
	await expect(wideSummary).toBeHidden();
	await expect(wideMeta).toBeVisible();
	await expect(wideMeta).toContainText('45.5152°, -122.6784°');
	const wideHeader = wideCard.locator('article[data-post] [data-post-content] > header');
	await expect(wideHeader).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await expect(wideHeader).toHaveCSS('position', 'static');
	const wideByline = wideHeader.locator('[data-post-byline]');
	await expect(wideByline).toHaveCSS('display', 'flex');
	await expect(wideByline).toHaveCSS('flex-wrap', 'wrap');
	const authorBox = await wideByline.locator('strong').boundingBox();
	const timeBox = await wideByline.locator('relative-time').boundingBox();
	if (!authorBox || !timeBox) { throw new Error('Expected author and timestamp bounding boxes'); }
	expect(Math.abs((authorBox.y + authorBox.height / 2) - (timeBox.y + timeBox.height / 2))).toBeLessThan(authorBox.height);
	const adminBadge = wideHeader.locator('[data-badge="admin"]');
	await expect(adminBadge).toHaveAttribute('title', 'Admin');
	await expect(adminBadge).toHaveText('Admin');
	await expect(adminBadge.locator('svg')).toBeVisible();
	const adminBox = await adminBadge.boundingBox();
	if (!adminBox) { throw new Error('Expected admin icon badge bounding box'); }
	expect(adminBox.width).toBeLessThanOrEqual(24);
	expect(adminBox.height).toBeLessThanOrEqual(24);
	const wideDetailsBox = await wideDetails.boundingBox();
	if (!wideDetailsBox) { throw new Error('Expected wide photo details bounding box'); }
	expect(wideDetailsBox.height).toBeGreaterThanOrEqual(16);

	// Wide photo enlarges via the integrated <image-thumbnail lightbox> (shared modal with JS, :target fallback without JS).
	const widePhotoTrigger = wideCard.getByRole('link', { name: 'View full image: Wide sample photo', exact: true });
	if (javaScriptEnabled) {
		await expect(wideCard.locator('image-thumbnail[lightbox]:defined')).toHaveCount(1);
		await widePhotoTrigger.click();
		const dialog = page.getByRole('dialog', { name: 'Image viewer', exact: true });
		await expect(dialog).toBeVisible();
		await expect(dialog).toContainText('Fujifilm X-T5');
		await dialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(dialog).toBeHidden();
	} else {
		const wideFigure = wideCard.locator('figure[data-lightbox-item="media-demo-wide"]');
		await widePhotoTrigger.click();
		await expect(page).toHaveURL(/#media-demo-wide$/);
		await expect(wideFigure.locator('[data-lightbox-exif]')).toBeVisible();
		await expect(wideFigure.locator('[data-lightbox-exif]')).toContainText('Fujifilm X-T5');
		await wideFigure.getByRole('link', { name: 'Close image', exact: true }).click();
		await expect(wideFigure.locator('[data-lightbox-exif]')).toBeHidden();
	}

	// Text card renders standard post layout.
	await expect(textRegion.locator('post-card article[data-post="demo-text"]')).toContainText('Shared layout works for text-only posts and replies too.');

	// Narrow photo card collapses the custom badge into an icon popover button and photo metadata into <details>.
	const narrowCard = narrowRegion.locator('post-card');
	const narrowTrigger = narrowCard.getByRole('button', { name: 'Shot on 35mm', exact: true });
	const narrowBadgeContent = narrowCard.locator('[data-badge-content]');
	const narrowDetails = narrowCard.locator('details[data-photo-meta-details]');
	const narrowSummary = narrowDetails.locator('> summary');
	const narrowMeta = narrowCard.locator('[data-photo-meta]');

	await expect(narrowTrigger).toBeVisible();
	await expect(narrowTrigger).toContainText('📷');
	const triggerBox = await narrowTrigger.boundingBox();
	if (!triggerBox) { throw new Error('Expected narrow badge trigger bounding box'); }
	expect(triggerBox.width).toBeGreaterThanOrEqual(44);
	expect(triggerBox.height).toBeGreaterThanOrEqual(44);

	await expect(narrowBadgeContent).toBeHidden();
	await expect(narrowSummary).toBeVisible();
	await expect(narrowSummary).toHaveText('Photo details');
	await expect(narrowMeta).toBeHidden();

	// Photo details disclosure works with and without JS.
	await narrowSummary.click();
	await expect(narrowDetails).toHaveAttribute('open', '');
	await expect(narrowMeta).toBeVisible();
	await expect(narrowMeta).toContainText('45.5152°, -122.6784°');
	await narrowSummary.click();
	await expect(narrowMeta).toBeHidden();

	// Custom badge popover opens on click without opening the lightbox, and closes on Escape.
	await narrowTrigger.click();
	await expect(narrowBadgeContent).toBeVisible();
	await expect(narrowBadgeContent).toContainText('Shot on 35mm');
	await expect(narrowBadgeContent).toContainText('Fujifilm X-T5 · f/2 · ISO 400');
	await expect(page.getByRole('dialog', { name: 'Image viewer', exact: true })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(narrowBadgeContent).toBeHidden();

	// Narrow photo enlarges via the integrated <image-thumbnail lightbox>.
	const narrowPhotoTrigger = narrowCard.getByRole('link', { name: 'View full image: Narrow sample photo', exact: true });
	if (javaScriptEnabled) {
		await expect(narrowCard.locator('image-thumbnail[lightbox]:defined')).toHaveCount(1);
		await narrowPhotoTrigger.click();
		const narrowDialog = page.getByRole('dialog', { name: 'Image viewer', exact: true });
		await expect(narrowDialog).toBeVisible();
		await expect(narrowDialog).toContainText('Fujifilm X-T5');
		await narrowDialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(narrowDialog).toBeHidden();
	} else {
		const narrowFigure = narrowCard.locator('figure[data-lightbox-item="media-demo-narrow"]');
		await narrowPhotoTrigger.click();
		await expect(page).toHaveURL(/#media-demo-narrow$/);
		await expect(narrowFigure.locator('[data-lightbox-exif]')).toBeVisible();
		await narrowFigure.getByRole('link', { name: 'Close image', exact: true }).click();
		await expect(narrowFigure.locator('[data-lightbox-exif]')).toBeHidden();
	}

	if (!javaScriptEnabled) { return; }

	await expect(narrowRegion.locator('post-card:defined')).toHaveCount(1);
	await expect(narrowTrigger).toHaveAttribute('aria-expanded', 'false');

	await page.evaluate(() => {
		const host = document.querySelector('[aria-labelledby="post-card-narrow"] post-card');
		/** @type {boolean[]} */
		const events = [];
		Object.assign(window, { __postBadgeEvents: events });
		host?.addEventListener('post-badge-toggle', (event) => {
			events.push(/** @type {CustomEvent<{ open: boolean }>} */ (event).detail.open);
		});
	});

	await narrowTrigger.click();
	await expect(narrowTrigger).toHaveAttribute('aria-expanded', 'true');
	const openTriggerBox = await narrowTrigger.boundingBox();
	const popoverBox = await narrowBadgeContent.boundingBox();
	if (!openTriggerBox || !popoverBox) { throw new Error('Expected open badge popover bounding boxes'); }
	const gapAbove = openTriggerBox.y - (popoverBox.y + popoverBox.height);
	const gapBelow = popoverBox.y - (openTriggerBox.y + openTriggerBox.height);
	const edgeGap = Math.max(gapAbove, gapBelow);
	expect(edgeGap).toBeGreaterThanOrEqual(0);
	expect(edgeGap).toBeLessThan(48);

	// Widening a narrow card closes any open badge popover cleanly.
	await narrowRegion.locator('[data-post-card-narrow]').evaluate((el) => {
		/** @type {HTMLElement} */ (el).style.maxInlineSize = '30rem';
	});
	await expect(narrowTrigger).toBeHidden();
	await expect(narrowBadgeContent).toBeVisible();
	await expect.poll(() => {
		return page.evaluate(() => {
			return /** @type {Window & { __postBadgeEvents?: boolean[] }} */ (window).__postBadgeEvents;
		});
	}).toEqual([true, false]);
});

test('Post Card renders multiple photos in a 25%-peek carousel opening directly into a navigable lightbox with Back/Forward history', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.postCard);
	const region = page.getByRole('region', { name: 'Multi-photo carousel post card', exact: true });
	const card = region.locator('post-card');
	const carousel = card.locator('image-carousel');
	const track = carousel.locator('[data-carousel-track]');
	const slides = carousel.locator('[data-carousel-slide]');
	await expect(carousel).toHaveCount(1);
	await expect(slides).toHaveCount(3);
	if (javaScriptEnabled) {
		await expect(card.locator('image-carousel:defined')).toHaveCount(1);
	}

	const img1 = slides.nth(0).locator('img');
	const img2 = slides.nth(1).locator('img');
	await expect(img1).toHaveCSS('border-top-left-radius', '16px');
	await expect(img2).toHaveCSS('border-top-left-radius', '16px');

	await track.evaluate((el) => {
		el.scrollIntoView({ block: 'center', behavior: 'instant' });
	});
	const trackBox = await track.boundingBox();
	const slide1Box = await slides.nth(0).boundingBox();
	const slide2Box = await slides.nth(1).boundingBox();
	if (!trackBox || !slide1Box || !slide2Box) { throw new Error('Expected carousel track and slide bounding boxes'); }

	// Slides sit side by side with ~25% of the second image visible on the right.
	expect(slide2Box.x).toBeGreaterThan(slide1Box.x);
	expect(Math.abs(slide2Box.y - slide1Box.y)).toBeLessThan(4);
	const visibleSecondWidth = (trackBox.x + trackBox.width) - slide2Box.x;
	const visibleSecondFraction = visibleSecondWidth / slide2Box.width;
	expect(visibleSecondFraction).toBeGreaterThanOrEqual(0.22);
	expect(visibleSecondFraction).toBeLessThanOrEqual(0.28);

	// Clicking directly on the visible peeking portion of thumbnail 2 opens image 2 in the lightbox.
	if (javaScriptEnabled) {
		await expect(card.locator('image-thumbnail[lightbox]:defined')).toHaveCount(3);
	}
	await page.mouse.click(slide2Box.x + visibleSecondWidth / 2, slide2Box.y + slide2Box.height / 2);

	if (javaScriptEnabled) {
		const dialog = page.getByRole('dialog', { name: 'Image viewer', exact: true });
		const counter = dialog.locator('[data-lightbox-counter]');
		await expect(dialog).toBeVisible();
		await expect(page).toHaveURL(/#media-demo-carousel-2$/);
		await expect(counter).toHaveText('2 / 3');

		const modalBox = await dialog.locator('img[data-lightbox-image]').boundingBox();
		if (!modalBox) { throw new Error('Expected lightbox modal image bounding box'); }
		expect(modalBox.width).toBeGreaterThanOrEqual(slide2Box.width);

		await dialog.getByRole('button', { name: 'Next image', exact: true }).click();
		await expect(page).toHaveURL(/#media-demo-carousel-3$/);
		await expect(counter).toHaveText('3 / 3');

		// Browser Back and Forward navigate between carousel images in the lightbox.
		await page.goBack();
		await expect(page).toHaveURL(/#media-demo-carousel-2$/);
		await expect(counter).toHaveText('2 / 3');
		await page.goForward();
		await expect(page).toHaveURL(/#media-demo-carousel-3$/);
		await expect(counter).toHaveText('3 / 3');

		// Close unwinds history cleanly back to the page without a media hash.
		await dialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.postCard}$`));

		// Clicking thumbnail 1 directly opens image 1.
		await card.getByRole('link', { name: 'View full image: Carousel photo one', exact: true }).click();
		await expect(dialog).toBeVisible();
		await expect(page).toHaveURL(/#media-demo-carousel-1$/);
		await expect(counter).toHaveText('1 / 3');
		await dialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(dialog).toBeHidden();

		// Inline carousel controls advance slides and update active marker state.
		await card.getByRole('button', { name: 'Next photo', exact: true }).click();
		await expect(card.getByRole('button', { name: 'Go to photo 2 of 3', exact: true })).toHaveAttribute('aria-current', 'true');
		await expect.poll(() => {
			return track.evaluate((el) => { return el.scrollLeft; });
		}).toBeGreaterThan(0);
		return;
	}

	// No-JS :target carousel fallback opens image 2 and supports Prev/Next + Back/Forward.
	const figure2 = card.locator('figure[data-lightbox-item="media-demo-carousel-2"]');
	const figure3 = card.locator('figure[data-lightbox-item="media-demo-carousel-3"]');
	await expect(page).toHaveURL(/#media-demo-carousel-2$/);
	await expect(figure2.locator('[data-lightbox-counter]')).toHaveText('2 / 3');
	await figure2.getByRole('link', { name: 'Next image', exact: true }).click();
	await expect(page).toHaveURL(/#media-demo-carousel-3$/);
	await expect(figure3.locator('[data-lightbox-counter]')).toHaveText('3 / 3');
	await page.goBack();
	await expect(page).toHaveURL(/#media-demo-carousel-2$/);
	await expect(figure2.locator('[data-lightbox-counter]')).toBeVisible();
	await figure2.getByRole('link', { name: 'Close image', exact: true }).click();
	await expect(page).toHaveURL(/#post-card-carousel$/);
});
