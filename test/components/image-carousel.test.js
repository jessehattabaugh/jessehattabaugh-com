import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Image Carousel renders 25%-peek rounded slides, supports controls and events, and opens lightbox with Back/Forward history', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.imageCarousel);
	const region = page.getByRole('region', { name: 'Carousel with lightbox thumbnails', exact: true });
	const carousel = region.locator('image-carousel');
	const track = carousel.locator('[data-carousel-track]');
	const slides = carousel.locator('[data-carousel-slide]');
	await expect(slides).toHaveCount(3);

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

	expect(slide2Box.x).toBeGreaterThan(slide1Box.x);
	expect(Math.abs(slide2Box.y - slide1Box.y)).toBeLessThan(4);
	const visibleSecondWidth = (trackBox.x + trackBox.width) - slide2Box.x;
	const visibleSecondFraction = visibleSecondWidth / slide2Box.width;
	expect(visibleSecondFraction).toBeGreaterThanOrEqual(0.22);
	expect(visibleSecondFraction).toBeLessThanOrEqual(0.28);

	if (javaScriptEnabled) {
		await expect(carousel).toHaveCount(1);
		await expect(region.locator('image-carousel:defined')).toHaveCount(1);
		await expect(region.locator('image-thumbnail[lightbox]:defined')).toHaveCount(3);
		await expect(carousel.locator('[data-carousel-controls]')).toBeVisible();
	}

	await page.mouse.click(slide2Box.x + visibleSecondWidth / 2, slide2Box.y + slide2Box.height / 2);

	if (javaScriptEnabled) {
		const dialog = page.getByRole('dialog', { name: 'Image viewer', exact: true });
		const counter = dialog.locator('[data-lightbox-counter]');
		await expect(dialog).toBeVisible();
		await expect(page).toHaveURL(/#media-standalone-carousel-2$/);
		await expect(counter).toHaveText('2 / 3');

		await dialog.getByRole('button', { name: 'Next image', exact: true }).click();
		await expect(page).toHaveURL(/#media-standalone-carousel-3$/);
		await expect(counter).toHaveText('3 / 3');

		await page.goBack();
		await expect(page).toHaveURL(/#media-standalone-carousel-2$/);
		await expect(counter).toHaveText('2 / 3');
		await page.goForward();
		await expect(page).toHaveURL(/#media-standalone-carousel-3$/);
		await expect(counter).toHaveText('3 / 3');

		await dialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL(new RegExp(`${paths.imageCarousel}$`));

		await page.evaluate(() => {
			/** @type {Array<{ index: number, total: number }>} */
			const events = [];
			Object.assign(window, { __carouselEvents: events });
			document.addEventListener('carousel-change', (event) => {
				events.push(/** @type {CustomEvent<{ index: number, total: number }>} */ (event).detail);
			});
		});

		// Closing from slide 3 revealed slide 3 inline, so Previous steps back to slide 2.
		await expect(carousel.getByRole('button', { name: 'Go to photo 3 of 3', exact: true })).toHaveAttribute('aria-current', 'true');
		await expect(carousel.getByRole('button', { name: 'Next photo', exact: true })).toBeDisabled();
		await carousel.getByRole('button', { name: 'Previous photo', exact: true }).click();
		await expect(carousel.getByRole('button', { name: 'Go to photo 2 of 3', exact: true })).toHaveAttribute('aria-current', 'true');
		await expect.poll(() => {
			return page.evaluate(() => {
				return /** @type {Window & { __carouselEvents?: Array<{ index: number, total: number }> }} */ (window).__carouselEvents;
			});
		}).toEqual([{ index: 1, total: 3 }]);
		await expect(carousel.getByRole('button', { name: 'Next photo', exact: true })).toBeEnabled();

		// 2-slide carousel transfers keyboard focus cleanly between Previous and Next at both ends.
		await carousel.evaluate((el) => {
			el.querySelectorAll('[data-carousel-slide]')[2]?.remove();
			el.querySelectorAll('button[data-carousel-marker]')[2]?.remove();
			const trackEl = el.querySelector('[data-carousel-track]');
			if (trackEl instanceof HTMLElement) {
				trackEl.scrollTo({ left: 0, behavior: 'instant' });
			}
			el.parentElement?.append(el);
		});
		const prevPhoto = carousel.getByRole('button', { name: 'Previous photo', exact: true });
		const nextPhoto = carousel.getByRole('button', { name: 'Next photo', exact: true });
		await expect(prevPhoto).toBeDisabled();
		await expect(nextPhoto).toBeEnabled();
		await nextPhoto.focus();
		await page.keyboard.press('Enter');
		await expect(nextPhoto).toBeDisabled();
		await expect(prevPhoto).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(prevPhoto).toBeDisabled();
		await expect(nextPhoto).toBeFocused();
		return;
	}

	// No-JS :target carousel fallback opens slide 2 and supports Next + Back.
	await expect(carousel.locator('[data-carousel-controls]')).toBeHidden();
	const figure2 = carousel.locator('figure[data-lightbox-item="media-standalone-carousel-2"]');
	const figure3 = carousel.locator('figure[data-lightbox-item="media-standalone-carousel-3"]');
	await expect(page).toHaveURL(/#media-standalone-carousel-2$/);
	await expect(figure2.locator('[data-lightbox-counter]')).toHaveText('2 / 3');
	await figure2.getByRole('link', { name: 'Next image', exact: true }).click();
	await expect(page).toHaveURL(/#media-standalone-carousel-3$/);
	await expect(figure3.locator('[data-lightbox-counter]')).toHaveText('3 / 3');
	await page.goBack();
	await expect(page).toHaveURL(/#media-standalone-carousel-2$/);
	await figure2.getByRole('link', { name: 'Close image', exact: true }).click();
	await expect(page).toHaveURL(/#image-carousel-lightbox$/);
});

test('Image Carousel without lightbox displays static rounded slides without opening a modal', async ({ page }) => {
	await page.goto(paths.imageCarousel);
	const region = page.getByRole('region', { name: 'Carousel without lightbox', exact: true });
	const carousel = region.locator('image-carousel');
	await expect(carousel.locator('[data-carousel-slide]')).toHaveCount(3);
	await expect(carousel.locator('image-thumbnail[lightbox]')).toHaveCount(0);
	await expect(carousel.locator('[data-lightbox-trigger]')).toHaveCount(0);

	await carousel.locator('[data-carousel-slide]').first().locator('img').click();
	await expect(page).toHaveURL(new RegExp(`${paths.imageCarousel}$`));
	await expect(page.locator('dialog[data-lightbox-dialog][open]')).toHaveCount(0);
});
