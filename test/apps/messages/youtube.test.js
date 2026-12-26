import { randomUUID } from 'node:crypto';
import { test, expect, signIn } from '../../shared/auth.js';

test('YouTube video links render an inline click-to-play player in posts and conversations', { tag: '@desktop' }, async ({ page, browser, identities, javaScriptEnabled }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();
	const postMarker = `YouTube post ${randomUUID()}`;
	const postUrl = 'https://youtu.be/jNQXAC9IVRw?t=5';
	const channelUrl = 'https://www.youtube.com/@YouTube';
	const replyMarker = `YouTube short ${randomUUID()}`;
	const shortUrl = 'https://www.youtube.com/shorts/jNQXAC9IVRw';

	await signIn(page, owner);
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const ownerDialog = page.getByRole('dialog', { name: 'New post', exact: true });
	await ownerDialog.getByLabel('What’s happening?', { exact: true }).fill(`${postMarker} ${postUrl} ${channelUrl}`);
	await ownerDialog.getByRole('button', { name: 'Post', exact: true }).click();

	const feedItem = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: postMarker });
	await expect(feedItem).toBeVisible();
	await expect(feedItem.getByRole('link', { name: postUrl, exact: true })).toBeVisible();
	await expect(feedItem.locator('iframe')).toHaveCount(0);
	await expect(feedItem.locator('youtube-embed')).toHaveCount(1);
	await expect(feedItem.getByRole('complementary', { name: 'Link preview', exact: true }).filter({ has: page.locator('a[href*="jNQXAC9IVRw"]') })).toHaveCount(0);

	const poster = feedItem.locator('youtube-embed img');
	if (await poster.count()) {
		await expect(poster).toHaveAttribute('src', /\/apps\/messages\/media\?preview=/);
		await expect.poll(() => {
			return poster.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
		}).toBe(true);
	}

	if (javaScriptEnabled) {
		const playButton = feedItem.getByRole('button', { name: /^Play YouTube video/ });
		await expect(playButton).toBeVisible();
		await playButton.click();
		const iframe = feedItem.locator('youtube-embed iframe');
		await expect(iframe).toBeVisible();
		const src = await iframe.getAttribute('src') ?? '';
		expect(src).toContain('https://www.youtube-nocookie.com/embed/jNQXAC9IVRw?');
		expect(src).toContain('autoplay=1');
		expect(src).toContain('playsinline=1');
		expect(src).toContain('start=5');
		const title = await iframe.getAttribute('title');
		expect(title?.trim().length).toBeGreaterThan(0);
	} else {
		const playLink = feedItem.getByRole('link', { name: /^Play YouTube video/ });
		await expect(playLink).toBeVisible();
		await expect(playLink).toHaveAttribute('href', 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=5s');
	}

	const visitorContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const visitorPage = await visitorContext.newPage();
		await signIn(visitorPage, visitor);
		await visitorPage.getByRole('link', { name: 'New message', exact: true }).click();
		const visitorDialog = visitorPage.getByRole('dialog', { name: 'New message', exact: true });
		await visitorDialog.getByLabel('Send a message to Jesse', { exact: true }).fill(`${replyMarker} ${shortUrl}`);
		await visitorDialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		const threadItem = visitorPage.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: replyMarker });
		await expect(threadItem).toBeVisible();
		await expect(threadItem.getByRole('link', { name: shortUrl, exact: true })).toBeVisible();
		await expect(threadItem.locator('youtube-embed')).toHaveCount(1);
		await expect(threadItem.getByRole('complementary', { name: 'Link preview', exact: true })).toHaveCount(0);
		await expect(threadItem.locator('iframe')).toHaveCount(0);
		if (javaScriptEnabled) {
			await threadItem.getByRole('button', { name: /^Play YouTube video/ }).click();
			await expect(threadItem.locator('youtube-embed iframe')).toHaveAttribute('src', /https:\/\/www\.youtube-nocookie\.com\/embed\/jNQXAC9IVRw\?/);
			await visitorPage.evaluate(() => {
				const store = /** @type {Record<string, unknown>} */ (globalThis);
				store.activeYouTubeFrame = document.querySelector('youtube-embed iframe');
			});

			const ownerReply = `Reply while watching ${randomUUID()}`;
			await page.goto('/apps/messages/?view=inbox');
			await page.getByRole('navigation', { name: 'Conversations' }).getByRole('link', { name: visitor.name, exact: true }).click();
			const ownerThreadItem = page.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: replyMarker });
			await ownerThreadItem.getByRole('button', { name: 'Make public', exact: true }).click();
			await expect(ownerThreadItem.getByText('Public', { exact: true })).toBeVisible();
			await page.getByLabel('Message', { exact: true }).fill(ownerReply);
			await page.getByRole('button', { name: 'Send', exact: true }).click();
			await expect(page.getByRole('list', { name: 'Messages', exact: true }).getByText(ownerReply, { exact: true })).toBeVisible();

			await expect(visitorPage.getByRole('list', { name: 'Messages', exact: true }).getByText(ownerReply, { exact: true })).toBeVisible({ timeout: 25000 });
			await expect(threadItem.getByText('Public', { exact: true })).toBeVisible();
			const framePreserved = await visitorPage.evaluate(() => {
				const store = /** @type {Record<string, unknown>} */ (globalThis);
				return store.activeYouTubeFrame instanceof HTMLIFrameElement
					&& document.querySelector('youtube-embed iframe') === store.activeYouTubeFrame;
			});
			expect(framePreserved).toBe(true);
		} else {
			await expect(threadItem.getByRole('link', { name: /^Play YouTube video/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=jNQXAC9IVRw');
		}
	} finally {
		await visitorContext.close();
	}
});
