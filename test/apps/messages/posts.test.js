import { randomUUID } from 'node:crypto';
import { test, expect, signIn } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';
import { SAMPLE_PNG } from './fixtures.js';

test('the owner publishes a post with a photo, OpenGraph link preview, share links, and RSS entry', { tag: '@desktop' }, async ({ page, browser, request, identities, javaScriptEnabled }, testInfo) => {
	const owner = await identities.owner();
	await signIn(page, owner);
	const markerId = randomUUID();
	const marker = `Microblog ${markerId}`;
	const expectedSlug = `microblog-${markerId}`;
	const expectedPath = `/apps/messages/posts/${expectedSlug}`;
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
	await expect(item.locator('post-card')).toHaveCount(1);
	const postId = await item.locator('article[data-post]').getAttribute('data-post');
	if (!postId) { throw new Error('Expected published post ID'); }
	const postTimestamp = item.locator('header relative-time time[datetime]');
	await expect(postTimestamp).toHaveText(/^(now|\d+ minutes? ago)$/);
	await expect(postTimestamp).not.toHaveText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/);
	expect(await postTimestamp.getAttribute('title')).toBeTruthy();
	await expect(item.getByRole('link', { name: 'https://example.com/' })).toBeVisible();
	const img = item.getByRole('img', { name: altText, exact: true });
	await expect(img).toBeVisible();
	await expect(img).toHaveAttribute('width', /^\d+$/);
	await expect(img).toHaveAttribute('height', /^\d+$/);
	await expect.poll(() => {
		return img.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);
	await expect(item.getByRole('complementary', { name: 'Link preview', exact: true })).toContainText('Example Domain');

	// A reply previews the attachment without copying interactive post controls.
	await item.getByRole('link', { name: /^Reply\b/ }).click();
	const reply = page.getByRole('dialog', { name: 'Reply', exact: true });
	const context = reply.locator('[data-reply-context]');
	await expect(context.locator('header relative-time time[datetime]')).toHaveText(/^(now|\d+ minutes? ago)$/);
	await expect(context.getByRole('img', { name: altText, exact: true })).toBeVisible();
	await expect(context.getByRole('link')).toHaveCount(0);
	await reply.getByRole('link', { name: 'Close composer' }).click();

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
	expect(permalinkHref).toContain(expectedPath);
	expect(permalinkHref).not.toContain('?post=');

	// Verify legacy ?post=<id> redirects permanently to the pretty slug URL.
	const legacyRedirect = await request.get(`/apps/messages/?post=${encodeURIComponent(postId)}`, { maxRedirects: 0 });
	expect(legacyRedirect.status()).toBe(301);
	expect(legacyRedirect.headers().location).toBe(expectedPath);

	// Verify logged-out visitor can open the permalink, return to feed, see 404 for unknown posts, and read RSS.
	const anonContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const anonPage = await anonContext.newPage();
		const permalink = new URL(permalinkHref ?? '', page.url());
		await anonPage.goto(`${permalink.pathname}${permalink.search}`);
		await expect(anonPage.getByText(marker)).toBeVisible();
		await expect(anonPage.locator('article[data-post] header relative-time time[datetime]')).toHaveText(/^(now|\d+ minutes? ago)$/);
		const permalinkImg = anonPage.getByRole('img', { name: altText, exact: true });
		await expect(permalinkImg).toBeVisible();
		await expect.poll(() => {
			return permalinkImg.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
		}).toBe(true);
		await expect(anonPage.getByRole('region', { name: 'Jesse Hattabaugh', exact: true })).toHaveCount(0);
		const ogUrl = await anonPage.locator('meta[property="og:url"]').getAttribute('content');
		expect(ogUrl).toContain(expectedPath);
		expect(ogUrl).not.toContain('?post=');
		await anonPage.getByRole('link', { name: 'Back to feed', exact: true }).click();
		await expect(anonPage.getByRole('list', { name: 'Public posts', exact: true })).toBeVisible();
		const missingSlugResponse = await anonPage.goto(`/apps/messages/posts/missing-${randomUUID()}`);
		expect(missingSlugResponse?.status()).toBe(404);
		await expect(anonPage.getByRole('alert')).toContainText('Post not found.');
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
	expect(rssXml).toContain(`${expectedPath}</link>`);
	expect(rssXml).toContain(`/apps/messages/?post=${encodeURIComponent(postId)}</guid>`);
	expect(rssXml).toContain('<enclosure ');
});

