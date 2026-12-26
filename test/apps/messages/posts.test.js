import { randomUUID } from 'node:crypto';
import { test, expect, signIn } from '../../shared/auth.js';
import { SAMPLE_PNG } from './fixtures.js';

test('the owner publishes a post with a photo, OpenGraph link preview, share links, and RSS entry', { tag: '@desktop' }, async ({ page, browser, request, identities, javaScriptEnabled }, testInfo) => {
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Microblog ${randomUUID()}`;
	const postText = `${marker} https://example.com/`;
	const altText = `Alt ${randomUUID()}`;

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
	await dialog.getByLabel('What’s happening?', { exact: true }).fill(postText);
	await dialog.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'photo.png',
		mimeType: 'image/png',
		buffer: SAMPLE_PNG,
	});
	if (javaScriptEnabled) {
		await expect(dialog.getByRole('img', { name: 'Selected media preview', exact: true })).toBeVisible();
	}
	await dialog.getByLabel('Alt text', { exact: true }).fill(altText);
	await dialog.getByRole('button', { name: 'Post', exact: true }).click();

	const feed = page.getByRole('list', { name: 'All messages', exact: true });
	const item = feed.getByRole('listitem').filter({ hasText: marker });
	await expect(item).toBeVisible();
	await expect(item.getByRole('link', { name: 'https://example.com/' })).toBeVisible();
	const img = item.getByRole('img', { name: altText, exact: true });
	await expect(img).toBeVisible();
	await expect(img).toHaveAttribute('width', /^\d+$/);
	await expect(img).toHaveAttribute('height', /^\d+$/);
	await expect.poll(() => {
		return img.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);
	await expect(item.getByRole('complementary', { name: 'Link preview', exact: true })).toContainText('Example Domain');

	// Verify Share links (Bluesky, Twitter / X, Threads, Permalink, Copy link) work and link back.
	const share = item.locator('details[data-share] > summary');
	await expect(share.locator('svg')).toBeVisible();
	await expect(share).toHaveAccessibleName('Share');
	await share.click();
	await expect(item.getByRole('link', { name: /^Bluesky\b/ })).toHaveAttribute('href', /bsky\.app\/intent\/compose/);
	await expect(item.getByRole('link', { name: /^Twitter \/ X\b/ })).toHaveAttribute('href', /twitter\.com\/intent\/tweet/);
	await expect(item.getByRole('link', { name: /^Threads\b/ })).toHaveAttribute('href', /threads\.net\/intent\/post/);
	if (javaScriptEnabled) {
		await expect(item.getByRole('button', { name: 'Copy link', exact: true })).toBeVisible();
	}
	const permalinkHref = await item.getByRole('link', { name: /^Permalink\b/ }).getAttribute('href');
	expect(permalinkHref).toContain('?post=');

	// Verify logged-out visitor can open the permalink, return to feed, see 404 for unknown posts, and read RSS.
	const anonContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const anonPage = await anonContext.newPage();
		const permalink = new URL(permalinkHref ?? '', page.url());
		await anonPage.goto(`${permalink.pathname}${permalink.search}`);
		await expect(anonPage.getByText(marker)).toBeVisible();
		await expect(anonPage.getByRole('region', { name: 'Jesse Hattabaugh', exact: true })).toHaveCount(0);
		const ogUrl = await anonPage.locator('meta[property="og:url"]').getAttribute('content');
		expect(ogUrl).toContain('?post=');
		await anonPage.getByRole('link', { name: 'Back to feed', exact: true }).click();
		await expect(anonPage.getByRole('list', { name: 'Public posts', exact: true })).toBeVisible();
		const missingResponse = await anonPage.goto(`/apps/messages/?post=${randomUUID()}`);
		expect(missingResponse?.status()).toBe(404);
		await expect(anonPage.getByRole('alert')).toContainText('Post not found.');
	} finally { await anonContext.close(); }

	const rssResponse = await request.get('/apps/messages/feed.xml');
	expect(rssResponse.status()).toBe(200);
	expect(rssResponse.headers()['content-type']).toContain('application/rss+xml');
	const rssXml = await rssResponse.text();
	expect(rssXml).toContain('<rss version="2.0"');
	expect(rssXml).toContain(marker);
	expect(rssXml).toContain('<enclosure ');
});

