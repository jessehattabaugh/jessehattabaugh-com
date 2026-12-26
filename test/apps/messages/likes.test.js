import { randomUUID } from 'node:crypto';
import { test, expect, authenticate, signIn } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';

/** @param {import('@playwright/test').Page} page @param {string} marker */
async function publishPublicPost(page, marker) {
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
	await dialog.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await dialog.getByRole('button', { name: 'Post', exact: true }).click();
	const item = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: marker });
	await expect(item).toBeVisible();
	const postId = await item.locator('article[data-post]').getAttribute('data-post');
	if (!postId) { throw new Error('Expected published post ID'); }
	return postId;
}

/** @param {import('@playwright/test').Request} req */
function readLikedField(req) {
	const body = req.postData() ?? '';
	const match = body.match(/name="liked"\r?\n\r?\n([01])/);
	return match ? match[1] : new URLSearchParams(body).get('liked');
}

/** @param {import('@playwright/test').Page} page @param {import('@playwright/test').Locator} button @param {boolean} javaScriptEnabled */
async function clickLike(page, button, javaScriptEnabled) {
	if (!javaScriptEnabled) {
		await button.click();
		return;
	}
	await Promise.all([
		page.waitForResponse((response) => {
			return new URL(response.url()).pathname === '/apps/messages/like' && response.request().method() === 'POST';
		}),
		button.click(),
	]);
}

test('signed-in users can like and unlike a post while logged-out visitors see no like button', async ({ page, browser, identities, javaScriptEnabled }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();
	const marker = `Like core ${randomUUID()}`;

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	const anonContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const postId = await publishPublicPost(ownerPage, marker);

		// Logged-out visitor sees the post without any like control.
		const anonPage = await anonContext.newPage();
		await anonPage.goto('/apps/messages/');
		const anonItem = anonPage.getByRole('list', { name: 'Public posts', exact: true }).getByRole('listitem').filter({ hasText: marker });
		await expect(anonItem).toBeVisible();
		await expect(anonItem.getByRole('button', { name: /Like/ })).toHaveCount(0);

		// Signed-in visitor likes and unlikes the post; state persists across reloads.
		await signIn(page, visitor);
		const item = page.getByRole('list', { name: 'Public posts', exact: true }).locator(`article[data-post="${postId}"]`);
		const button = item.getByRole('button', { name: /^Like\b/ });
		const count = item.locator('[data-like-count]');
		const heartSvg = button.locator('svg');

		await expect(button).toHaveAttribute('aria-pressed', 'false');
		await expect(count).toHaveText('0');
		const unlikedFill = await heartSvg.evaluate((el) => { return getComputedStyle(el).fill; });

		await clickLike(page, button, javaScriptEnabled);
		await expect(button).toHaveAttribute('aria-pressed', 'true');
		await expect(count).toHaveText('1');
		await expect(button.locator('[data-action-tooltip]')).toHaveText('Unlike');
		await expect.poll(() => {
			return heartSvg.evaluate((el) => {
				const styles = getComputedStyle(el);
				return styles.fill !== 'rgba(0, 0, 0, 0)' && styles.fill === styles.color;
			});
		}).toBe(true);
		const likedFill = await heartSvg.evaluate((el) => { return getComputedStyle(el).fill; });
		expect(likedFill).not.toBe(unlikedFill);

		await page.reload();
		await expect(page.locator(`article[data-post="${postId}"]`).getByRole('button', { name: /^Like\b/ })).toHaveAttribute('aria-pressed', 'true');
		await expect(page.locator(`article[data-post="${postId}"]`).locator('[data-like-count]')).toHaveText('1');

		await clickLike(page, page.locator(`article[data-post="${postId}"]`).getByRole('button', { name: /^Like\b/ }), javaScriptEnabled);
		await expect(page.locator(`article[data-post="${postId}"]`).getByRole('button', { name: /^Like\b/ })).toHaveAttribute('aria-pressed', 'false');
		await expect(page.locator(`article[data-post="${postId}"]`).locator('[data-like-count]')).toHaveText('0');

		await page.reload();
		await expect(page.locator(`article[data-post="${postId}"]`).getByRole('button', { name: /^Like\b/ })).toHaveAttribute('aria-pressed', 'false');
		await expect(page.locator(`article[data-post="${postId}"]`).locator('[data-like-count]')).toHaveText('0');
	} finally {
		await ownerContext.close();
		await anonContext.close();
	}
});