test('slugs use alt text for media-only posts, disambiguate duplicates, avoid namespace collisions, and backfill legacy rows', { tag: '@once' }, async ({ page, request, identities }) => {
	const owner = await identities.owner();
	await signIn(page, owner);
	const altToken = randomUUID();
	const altText = `Sunset over mushrooms ${altToken}`;
	const expectedAltSlug = `sunset-over-mushrooms-${altToken}`;
	const dupToken = randomUUID();
	const dupText = `Same text ${dupToken}`;
	const expectedDupSlug = `same-text-${dupToken}`;

	// 1. Photo-only post (no text, with alt text) uses alt text as slug.
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
	await dialog.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'mushrooms.png',
		mimeType: 'image/png',
		buffer: SAMPLE_PNG,
	});
	await dialog.getByLabel('Alt text', { exact: true }).fill(altText);
	await dialog.getByRole('button', { name: 'Post', exact: true }).click();

	const feed = page.getByRole('list', { name: 'All messages', exact: true });
	const photoItem = feed.getByRole('listitem').filter({ has: page.getByRole('img', { name: altText, exact: true }) });
	await expect(photoItem).toBeVisible();
	const photoPermalink = await photoItem.locator('header > a').getAttribute('href');
	expect(photoPermalink).toBe(`/apps/messages/posts/${expectedAltSlug}`);
	expect((await request.get(`/apps/messages/posts/${expectedAltSlug}`)).status()).toBe(200);

	// 2. Duplicate text posts disambiguate with numeric suffix.
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await dialog.getByLabel('What’s happening?', { exact: true }).fill(dupText);
	await dialog.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(feed.getByRole('listitem').filter({ hasText: dupText })).toHaveCount(1);
	const firstDup = feed.getByRole('listitem').filter({ hasText: dupText }).first();
	const firstDupHref = await firstDup.locator('header > a').getAttribute('href');
	expect(firstDupHref).toBe(`/apps/messages/posts/${expectedDupSlug}`);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await dialog.getByLabel('What’s happening?', { exact: true }).fill(dupText);
	await dialog.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(feed.getByRole('listitem').filter({ hasText: dupText })).toHaveCount(2);
	const secondDupHref = await feed.getByRole('listitem').filter({ hasText: dupText }).first().locator('header > a').getAttribute('href');
	expect(secondDupHref).toBe(`/apps/messages/posts/${expectedDupSlug}-2`);

	// 3. Post text matching an app subroute ("About") stays isolated under /apps/messages/posts/ without colliding with /apps/messages/about/.
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await dialog.getByLabel('What’s happening?', { exact: true }).fill('About');
	await dialog.getByRole('button', { name: 'Post', exact: true }).click();
	const aboutPost = feed.locator('article[data-post]').filter({ has: page.locator('[data-post-body]', { hasText: /^About$/ }) }).first();
	await expect(aboutPost).toBeVisible();
	const aboutPostHref = await aboutPost.locator('header > a').getAttribute('href');
	expect(aboutPostHref).toBe('/apps/messages/posts/about');
	expect((await request.get('/apps/messages/posts/about')).status()).toBe(200);

	const aboutPage = await request.get('/apps/messages/about/');
	expect(aboutPage.status()).toBe(200);
	expect(await aboutPage.text()).toContain('About Jessages');

	// 4. Legacy post with slug = NULL backfills automatically when accessed via ?post=<id>.
	const photoId = await photoItem.locator('article[data-post]').getAttribute('data-post');
	if (!photoId) { throw new Error('Expected photo post ID'); }
	const db = await previewDatabase();
	await db.prepare('UPDATE messages SET slug = NULL WHERE id = ?').bind(photoId).run();
	const backfilledRedirect = await request.get(`/apps/messages/?post=${encodeURIComponent(photoId)}`, { maxRedirects: 0 });
	expect(backfilledRedirect.status()).toBe(301);
	expect(backfilledRedirect.headers().location).toBe(`/apps/messages/posts/${expectedAltSlug}`);
	const row = /** @type {{ slug: string | null } | null} */ (
		await db.prepare('SELECT slug FROM messages WHERE id = ?').bind(photoId).first()
	);
	expect(row?.slug).toBe(expectedAltSlug);
});

