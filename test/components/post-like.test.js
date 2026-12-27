import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Post Like renders heart buttons and enhances optimistic toggling', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.postLike);
	const region = page.getByRole('region', { name: 'Sample like buttons', exact: true });
	const unliked = region.locator('button[data-like-button][aria-pressed="false"]');
	const liked = region.locator('button[data-like-button][aria-pressed="true"]');
	await expect(unliked).toBeVisible();
	await expect(liked).toBeVisible();
	await expect(unliked.locator('[data-like-count]')).toHaveText('3');
	await expect(liked.locator('[data-like-count]')).toHaveText('12');

	const likedFill = await liked.locator('svg').evaluate((el) => { return getComputedStyle(el).fill; });
	const unlikedFill = await unliked.locator('svg').evaluate((el) => { return getComputedStyle(el).fill; });
	expect(likedFill).not.toBe(unlikedFill);

	if (!javaScriptEnabled) { return; }

	await expect(region.locator('post-like:defined')).toHaveCount(2);
	await page.route('**/apps/messages/like', async (route) => {
		await route.fulfill({
			status: 200,
			contentType: 'text/html;charset=utf-8',
			body: '<post-like><form method="post" action="/apps/messages/like" data-like-form data-no-enhance><input type="hidden" name="messageId" value="demo-unliked"><input type="hidden" name="liked" value="0"><button type="submit" data-like-button aria-pressed="true"><span data-like-count>4</span><span data-action-tooltip>Unlike</span></button></form></post-like>',
		});
	});
	await page.evaluate(() => {
		/** @type {Array<{ liked: boolean, count: number }>} */
		const events = [];
		Object.assign(window, { __likeEvents: events });
		document.addEventListener('post-like-change', (event) => {
			events.push(/** @type {CustomEvent<{ liked: boolean, count: number }>} */ (event).detail);
		});
	});

	await unliked.click();
	await expect(region.locator('form:has(input[value="demo-unliked"]) button[data-like-button]')).toHaveAttribute('aria-pressed', 'true');
	await expect(region.locator('form:has(input[value="demo-unliked"]) [data-like-count]')).toHaveText('4');
	await expect.poll(() => {
		return page.evaluate(() => { return /** @type {Window & { __likeEvents?: Array<{ liked: boolean, count: number }> }} */ (window).__likeEvents?.[0]; });
	}).toEqual({ liked: true, count: 4 });
});