test('likes aggregate across users, sync with permalink, and enforce auth and privacy', { tag: '@once' }, async ({ page, browser, request, baseURL, identities, javaScriptEnabled }, testInfo) => {
	const owner = await identities.owner();
	const visitorA = identities.create();
	const visitorB = identities.create();
	const { origin } = new URL(baseURL ?? '');
	const marker = `Like multi ${randomUUID()}`;
	const privateMessage = `Private like target ${randomUUID()}`;

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	const visitorBContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const postId = await publishPublicPost(ownerPage, marker);

		// Unauthenticated and cross-origin POST requests are rejected.
		const unauth = await request.post('/apps/messages/like', {
			headers: { Origin: origin },
			form: { messageId: postId, liked: '1' },
			maxRedirects: 0,
		});
		expect(unauth.status()).toBe(302);
		expect(unauth.headers().location).toContain('/login');

		const crossOrigin = await request.post('/apps/messages/like', {
			headers: { Origin: 'https://example.org', 'Sec-Fetch-Site': 'cross-site' },
			form: { messageId: postId, liked: '1' },
			maxRedirects: 0,
		});
		expect(crossOrigin.status()).toBe(403);

		// Visitor A sends a private message and likes the public post.
		await signIn(page, visitorA);
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'New message', exact: true });
		await dialog.getByLabel('Send a message to Jesse', { exact: true }).fill(privateMessage);
		await dialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		const privateItem = page.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: privateMessage });
		await expect(privateItem).toBeVisible();
		const privateId = await privateItem.getAttribute('data-message-id');
		if (!privateId) { throw new Error('Expected private message ID'); }

		await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'Feed', exact: true }).click();
		const cardA = page.locator(`article[data-post="${postId}"]`);
		await clickLike(page, cardA.getByRole('button', { name: /^Like\b/ }), javaScriptEnabled);
		await expect(cardA.locator('[data-like-count]')).toHaveText('1');

		// Visitor B sees count 1, likes it to reach 2, and checks permalink.
		const visitorBPage = await visitorBContext.newPage();
		await signIn(visitorBPage, visitorB);
		const cardB = visitorBPage.locator(`article[data-post="${postId}"]`);
		await expect(cardB.getByRole('button', { name: /^Like\b/ })).toHaveAttribute('aria-pressed', 'false');
		await expect(cardB.locator('[data-like-count]')).toHaveText('1');
		await clickLike(visitorBPage, cardB.getByRole('button', { name: /^Like\b/ }), javaScriptEnabled);
		await expect(cardB.locator('[data-like-count]')).toHaveText('2');

		await visitorBPage.goto(`/apps/messages/?post=${encodeURIComponent(postId)}`);
		await expect(visitorBPage.getByRole('button', { name: /^Like\b/ })).toHaveAttribute('aria-pressed', 'true');
		await expect(visitorBPage.locator('[data-like-count]')).toHaveText('2');

		// Visitor B cannot like Visitor A's private message.
		const forbidden = await visitorBPage.request.post(`${origin}/apps/messages/like`, {
			headers: { Origin: origin },
			form: { messageId: privateId, liked: '1' },
			maxRedirects: 0,
		});
		expect(forbidden.status()).toBe(404);
		const db = await previewDatabase();
		const row = await db.prepare('SELECT COUNT(*) AS count FROM message_likes WHERE message_id = ?').bind(privateId).first();
		expect(Number(/** @type {{ count: number } | null} */ (row)?.count ?? 0)).toBe(0);
	} finally {
		await ownerContext.close();
		await visitorBContext.close();
	}
});

test('liking triggers the inline sparkle animation and respects reduced motion', { tag: ['@js', '@once'] }, async ({ page, browser, identities }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();
	const marker = `Like sparkle ${randomUUID()}`;

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const postId = await publishPublicPost(ownerPage, marker);

		await authenticate(page, visitor);
		await page.goto('/apps/messages/');
		await page.evaluate(() => { /** @type {Window & { __sameDoc?: boolean }} */ (window).__sameDoc = true; });

		const card = page.locator(`article[data-post="${postId}"]`);
		const button = card.getByRole('button', { name: /^Like\b/ });
		const heartSvg = button.locator('svg');

		const likeResponse = page.waitForResponse((response) => {
			return new URL(response.url()).pathname === '/apps/messages/like' && response.request().method() === 'POST';
		});
		await button.click();
		await expect(button).toHaveAttribute('aria-pressed', 'true');
		await expect(card.locator('[data-like-count]')).toHaveText('1');
		await expect(button).toHaveAttribute('data-sparkle', '');
		expect(await page.evaluate(() => { return /** @type {Window & { __sameDoc?: boolean }} */ (window).__sameDoc === true; })).toBe(true);
		const animationName = await heartSvg.evaluate((el) => { return getComputedStyle(el).animationName; });
		expect(animationName).toBe('like-heart-pop');
		await likeResponse;

		// Verify reduced motion disables the burst animation while still updating state.
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await page.reload();
		const reducedCard = page.locator(`article[data-post="${postId}"]`);
		const reducedButton = reducedCard.getByRole('button', { name: /^Like\b/ });
		const reducedHeartSvg = reducedButton.locator('svg');

		await expect(reducedButton).toHaveAttribute('aria-pressed', 'true');
		await clickLike(page, reducedButton, true);
		await expect(reducedButton).toHaveAttribute('aria-pressed', 'false');
		await clickLike(page, reducedButton, true);
		await expect(reducedButton).toHaveAttribute('aria-pressed', 'true');
		await expect(reducedCard.locator('[data-like-count]')).toHaveText('1');
		const reducedAnimationName = await reducedHeartSvg.evaluate((el) => { return getComputedStyle(el).animationName; });
		expect(reducedAnimationName).toBe('none');
	} finally {
		await ownerContext.close();
	}
});