test('visitor messages stay private to everyone except the owner until flagged public', { tag: '@desktop' }, async ({ page, browser, request, identities }, testInfo) => {
	const visitor = identities.create();
	const owner = await identities.owner();
	const message = `Visitor note ${randomUUID()}`;

	await signIn(page, visitor);
	const publishAttempt = await page.request.post('/apps/messages/', {
		headers: { Origin: new URL(page.url()).origin },
		form: { mode: 'post', content: message },
		maxRedirects: 0,
	});
	expect(publishAttempt.status()).toBe(403);
	expect(await publishAttempt.text()).toContain('Only the site owner can publish directly');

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

test('post visibility and owner action controls render as evenly spaced icon buttons', { tag: '@once' }, async ({ page, browser, identities }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();
	const ownerMarker = `Icon actions owner ${randomUUID()}`;
	const visitorMarker = `Icon actions visitor ${randomUUID()}`;

	const visitorContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const visitorPage = await visitorContext.newPage();
		await signIn(visitorPage, visitor);
		await visitorPage.getByRole('link', { name: 'New message', exact: true }).click();
		const dmDialog = visitorPage.getByRole('dialog', { name: 'New message', exact: true });
		await dmDialog.getByLabel('Send a message to Jesse', { exact: true }).fill(visitorMarker);
		await dmDialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		await expect(visitorPage.getByRole('list', { name: 'Messages', exact: true }).getByText(visitorMarker)).toBeVisible();

		await signIn(page, owner);
		await page.getByRole('link', { name: 'New post', exact: true }).click();
		const postDialog = page.getByRole('dialog', { name: 'New post', exact: true });
		await postDialog.getByLabel('What’s happening?', { exact: true }).fill(ownerMarker);
		await postDialog.getByRole('button', { name: 'Post', exact: true }).click();

		// Owner's public post: Remove from feed is a borderless icon button spaced evenly across the footer.
		const feed = page.getByRole('list', { name: 'All messages', exact: true });
		const ownerArticle = feed.locator('article[data-post]').filter({ hasText: ownerMarker });
		await expect(ownerArticle).toBeVisible();
		const removeButton = ownerArticle.getByRole('button', { name: 'Remove from feed', exact: true });
		await expect(removeButton.locator('svg')).toBeVisible();
		await expect(removeButton).toHaveCSS('border-top-width', '0px');
		await expect(removeButton).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		const removeBox = await removeButton.boundingBox();
		if (!removeBox) { throw new Error('Expected Remove from feed bounding box'); }
		expect(removeBox.width).toBeGreaterThanOrEqual(44);
		expect(removeBox.height).toBeGreaterThanOrEqual(44);
		await removeButton.hover();
		await expect(removeButton.locator('[data-action-tooltip]')).toBeVisible();
		await expect(removeButton.locator('[data-action-tooltip]')).toHaveText('Remove from feed');

		const ownerFooter = ownerArticle.locator('footer');
		const ownerFooterBox = await ownerFooter.boundingBox();
		const ownerItems = [
			ownerArticle.getByRole('link', { name: /^Reply\b/ }),
			ownerArticle.getByRole('button', { name: /^Like\b/ }),
			ownerArticle.locator('details[data-share] > summary'),
			removeButton,
		];
		const ownerBoxes = await Promise.all(ownerItems.map((item) => { return item.boundingBox(); }));
		if (!ownerFooterBox || ownerBoxes.some((box) => { return !box; })) {
			throw new Error('Expected owner post footer and action bounding boxes');
		}
		const resolvedOwnerBoxes = /** @type {Array<{ x: number, y: number, width: number, height: number }>} */ (ownerBoxes);
		expect(Math.abs(resolvedOwnerBoxes[0].x - ownerFooterBox.x)).toBeLessThanOrEqual(2);
		const lastOwnerBox = resolvedOwnerBoxes[resolvedOwnerBoxes.length - 1];
		expect(Math.abs((lastOwnerBox.x + lastOwnerBox.width) - (ownerFooterBox.x + ownerFooterBox.width))).toBeLessThanOrEqual(2);
		const ownerGaps = resolvedOwnerBoxes.slice(1).map((box, index) => {
			return box.x - (resolvedOwnerBoxes[index].x + resolvedOwnerBoxes[index].width);
		});
		for (const gap of ownerGaps) {
			expect(Math.abs(gap - ownerGaps[0])).toBeLessThanOrEqual(2);
		}

		// Visitor's private post: Make public and Reply (DM) are borderless icon buttons with tooltips.
		const visitorArticle = feed.locator('article[data-post]').filter({ hasText: visitorMarker });
		await expect(visitorArticle).toBeVisible();
		const makePublicButton = visitorArticle.getByRole('button', { name: 'Make public', exact: true });
		const dmLink = visitorArticle.getByRole('link', { name: `Reply to ${visitor.name}`, exact: true });
		await expect(makePublicButton.locator('svg')).toBeVisible();
		await expect(makePublicButton).toHaveCSS('border-top-width', '0px');
		await expect(makePublicButton).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		await expect(dmLink.locator('svg')).toBeVisible();
		await expect(dmLink).toHaveCSS('border-top-width', '0px');
		await expect(dmLink).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		const dmBox = await dmLink.boundingBox();
		const makePublicBox = await makePublicButton.boundingBox();
		if (!dmBox || !makePublicBox) { throw new Error('Expected visitor post action bounding boxes'); }
		expect(dmBox.width).toBeGreaterThanOrEqual(44);
		expect(dmBox.height).toBeGreaterThanOrEqual(44);
		expect(makePublicBox.width).toBeGreaterThanOrEqual(44);
		expect(makePublicBox.height).toBeGreaterThanOrEqual(44);
		await dmLink.hover();
		await expect(dmLink.locator('[data-action-tooltip]')).toBeVisible();
		await makePublicButton.hover();
		await expect(makePublicButton.locator('[data-action-tooltip]')).toBeVisible();

		// Narrow mobile viewport keeps all icons and tooltips inside the viewport without overflow.
		await page.setViewportSize({ width: 375, height: 812 });
		await removeButton.hover();
		expect(await page.evaluate(() => { return document.documentElement.scrollWidth <= window.innerWidth; })).toBe(true);
	} finally {
		await visitorContext.close();
	}
});

test('backdated Jessages posts render relative dates and localized tooltips in the browser timezone', { tag: '@once' }, async ({ browser, identities }, testInfo) => {
	const owner = await identities.owner();
	const marker = `Timezone post ${randomUUID()}`;
	const postDateUtc = '2026-12-26 06:00:00';
	const fixedNow = new Date('2026-12-27T16:00:00.000Z');

	const context = await browser.newContext({ ...testInfo.project.use, timezoneId: 'America/Los_Angeles', locale: 'en-US' });
	try {
		const page = await context.newPage();
		await signIn(page, owner);
		await page.getByRole('link', { name: 'New post', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
		await dialog.getByLabel('What’s happening?', { exact: true }).fill(marker);
		await dialog.getByRole('button', { name: 'Post', exact: true }).click();

		const item = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: marker });
		await expect(item).toBeVisible();
		const postId = await item.locator('article[data-post]').getAttribute('data-post');
		if (!postId) { throw new Error('Expected published post ID'); }

		const db = await previewDatabase();
		await db.prepare('UPDATE messages SET created_at = ?, published_at = ? WHERE id = ?').bind(postDateUtc, postDateUtc, postId).run();

		await page.clock.install({ time: fixedNow });
		await page.goto('/apps/messages/');
		const postTimeEl = page.locator(`article[data-post="${postId}"] header relative-time time[datetime]`);
		await expect(postTimeEl).toHaveText('2 days ago');
		await expect(postTimeEl).toHaveAttribute('title', /Dec 25, 2026/);
		await expect(postTimeEl).toHaveAttribute('title', /10:00 PM PST/);
		await expect(postTimeEl).not.toHaveAttribute('title', /UTC/);
	} finally {
		await context.close();
	}
});
