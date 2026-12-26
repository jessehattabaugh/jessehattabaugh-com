import { expect } from '@playwright/test';

// Minimal valid 1x1 PNG (67 bytes) for real browser file upload tests.
export const SAMPLE_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64',
);

/** @param {import('@playwright/test').Page} page @param {string} marker */
export async function publishPublicPost(page, marker) {
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
	await dialog.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await dialog.getByRole('button', { name: 'Post', exact: true }).click();
	const article = page.getByRole('list', { name: 'All messages', exact: true }).locator('article[data-post]').filter({ hasText: marker });
	await expect(article).toBeVisible();
	const postId = await article.getAttribute('data-post');
	if (!postId) { throw new Error('Expected published post ID'); }
	return postId;
}