test('rapid like and unlike clicks serialize requests and persist the final state', { tag: ['@js', '@once'] }, async ({ page, browser, identities }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();
	const marker = `Like serialize ${randomUUID()}`;

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const postId = await publishPublicPost(ownerPage, marker);

		await authenticate(page, visitor);
		await page.goto('/apps/messages/');

		const card = page.locator(`article[data-post="${postId}"]`);
		const button = card.getByRole('button', { name: /^Like\b/ });

		/** @type {string[]} */
		const events = [];
		let responseCount = 0;
		/** @param {import('@playwright/test').Request} req */
		const onRequest = (req) => {
			if (new URL(req.url()).pathname === '/apps/messages/like' && req.method() === 'POST') {
				events.push(`request:${readLikedField(req)}`);
			}
		};
		/** @param {import('@playwright/test').Response} res */
		const onResponse = (res) => {
			const req = res.request();
			if (new URL(res.url()).pathname === '/apps/messages/like' && req.method() === 'POST') {
				events.push(`response:${readLikedField(req)}`);
				responseCount += 1;
			}
		};
		page.on('request', onRequest);
		page.on('response', onResponse);
		try {
			await button.click();
			await button.click();
			await expect.poll(() => { return responseCount; }).toBe(2);
		} finally {
			page.off('request', onRequest);
			page.off('response', onResponse);
		}

		expect(events).toEqual(['request:1', 'response:1', 'request:0', 'response:0']);
		await expect(button).toHaveAttribute('aria-pressed', 'false');
		await expect(card.locator('[data-like-count]')).toHaveText('0');

		await page.reload();
		await expect(page.locator(`article[data-post="${postId}"]`).getByRole('button', { name: /^Like\b/ })).toHaveAttribute('aria-pressed', 'false');
		await expect(page.locator(`article[data-post="${postId}"]`).locator('[data-like-count]')).toHaveText('0');
	} finally {
		await ownerContext.close();
	}
});

test('inline like failures fall back to native form submission and show server errors', { tag: ['@js', '@once'] }, async ({ page, browser, identities }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();
	const marker = `Like fallback ${randomUUID()}`;

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		const postId = await publishPublicPost(ownerPage, marker);

		await authenticate(page, visitor);
		await page.goto('/apps/messages/');
		const card = page.locator(`article[data-post="${postId}"]`);
		const button = card.getByRole('button', { name: /^Like\b/ });
		await expect(button).toHaveAttribute('aria-pressed', 'false');

		// Owner removes the post from the public feed so the visitor's inline like returns 404.
		await ownerPage.locator(`article[data-post="${postId}"]`).getByRole('button', { name: 'Remove from feed', exact: true }).click();
		await expect(ownerPage.locator(`article[data-post="${postId}"]`).getByText('Private', { exact: true })).toBeVisible();

		/** @type {Array<{ fragment: boolean, liked: string | null }>} */
		const requests = [];
		/** @param {import('@playwright/test').Request} req */
		const onRequest = (req) => {
			if (new URL(req.url()).pathname === '/apps/messages/like' && req.method() === 'POST') {
				requests.push({
					fragment: req.headers()['x-fragment'] === 'true',
					liked: readLikedField(req),
				});
			}
		};
		page.on('request', onRequest);
		try {
			await button.click();
			await expect(page.getByRole('alert')).toContainText('Post not found.');
		} finally {
			page.off('request', onRequest);
		}

		expect(requests).toEqual([
			{ fragment: true, liked: '1' },
			{ fragment: false, liked: '1' },
		]);
	} finally {
		await ownerContext.close();
	}
});