test('visitor messages stay private to everyone except the owner until flagged public', { tag: '@desktop' }, async ({ page, browser, request, identities }, testInfo) => {
	const visitor = identities.create();
	const owner = await identities.owner();
	const message = `Visitor note ${randomUUID()}`;

	await signIn(page, visitor);
	await page.getByRole('link', { name: 'New message', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New message', exact: true });
	await expect(dialog.getByRole('form', { name: 'Send message' })).toContainText('I can publish your message and any attachment under your name');
	await dialog.getByLabel('Send a message to Jesse', { exact: true }).fill(message);
	await dialog.getByLabel('Photo or video (optional)', { exact: true }).setInputFiles({
		name: 'private.png',
		mimeType: 'image/png',
		buffer: SAMPLE_PNG,
	});
	await dialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
	const visitorItem = page.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: message });
	await expect(visitorItem).toBeVisible();
	const mediaSrc = await visitorItem.locator('img').getAttribute('src');
	expect(mediaSrc).toContain('/apps/messages/media?id=');
	expect((await request.get(mediaSrc ?? '')).status()).toBe(404);

	// The visitor's own feed tab lists public posts only.
	await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'Feed', exact: true }).click();
	await expect(page.getByText(message)).toHaveCount(0);

	// Not public yet.
	const anonContext = await browser.newContext({ ...testInfo.project.use });
	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const anonPage = await anonContext.newPage();
		await anonPage.goto('/apps/messages/');
		await expect(anonPage.getByText(message)).toHaveCount(0);
		expect(await (await request.get('/apps/messages/feed.xml')).text()).not.toContain(message);

		// Owner sees every message on All messages, but not on Public yet.
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const ownerFeedItem = ownerPage.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: message });
		await expect(ownerFeedItem).toBeVisible();
		await expect(ownerFeedItem.getByText('Private', { exact: true })).toBeVisible();
		await expect(ownerFeedItem.getByRole('button', { name: 'Make public', exact: true })).toBeVisible();
		await expect(ownerFeedItem.getByRole('link', { name: /^Reply\b/ })).toBeVisible();

		await ownerPage.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'Public', exact: true }).click();
		await expect(ownerPage.getByText(message)).toHaveCount(0);

		// Owner flags it public from the visitor's conversation via Reply.
		await ownerPage.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'All messages', exact: true }).click();
		await ownerFeedItem.getByRole('link', { name: /^Reply\b/ }).click();
		const bubble = ownerPage.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: message });
		await bubble.getByRole('button', { name: 'Make public', exact: true }).click();
		await expect(bubble.getByText('Public', { exact: true })).toBeVisible();

		// Now visible in the owner's Public tab, the anonymous public feed, and RSS under the visitor's name.
		await ownerPage.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'Public', exact: true }).click();
		await expect(ownerPage.getByRole('list', { name: 'Public posts', exact: true }).getByRole('listitem').filter({ hasText: message })).toBeVisible();
		await anonPage.reload();
		const publicItem = anonPage.getByRole('list', { name: 'Public posts', exact: true }).getByRole('listitem').filter({ hasText: message });
		await expect(publicItem).toBeVisible();
		await expect(publicItem).toContainText(visitor.name);
		expect(await (await request.get('/apps/messages/feed.xml')).text()).toContain(message);
		expect((await request.get(mediaSrc ?? '')).status()).toBe(200);

		// Owner can remove it from the feed again.
		await ownerPage.getByRole('list', { name: 'Public posts', exact: true }).getByRole('listitem').filter({ hasText: message }).getByRole('button', { name: 'Remove from feed', exact: true }).click();
		await expect(ownerPage.getByText(message)).toHaveCount(0);
		await anonPage.reload();
		await expect(anonPage.getByText(message)).toHaveCount(0);
		expect((await request.get(mediaSrc ?? '')).status()).toBe(404);
		const ownerMedia = await ownerPage.request.get(mediaSrc ?? '');
		expect(ownerMedia.status()).toBe(200);
		expect(ownerMedia.headers()['cache-control']).toContain('no-store');
	} finally {
		await anonContext.close();
		await ownerContext.close();
	}
});
