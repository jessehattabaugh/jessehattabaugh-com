import { createHash, randomUUID } from 'node:crypto';
import { test, expect, signIn } from '../../shared/auth.js';
import { expectImageLoaded } from '../../shared/fixtures.js';
import { SAMPLE_PNG } from './fixtures.js';

test('a logged-in visitor sees the inline feed composer and can send a message with media', async ({ page, identities, javaScriptEnabled }) => {
	const visitor = identities.create();
	await signIn(page, visitor);

	const inlineComposer = page.locator('[data-feed-composer]');
	const feed = page.getByRole('region', { name: 'Public feed', exact: true });
	await expect(inlineComposer).toBeVisible();
	await expect(inlineComposer.locator('message-composer')).toHaveCount(1);
	await expect(page.locator('#compose-dialog message-composer')).toHaveCount(1);

	const composerBox = await inlineComposer.boundingBox();
	const feedBox = await feed.boundingBox();
	if (!composerBox || !feedBox) {
		throw new Error('Expected composer and feed bounding boxes');
	}
	expect(composerBox.y + composerBox.height).toBeLessThanOrEqual(feedBox.y + 1);
	expect(await page.evaluate(() => { return document.documentElement.scrollWidth <= window.innerWidth; })).toBe(true);

	const hash = createHash('sha256').update(visitor.email.toLowerCase()).digest('hex');
	const avatar = inlineComposer.locator('[data-composer-avatar] img');
	await expect(avatar).toHaveAttribute('src', new RegExp(`^https://www\\.gravatar\\.com/avatar/${hash}\\?`));
	await expectImageLoaded(avatar);

	const mediaTrigger = inlineComposer.locator('[data-media-trigger]');
	await expect(mediaTrigger).toBeVisible();
	const mediaBox = await mediaTrigger.boundingBox();
	if (!mediaBox) { throw new Error('Expected media trigger bounding box'); }
	expect(mediaBox.width).toBeGreaterThanOrEqual(44);
	expect(mediaBox.height).toBeGreaterThanOrEqual(44);

	const submit = inlineComposer.getByRole('button', { name: 'Send to Jesse', exact: true });
	await expect(submit).toBeVisible();
	const submitBox = await submit.boundingBox();
	if (!submitBox) { throw new Error('Expected submit button bounding box'); }
	expect(submitBox.height).toBeGreaterThanOrEqual(44);

	const message = `Feed composer ${randomUUID()}`;
	await inlineComposer.getByLabel('Send a message to Jesse', { exact: true }).fill(message);
	await inlineComposer.getByLabel('Photo or video (optional)', { exact: true }).setInputFiles({
		name: 'inline.png',
		mimeType: 'image/png',
		buffer: SAMPLE_PNG,
	});
	if (javaScriptEnabled) {
		await expect(inlineComposer.getByRole('img', { name: 'Selected media preview', exact: true })).toBeVisible();
	}
	await submit.click();

	const threadItem = page.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: message });
	await expect(threadItem).toBeVisible();
	await expectImageLoaded(threadItem.locator('img'));
});

test('the owner sees the inline post composer, keeps validation inline, and publishes directly', { tag: '@desktop' }, async ({ page, identities }) => {
	const owner = await identities.owner();
	await signIn(page, owner);

	const inlineComposer = page.locator('[data-feed-composer]');
	await expect(inlineComposer).toBeVisible();
	await expect(inlineComposer.locator('message-composer')).toHaveCount(1);
	await expect(page.locator('#compose-dialog message-composer')).toHaveCount(1);

	const avatar = inlineComposer.locator('[data-composer-avatar] img');
	await expect(avatar).toHaveAttribute('src', '/branding/avatar-96.png');
	await expectImageLoaded(avatar);

	await expect(inlineComposer.locator('[data-media-trigger]')).toBeVisible();
	const submit = inlineComposer.getByRole('button', { name: 'Post', exact: true });
	await expect(submit).toBeVisible();

	// Submitting an empty inline post keeps validation inline instead of opening the modal.
	await submit.click();
	await expect(page.getByRole('alert')).toHaveText('Write a post (up to 10,000 characters) or attach a photo or video.');
	await expect(page.getByRole('dialog', { name: 'New post', exact: true })).toBeHidden();

	const marker = `Inline post ${randomUUID()}`;
	await inlineComposer.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await submit.click();
	await expect(page.getByRole('list', { name: 'All messages', exact: true }).getByText(marker, { exact: true })).toBeVisible();
});
