import { randomUUID } from 'node:crypto';
import { test, expect, authenticate, signIn } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';
import { publishPublicPost, SAMPLE_PNG } from './fixtures.js';

/** @param {import('@playwright/test').Page} page @param {string} postId */
function threadItem(page, postId) {
	return page.locator('ol[data-feed-list] > li').filter({ has: page.locator(`article[data-post="${postId}"]`) });
}

test('signed-in users can reply to public posts; replies stay private until the owner publishes them', async ({ page, browser, identities }, testInfo) => {
	const owner = await identities.owner();
	const visitorA = identities.create();
	const visitorB = identities.create();
	const postMarker = `Reply target ${randomUUID()}`;
	const replyMarker = `Visitor reply ${randomUUID()}`;

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	const visitorBContext = await browser.newContext({ ...testInfo.project.use });
	const anonContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const postId = await publishPublicPost(ownerPage, postMarker);

		// Logged-out visitor sees the reply icon with count 0; clicking redirects to /login.
		const anonPage = await anonContext.newPage();
		await anonPage.goto('/apps/messages/');
		const anonCard = anonPage.locator(`article[data-post="${postId}"]`);
		const anonReplyLink = anonCard.getByRole('link', { name: /^Reply\b/ });
		await expect(anonReplyLink.locator('svg')).toBeVisible();
		await expect(anonCard.locator('[data-reply-count]')).toHaveText('0');
		await anonReplyLink.click();
		await expect(anonPage.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();

		// Signed-in Visitor A clicks Reply, sees the parent post above the form, and submits.
		await signIn(page, visitorA);
		const cardA = page.locator(`article[data-post="${postId}"]`);
		await expect(cardA.locator('[data-reply-count]')).toHaveText('0');
		await cardA.getByRole('link', { name: /^Reply\b/ }).click();
		const dialog = page.getByRole('dialog', { name: 'Reply', exact: true });
		await expect(dialog).toBeVisible();
		await expect(dialog.locator('[data-reply-context]')).toContainText(postMarker);
		await expect(dialog.locator('[data-reply-context]')).toContainText(`Replying to ${owner.name}`);
		await dialog.getByLabel('Write your reply', { exact: true }).fill(replyMarker);
		await dialog.getByRole('button', { name: 'Reply', exact: true }).click();

		// Visitor A sees their reply beneath the post marked Private; public count stays 0.
		const threadA = threadItem(page, postId);
		const replyArticleA = threadA.locator('ol[data-post-replies] article[data-post]').filter({ hasText: replyMarker });
		await expect(replyArticleA).toBeVisible();
		await expect(replyArticleA.getByText('Private', { exact: true })).toBeVisible();
		await expect(page.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('0');

		// Visitor B and logged-out visitor cannot see the private reply yet.
		const visitorBPage = await visitorBContext.newPage();
		await signIn(visitorBPage, visitorB);
		await expect(visitorBPage.getByText(replyMarker)).toHaveCount(0);
		await expect(visitorBPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('0');

		await anonPage.goto('/apps/messages/');
		await expect(anonPage.getByText(replyMarker)).toHaveCount(0);
		await expect(anonPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('0');

		// Owner sees Visitor A's private reply and marks it public.
		await ownerPage.reload();
		const ownerThread = threadItem(ownerPage, postId);
		const ownerReplyArticle = ownerThread.locator('ol[data-post-replies] article[data-post]').filter({ hasText: replyMarker });
		await expect(ownerReplyArticle).toBeVisible();
		await expect(ownerReplyArticle.getByText('Private', { exact: true })).toBeVisible();
		await ownerReplyArticle.getByRole('button', { name: 'Make public', exact: true }).click();
		await expect(ownerPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('1');

		// Visitor B and logged-out visitor now see the reply on both feed and permalink.
		await visitorBPage.reload();
		await expect(visitorBPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('1');
		await expect(threadItem(visitorBPage, postId).locator('ol[data-post-replies]').getByText(replyMarker)).toBeVisible();

		await anonPage.reload();
		await expect(anonPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('1');
		await expect(threadItem(anonPage, postId).locator('ol[data-post-replies]').getByText(replyMarker)).toBeVisible();

		const postPermalink = await ownerPage.locator(`article[data-post="${postId}"] header > a`).getAttribute('href');
		if (!postPermalink) { throw new Error('Expected post permalink'); }
		await anonPage.goto(postPermalink);
		await expect(anonPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('1');
		await expect(anonPage.getByRole('region', { name: 'Replies', exact: true }).getByText(replyMarker)).toBeVisible();

		// Visitor A no longer sees the Private badge once published.
		await page.reload();
		const publishedReplyA = threadItem(page, postId).locator('ol[data-post-replies] article[data-post]').filter({ hasText: replyMarker });
		await expect(publishedReplyA.getByText('Private', { exact: true })).toHaveCount(0);

		// Owner removes the reply from the public feed; count drops back to 0.
		await ownerThread.locator('ol[data-post-replies] article[data-post]').filter({ hasText: replyMarker }).getByRole('button', { name: 'Remove from feed', exact: true }).click();
		await expect(ownerPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('0');

		await visitorBPage.reload();
		await expect(visitorBPage.getByText(replyMarker)).toHaveCount(0);
		await expect(visitorBPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('0');

		await anonPage.goto('/apps/messages/');
		await expect(anonPage.getByText(replyMarker)).toHaveCount(0);
		await expect(anonPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('0');

		// Visitor A still sees their own reply marked Private.
		await page.reload();
		const unpublishedReplyA = threadItem(page, postId).locator('ol[data-post-replies] article[data-post]').filter({ hasText: replyMarker });
		await expect(unpublishedReplyA).toBeVisible();
		await expect(unpublishedReplyA.getByText('Private', { exact: true })).toBeVisible();
	} finally {
		await ownerContext.close();
		await visitorBContext.close();
		await anonContext.close();
	}
});

test('the reply icon matches share hover styling and switching between Reply and New message resets the modal', { tag: ['@js', '@once'] }, async ({ page, browser, identities }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();
	const postA = `Reply switch A ${randomUUID()}`;
	const postB = `Reply switch B ${randomUUID()}`;

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const postAId = await publishPublicPost(ownerPage, postA);
		const postBId = await publishPublicPost(ownerPage, postB);

		await authenticate(page, visitor);
		await page.goto('/apps/messages/');

		// Hover styling shows tooltip and accent color matching share icon.
		const cardA = page.locator(`article[data-post="${postAId}"]`);
		const replyLinkA = cardA.getByRole('link', { name: /^Reply\b/ });
		const replyTooltip = replyLinkA.locator('[data-action-tooltip]');
		const shareSummary = cardA.locator('details[data-share] > summary');
		await shareSummary.hover();
		const shareHoverColor = await shareSummary.evaluate(async (el) => {
			await Promise.all(el.getAnimations().map((animation) => { return animation.finished; }));
			return getComputedStyle(el).color;
		});
		await replyLinkA.hover();
		await expect(replyTooltip).toBeVisible();
		await expect(replyTooltip).toHaveText('Reply');
		await expect(replyLinkA).toHaveCSS('color', shareHoverColor);

		// Open Reply for Post A.
		await replyLinkA.click();
		const replyDialog = page.getByRole('dialog', { name: 'Reply', exact: true });
		await expect(replyDialog).toBeVisible();
		await expect(replyDialog.locator('[data-reply-context]')).toContainText(postA);
		await expect(replyDialog.getByRole('form', { name: `Reply to ${owner.name}`, exact: true })).toBeVisible();
		await expect(replyDialog.locator('input[name="replyTo"]')).toHaveValue(postAId);
		await expect(replyDialog.getByRole('textbox', { name: 'Write your reply' })).toHaveAccessibleDescription(/publish your reply/);
		await replyDialog.getByRole('link', { name: 'Close composer', exact: true }).click();
		await expect(replyDialog).toBeHidden();

		// Open New message and verify reply context and labels reset.
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		const composeDialog = page.getByRole('dialog', { name: 'New message', exact: true });
		await expect(composeDialog).toBeVisible();
		await expect(composeDialog.locator('[data-reply-context]')).toBeHidden();
		await expect(composeDialog.locator('input[name="replyTo"]')).toHaveValue('');
		await expect(composeDialog.getByRole('textbox', { name: 'Send a message to Jesse' })).toHaveAccessibleDescription(/publish your message/);
		await expect(composeDialog.getByRole('button', { name: 'Send to Jesse', exact: true })).toBeVisible();
		await composeDialog.getByRole('link', { name: 'Close composer', exact: true }).click();
		await expect(composeDialog).toBeHidden();

		// The reply target is still valid when the card lacks an author name.
		const cardB = page.locator(`article[data-post="${postBId}"]`);
		await cardB.locator('header strong').evaluate((name) => { name.remove(); });
		await cardB.getByRole('link', { name: /^Reply\b/ }).click();
		await expect(replyDialog).toBeVisible();
		await expect(replyDialog.getByRole('form', { name: 'Reply', exact: true })).toBeVisible();
		await expect(replyDialog.getByRole('button', { name: 'Reply', exact: true })).toBeVisible();
		await expect(replyDialog.locator('[data-reply-context]')).toContainText(postB);
		await expect(replyDialog.locator('[data-replying-to]')).toHaveText('Replying to this post');
		await expect(replyDialog.locator('[data-reply-context]')).not.toContainText(postA);
		await expect(replyDialog.locator('input[name="replyTo"]')).toHaveValue(postBId);
		await expect(replyDialog.getByRole('textbox', { name: 'Write your reply' })).toHaveAccessibleDescription(/publish your reply/);
	} finally {
		await ownerContext.close();
	}
});

test('reply attachments stay private until published and server validation keeps reply context', { tag: '@desktop' }, async ({ page, browser, request, identities }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();
	const postMarker = `Reply media target ${randomUUID()}`;
	const replyMarker = `Reply media ${randomUUID()}`;

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const postId = await publishPublicPost(ownerPage, postMarker);

		await signIn(page, visitor);
		const postPermalink = await page.locator(`article[data-post="${postId}"] header > a`).getAttribute('href');
		if (!postPermalink) { throw new Error('Expected post permalink'); }
		await page.goto(postPermalink);
		await page.locator(`article[data-post="${postId}"]`).getByRole('link', { name: /^Reply\b/ }).click();
		const dialog = page.getByRole('dialog', { name: 'Reply', exact: true });
		await expect(dialog).toBeVisible();

		// Server validation rejects >10,000 characters while keeping reply modal context, return target, and draft.
		await dialog.getByLabel('Write your reply', { exact: true }).evaluate((element) => {
			element.removeAttribute('maxlength');
			/** @type {HTMLTextAreaElement} */ (element).value = 'y'.repeat(10001);
		});
		await dialog.getByRole('button', { name: 'Reply', exact: true }).click();
		await expect(dialog.getByRole('alert')).toHaveText('Write a reply (up to 10,000 characters) or attach a photo or video.');
		await expect(dialog.locator('[data-reply-context]')).toContainText(postMarker);
		await expect(dialog.getByLabel('Write your reply', { exact: true })).toHaveValue('y'.repeat(10001));
		await expect(dialog.locator('input[name="returnTo"]')).toHaveValue('post');
		await expect(dialog.locator('input[name="returnPostId"]')).toHaveValue(postId);
		await expect(dialog.getByRole('link', { name: 'Close composer', exact: true })).toHaveAttribute('href', postPermalink);

		// Submit a valid reply with a photo attachment; redirects back to the original permalink.
		await dialog.getByLabel('Write your reply', { exact: true }).fill(replyMarker);
		await dialog.getByLabel('Photo or video (optional)', { exact: true }).setInputFiles({
			name: 'reply.png',
			mimeType: 'image/png',
			buffer: SAMPLE_PNG,
		});
		await dialog.getByRole('button', { name: 'Reply', exact: true }).click();

		await expect(page).toHaveURL(new RegExp(`${postPermalink.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\?|$|#)`));
		const replyArticle = page.getByRole('region', { name: 'Replies', exact: true }).locator('article[data-post]').filter({ hasText: replyMarker });
		await expect(replyArticle).toBeVisible();
		const mediaSrc = await replyArticle.locator('figure[data-media="image"] img').getAttribute('src');
		expect(mediaSrc).toContain('/apps/messages/media?id=');
		expect((await request.get(mediaSrc ?? '')).status()).toBe(404);

		// Owner makes the reply public; media becomes accessible.
		await ownerPage.reload();
		const ownerReply = threadItem(ownerPage, postId).locator('ol[data-post-replies] article[data-post]').filter({ hasText: replyMarker });
		await ownerReply.getByRole('button', { name: 'Make public', exact: true }).click();
		await expect(ownerPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('1');
		expect((await request.get(mediaSrc ?? '')).status()).toBe(200);

		// Removing from feed revokes public media access again.
		await threadItem(ownerPage, postId).locator('ol[data-post-replies] article[data-post]').filter({ hasText: replyMarker }).getByRole('button', { name: 'Remove from feed', exact: true }).click();
		await expect(ownerPage.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('0');
		expect((await request.get(mediaSrc ?? '')).status()).toBe(404);
	} finally {
		await ownerContext.close();
	}
});

test('owner replies publish immediately, conversation shows parent reference, and private reply targets are rejected', { tag: '@once' }, async ({ page, browser, request, baseURL, identities }, testInfo) => {
	const owner = await identities.owner();
	const visitorA = identities.create();
	const visitorB = identities.create();
	const { origin } = new URL(baseURL ?? '');
	const postMarker = `Owner reply target ${randomUUID()}`;
	const ownerReplyMarker = `Owner public reply ${randomUUID()}`;
	const visitorReplyMarker = `Inbox ref reply ${randomUUID()}`;
	const privateMessage = `Private reply target ${randomUUID()}`;

	const visitorAContext = await browser.newContext({ ...testInfo.project.use });
	const visitorBContext = await browser.newContext({ ...testInfo.project.use });
	try {
		await signIn(page, owner);
		const postId = await publishPublicPost(page, postMarker);

		// Owner replies to their own public post; reply is immediately public and increments count.
		await page.locator(`article[data-post="${postId}"]`).getByRole('link', { name: /^Reply\b/ }).click();
		const ownerDialog = page.getByRole('dialog', { name: 'Reply', exact: true });
		await expect(ownerDialog.locator('[data-reply-context]')).toContainText(postMarker);
		await ownerDialog.getByLabel('Write your reply', { exact: true }).fill(ownerReplyMarker);
		await ownerDialog.getByRole('button', { name: 'Reply', exact: true }).click();
		await expect(page.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('1');
		const ownerReplyCard = threadItem(page, postId).locator('ol[data-post-replies] article[data-post]').filter({ hasText: ownerReplyMarker });
		await expect(ownerReplyCard).toBeVisible();
		await expect(ownerReplyCard.getByText('Private', { exact: true })).toHaveCount(0);

		// Unauthenticated POST with replyTo redirects to /login.
		const unauth = await request.post('/apps/messages/', {
			headers: { Origin: origin },
			form: { replyTo: postId, message: 'Unauth reply' },
			maxRedirects: 0,
		});
		expect(unauth.status()).toBe(302);
		expect(unauth.headers().location).toContain('/login');

		// Visitor A sends a private message and also replies to the public post.
		const visitorAPage = await visitorAContext.newPage();
		await signIn(visitorAPage, visitorA);
		await visitorAPage.getByRole('link', { name: 'New message', exact: true }).click();
		const dmDialog = visitorAPage.getByRole('dialog', { name: 'New message', exact: true });
		await dmDialog.getByLabel('Send a message to Jesse', { exact: true }).fill(privateMessage);
		await dmDialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		const privateItem = visitorAPage.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: privateMessage });
		await expect(privateItem).toBeVisible();
		const privateId = await privateItem.getAttribute('data-message-id');
		if (!privateId) { throw new Error('Expected private message ID'); }

		await visitorAPage.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'Feed', exact: true }).click();
		await visitorAPage.locator(`article[data-post="${postId}"]`).getByRole('link', { name: /^Reply\b/ }).click();
		const replyDialogA = visitorAPage.getByRole('dialog', { name: 'Reply', exact: true });
		await replyDialogA.getByLabel('Write your reply', { exact: true }).fill(visitorReplyMarker);
		await replyDialogA.getByRole('button', { name: 'Reply', exact: true }).click();
		await expect(threadItem(visitorAPage, postId).locator('ol[data-post-replies]').getByText(visitorReplyMarker)).toBeVisible();

		const postPermalink = await page.locator(`article[data-post="${postId}"] header > a`).getAttribute('href');
		if (!postPermalink) { throw new Error('Expected post permalink'); }
		// Visitor A's conversation history displays a parent-post reference link.
		await visitorAPage.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
		const inboxReply = visitorAPage.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: visitorReplyMarker });
		await expect(inboxReply).toBeVisible();
		await expect(inboxReply.locator('[data-reply-ref]')).toContainText(`Replying to ${owner.name}`);
		await expect(inboxReply.locator('[data-reply-ref] a')).toHaveAttribute('href', postPermalink);

		// Visitor B cannot reply to Visitor A's private message or a nonexistent post ID.
		const visitorBPage = await visitorBContext.newPage();
		await authenticate(visitorBPage, visitorB);
		const privateReplyAttempt = await visitorBPage.request.post(`${origin}/apps/messages/`, {
			headers: { Origin: origin },
			form: { replyTo: privateId, message: 'Should fail' },
			maxRedirects: 0,
		});
		expect(privateReplyAttempt.status()).toBe(404);
		const missingReplyAttempt = await visitorBPage.request.post(`${origin}/apps/messages/`, {
			headers: { Origin: origin },
			form: { replyTo: randomUUID(), message: 'Should fail too' },
			maxRedirects: 0,
		});
		expect(missingReplyAttempt.status()).toBe(404);
		const db = await previewDatabase();
		const row = await db.prepare('SELECT COUNT(*) AS count FROM messages WHERE reply_to_message_id = ?').bind(privateId).first();
		expect(Number(/** @type {{ count: number } | null} */ (row)?.count ?? 0)).toBe(0);
	} finally {
		await visitorAContext.close();
		await visitorBContext.close();
	}
});

test('connected replies render in chronological order with a vertical avatar connector line', { tag: '@once' }, async ({ page, identities }) => {
	const owner = await identities.owner();
	const parentMarker = `Thread parent ${randomUUID()}`;
	const replyOneMarker = `Thread reply one ${randomUUID()}`;
	const replyTwoMarker = `Thread reply two ${randomUUID()}`;

	await signIn(page, owner);
	const postId = await publishPublicPost(page, parentMarker);

	// Post two replies to the parent in chronological order.
	await page.locator(`article[data-post="${postId}"]`).getByRole('link', { name: /^Reply\b/ }).click();
	const dialog = page.getByRole('dialog', { name: 'Reply', exact: true });
	await dialog.getByLabel('Write your reply', { exact: true }).fill(replyOneMarker);
	await dialog.getByRole('button', { name: 'Reply', exact: true }).click();
	await expect(page.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('1');

	await page.locator(`article[data-post="${postId}"]`).getByRole('link', { name: /^Reply\b/ }).click();
	await dialog.getByLabel('Write your reply', { exact: true }).fill(replyTwoMarker);
	await dialog.getByRole('button', { name: 'Reply', exact: true }).click();
	await expect(page.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('2');

	const thread = threadItem(page, postId);
	const articles = thread.locator('article[data-post]');
	await expect(articles).toHaveCount(3);
	await expect(articles.nth(0)).toContainText(parentMarker);
	await expect(articles.nth(1)).toContainText(replyOneMarker);
	await expect(articles.nth(2)).toContainText(replyTwoMarker);

	// Parent and middle reply show the vertical connector line; the last reply stops it.
	const parentLine = articles.nth(0).locator('[data-post-avatar] [data-thread-line]');
	const replyOneLine = articles.nth(1).locator('[data-post-avatar] [data-thread-line]');
	const replyTwoLine = articles.nth(2).locator('[data-post-avatar] [data-thread-line]');
	await expect(parentLine).toBeVisible();
	await expect(replyOneLine).toBeVisible();
	await expect(replyTwoLine).toHaveCount(0);

	// Avatars align horizontally and connector lines sit centered between consecutive avatars.
	const parentAvatarBox = await articles.nth(0).locator('[data-post-avatar] > img, [data-post-avatar] > span:not([data-thread-line])').boundingBox();
	const replyOneAvatarBox = await articles.nth(1).locator('[data-post-avatar] > img, [data-post-avatar] > span:not([data-thread-line])').boundingBox();
	const replyTwoAvatarBox = await articles.nth(2).locator('[data-post-avatar] > img, [data-post-avatar] > span:not([data-thread-line])').boundingBox();
	const parentLineBox = await parentLine.boundingBox();
	if (!parentAvatarBox || !replyOneAvatarBox || !replyTwoAvatarBox || !parentLineBox) {
		throw new Error('Expected avatar and thread line bounding boxes');
	}
	expect(Math.abs(parentAvatarBox.x - replyOneAvatarBox.x)).toBeLessThanOrEqual(1);
	expect(Math.abs(parentAvatarBox.x - replyTwoAvatarBox.x)).toBeLessThanOrEqual(1);
	expect(Math.abs((parentLineBox.x + parentLineBox.width / 2) - (parentAvatarBox.x + parentAvatarBox.width / 2))).toBeLessThanOrEqual(1);
	expect(parentLineBox.y).toBeGreaterThanOrEqual(parentAvatarBox.y + parentAvatarBox.height);
	expect(parentLineBox.y + parentLineBox.height).toBeLessThanOrEqual(replyOneAvatarBox.y);

	// Reply permalink displays the parent post above the reply connected by a matching vertical line.
	const replyOneId = await articles.nth(1).getAttribute('data-post');
	if (!replyOneId) { throw new Error('Expected reply one ID'); }
	const replyOnePermalink = await articles.nth(1).locator('header > a').getAttribute('href');
	if (!replyOnePermalink) { throw new Error('Expected reply one permalink'); }
	await page.goto(replyOnePermalink);
	const permalinkParent = page.locator(`article[data-post="${postId}"]`);
	const permalinkReply = page.locator(`article[data-post="${replyOneId}"]`);
	await expect(permalinkParent).toBeVisible();
	await expect(permalinkReply).toBeVisible();
	await expect(permalinkParent.locator('[data-post-avatar] [data-thread-line]')).toBeVisible();
	await expect(permalinkReply.locator('[data-post-avatar] [data-thread-line]')).toHaveCount(0);
	const permalinkParentAvatar = await permalinkParent.locator('[data-post-avatar] > img, [data-post-avatar] > span:not([data-thread-line])').boundingBox();
	const permalinkReplyAvatar = await permalinkReply.locator('[data-post-avatar] > img, [data-post-avatar] > span:not([data-thread-line])').boundingBox();
	if (!permalinkParentAvatar || !permalinkReplyAvatar) {
		throw new Error('Expected permalink avatar bounding boxes');
	}
	expect(Math.abs(permalinkParentAvatar.x - permalinkReplyAvatar.x)).toBeLessThanOrEqual(1);
	expect(permalinkParentAvatar.y).toBeLessThan(permalinkReplyAvatar.y);
});

test('deeper replies redirect to their immediate parent permalink and expose continuation links safely', { tag: '@desktop' }, async ({ page, browser, identities }, testInfo) => {
	const owner = await identities.owner();
	const visitorA = identities.create();
	const visitorB = identities.create();
	const rootMarker = `Deep root ${randomUUID()}`;
	const l1Marker = `Deep L1 ${randomUUID()}`;
	const l2Marker = `Deep L2 ${randomUUID()}`;
	const l3Marker = `Deep L3 visitor ${randomUUID()}`;
	const l3OwnerMarker = `Deep L3 owner ${randomUUID()}`;

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	const visitorBContext = await browser.newContext({ ...testInfo.project.use });
	const anonContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const rootId = await publishPublicPost(ownerPage, rootMarker);

		// Build a 2-level public reply chain: Root -> L1 -> L2.
		await ownerPage.locator(`article[data-post="${rootId}"]`).getByRole('link', { name: /^Reply\b/ }).click();
		const ownerDialog = ownerPage.getByRole('dialog', { name: 'Reply', exact: true });
		await ownerDialog.getByLabel('Write your reply', { exact: true }).fill(l1Marker);
		await ownerDialog.getByRole('button', { name: 'Reply', exact: true }).click();
		const l1Article = threadItem(ownerPage, rootId).locator('article[data-post]').filter({ hasText: l1Marker });
		await expect(l1Article).toBeVisible();
		const l1Id = await l1Article.getAttribute('data-post');
		if (!l1Id) { throw new Error('Expected L1 reply ID'); }

		await ownerPage.locator(`article[data-post="${l1Id}"]`).getByRole('link', { name: /^Reply\b/ }).click();
		await ownerDialog.getByLabel('Write your reply', { exact: true }).fill(l2Marker);
		await ownerDialog.getByRole('button', { name: 'Reply', exact: true }).click();
		const l2Article = threadItem(ownerPage, rootId).locator('article[data-post]').filter({ hasText: l2Marker });
		await expect(l2Article).toBeVisible();
		const l2Id = await l2Article.getAttribute('data-post');
		if (!l2Id) { throw new Error('Expected L2 reply ID'); }

		const rootPermalink = await ownerPage.locator(`article[data-post="${rootId}"] header > a`).getAttribute('href');
		if (!rootPermalink) { throw new Error('Expected root permalink'); }
		const l2Permalink = await l2Article.locator('header > a').getAttribute('href');
		if (!l2Permalink) { throw new Error('Expected L2 permalink'); }

		// Visitor A replies to L2 from the feed; redirects to L2's permalink where L3 is visible.
		await signIn(page, visitorA);
		await page.locator(`article[data-post="${l2Id}"]`).getByRole('link', { name: /^Reply\b/ }).click();
		const dialogA = page.getByRole('dialog', { name: 'Reply', exact: true });
		await expect(dialogA.locator('[data-reply-context]')).toContainText(l2Marker);
		await dialogA.getByLabel('Write your reply', { exact: true }).fill(l3Marker);
		await dialogA.getByRole('button', { name: 'Reply', exact: true }).click();

		await expect(page).toHaveURL(new RegExp(`${l2Permalink.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\?|$|#)`));
		const l3ArticleA = page.locator('article[data-post]').filter({ hasText: l3Marker });
		await expect(l3ArticleA).toBeVisible();
		await expect(l3ArticleA.getByText('Private', { exact: true })).toBeVisible();
		await page.reload();
		await expect(page.locator('article[data-post]').filter({ hasText: l3Marker })).toBeVisible();

		// On the feed, Visitor A sees "Continue this thread" beneath L2.
		await page.goto('/apps/messages/');
		const continueA = threadItem(page, rootId).getByRole('link', { name: 'Continue this thread', exact: true });
		await expect(continueA).toBeVisible();
		await expect(continueA).toHaveAttribute('href', l2Permalink);
		await continueA.click();
		await expect(page.locator('article[data-post]').filter({ hasText: l3Marker })).toBeVisible();

		// Visitor B and logged-out visitor must not see the continuation link while L3 is private.
		const visitorBPage = await visitorBContext.newPage();
		await signIn(visitorBPage, visitorB);
		await expect(threadItem(visitorBPage, rootId).getByRole('link', { name: 'Continue this thread', exact: true })).toHaveCount(0);
		await visitorBPage.goto(rootPermalink);
		await expect(visitorBPage.getByRole('link', { name: 'Continue this thread', exact: true })).toHaveCount(0);

		const anonPage = await anonContext.newPage();
		await anonPage.goto('/apps/messages/');
		await expect(threadItem(anonPage, rootId).getByRole('link', { name: 'Continue this thread', exact: true })).toHaveCount(0);
		await anonPage.goto(rootPermalink);
		await expect(anonPage.getByRole('link', { name: 'Continue this thread', exact: true })).toHaveCount(0);

		// Owner sees "Continue this thread" on the feed, opens L2's permalink, and makes L3 public.
		await ownerPage.reload();
		const ownerContinue = threadItem(ownerPage, rootId).getByRole('link', { name: 'Continue this thread', exact: true });
		await expect(ownerContinue).toBeVisible();
		await ownerContinue.click();
		const ownerL3 = ownerPage.locator('article[data-post]').filter({ hasText: l3Marker });
		await expect(ownerL3).toBeVisible();
		await ownerL3.getByRole('button', { name: 'Make public', exact: true }).click();
		await expect(ownerPage.locator(`article[data-post="${l2Id}"]`).locator('[data-reply-count]')).toHaveText('1');

		// Visitor B and logged-out visitor now see the continuation link on both feed and root permalink.
		await visitorBPage.goto('/apps/messages/');
		await expect(threadItem(visitorBPage, rootId).getByRole('link', { name: 'Continue this thread', exact: true })).toBeVisible();
		await anonPage.goto('/apps/messages/');
		await expect(threadItem(anonPage, rootId).getByRole('link', { name: 'Continue this thread', exact: true })).toBeVisible();
		await anonPage.goto(rootPermalink);
		const anonContinue = anonPage.getByRole('link', { name: 'Continue this thread', exact: true });
		await expect(anonContinue).toBeVisible();
		await anonContinue.click();
		await expect(anonPage.locator('article[data-post]').filter({ hasText: l3Marker })).toBeVisible();

		// Owner replying to L2 from Root's permalink also redirects to L2's permalink where the new reply is visible.
		await ownerPage.goto(rootPermalink);
		await ownerPage.locator(`article[data-post="${l2Id}"]`).getByRole('link', { name: /^Reply\b/ }).click();
		await expect(ownerDialog.locator('[data-reply-context]')).toContainText(l2Marker);
		await ownerDialog.getByLabel('Write your reply', { exact: true }).fill(l3OwnerMarker);
		await ownerDialog.getByRole('button', { name: 'Reply', exact: true }).click();

		await expect(ownerPage).toHaveURL(new RegExp(`${l2Permalink.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\?|$|#)`));
		await expect(ownerPage.locator('article[data-post]').filter({ hasText: l3OwnerMarker })).toBeVisible();
		await ownerPage.reload();
		await expect(ownerPage.locator('article[data-post]').filter({ hasText: l3OwnerMarker })).toBeVisible();
	} finally {
		await ownerContext.close();
		await visitorBContext.close();
		await anonContext.close();
	}
});
