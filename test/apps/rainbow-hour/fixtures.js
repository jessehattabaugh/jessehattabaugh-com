import { expect } from '@playwright/test';

/** @param {import('@playwright/test').Page} page */
export async function openAdvanced(page) {
	const drawer = page.locator('details[data-advanced-tuning]');
	if (!(await drawer.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; }))) {
		await drawer.locator('summary').click();
	}
}

/** @param {import('@playwright/test').Page} page */
export async function openSkyDetails(page) {
	const details = page.locator('details[data-sky-details]');
	if ((await details.count()) > 0 && !(await details.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; }))) {
		await details.locator('summary').click();
	}
}

/**
 * Scroll a layered diagram into view and verify every `<img>` finishes loading.
 * @param {import('@playwright/test').Locator} container
 * @param {number} expectedCount
 */
export async function expectImagesLoaded(container, expectedCount) {
	await container.scrollIntoViewIfNeeded();
	const images = container.locator('img');
	await expect(images).toHaveCount(expectedCount);
	await expect.poll(() => {
		return images.evaluateAll((elements) => {
			return elements.every((el) => {
				return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0;
			});
		});
	}, { timeout: 15000 }).toBe(true);
}
