import { randomUUID } from 'node:crypto';
import { test, expect, authenticate, signIn } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';
import { SAMPLE_PNG } from './fixtures.js';

test('an owner selects a conversation and replies; the visitor attaches a photo and reads the reply', async ({ page, browser, request, identities }, testInfo) => {
	const visitor = identities.create();
	const owner = await identities.owner();
	await signIn(page, visitor);
	const message = `Question ${randomUUID()}`;
	await page.getByRole('link', { name: 'New message', exact: true }).click();
	await page.getByLabel('Message', { exact: true }).fill(message);
	await page.getByLabel('Photo or video (optional)', { exact: true }).setInputFiles({
		name: 'attachment.png',
		mimeType: 'image/png',
		buffer: SAMPLE_PNG,
	});
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	const visitorThread = page.getByRole('list', { name: 'Messages', exact: true });
	const visitorItem = visitorThread.getByRole('listitem').filter({ hasText: message });
	await expect(visitorItem).toBeVisible();
	const visitorImg = visitorItem.locator('img');
	await expect.poll(() => {
		return visitorImg.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);
	const mediaSrc = await visitorImg.getAttribute('src');
	expect(mediaSrc).toContain('/apps/messages/media?id=');
	expect((await request.get(mediaSrc ?? '')).status()).toBe(404);

	const context = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await context.newPage();
		await signIn(ownerPage, owner);
		await ownerPage.getByRole('navigation', { name: 'Conversations' }).getByRole('link', { name: visitor.name, exact: true }).click();
		const ownerItem = ownerPage.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: message });
		await expect(ownerItem).toBeVisible();
		await expect.poll(() => {
			return ownerItem.locator('img').evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
		}).toBe(true);
		const reply = `Reply ${randomUUID()}`;
		await ownerPage.getByLabel('Message', { exact: true }).fill(reply);
		await ownerPage.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(ownerPage.getByText(reply, { exact: true })).toBeVisible();
		await page.getByRole('link', { name: 'Refresh messages', exact: true }).click();
		await expect(page.getByText(reply, { exact: true })).toBeVisible();
	} finally { await context.close(); }
});

test('server validation keeps a rejected message draft', async ({ page, identities }) => {
	await signIn(page, identities.create());
	await page.getByRole('link', { name: 'New message', exact: true }).click();
	await page.getByLabel('Message', { exact: true }).fill(`Draft ${randomUUID()}`);
	// Removing browser constraints exercises server validation through a native form.
	// DOM editing does not mock the server or replace browser/network APIs.
	await page.getByLabel('Message', { exact: true }).evaluate((element) => { element.removeAttribute('maxlength'); /** @type {HTMLTextAreaElement} */ (element).value = 'x'.repeat(10001); });
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('10,000');
	await expect(page.getByLabel('Message', { exact: true })).toHaveValue('x'.repeat(10001));
});

test('a visitor cannot read another visitor’s conversation', async ({ page, browser, identities }, testInfo) => {
	await signIn(page, identities.create());
	await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
	const protectedUrl = await page.getByRole('link', { name: 'Refresh messages' }).getAttribute('href');
	const context = await browser.newContext({ ...testInfo.project.use });
	try {
		const other = await context.newPage();
		await authenticate(other, identities.create());
		const response = await other.goto(new URL(protectedUrl ?? '', page.url()).toString());
		expect(response?.status()).toBe(404);
		await expect(other.getByRole('alert')).toContainText('Conversation not found');
	} finally { await context.close(); }
});

test('unauthenticated conversation and inbox links offer email sign-in', async ({ page }) => {
	await page.goto(`/apps/messages/?conversationId=${randomUUID()}`);
	await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
	await page.goto('/apps/messages/?view=inbox');
	await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
	await page.goto('/apps/messages/');
	await expect(page.getByText('Messages to Jesse', { exact: true })).toBeVisible();
	await expect(page.getByRole('form', { name: 'Send message', exact: true })).toHaveCount(0);
	const link = page.getByRole('link', { name: 'Sign in to your conversation', exact: true });
	await expect(link).toBeVisible();
	await link.click();
	await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toBeVisible();
	await expect(page.getByRole('contentinfo')).toBeVisible();
});

test('unauthenticated visitors cannot create messages or accounts via POST /apps/messages/', async ({ page, request, identities }) => {
	const visitor = identities.create();
	const message = `Blocked guest ${randomUUID()}`;
	await page.goto('/apps/messages/');
	await expect(page.getByRole('form', { name: 'Send message', exact: true })).toHaveCount(0);
	const response = await request.post('/apps/messages/', {
		headers: { Origin: new URL(page.url()).origin },
		form: { name: visitor.name, email: visitor.email, message },
		maxRedirects: 0,
	});
	expect(response.status()).toBe(302);
	expect(response.headers().location).toContain('/login');
	const db = await previewDatabase();
	const createdUser = await db.prepare('SELECT id FROM users WHERE email = ?').bind(visitor.email).first();
	const createdMessage = await db.prepare('SELECT id FROM messages WHERE content = ?').bind(message).first();
	expect(createdUser).toBeNull();
	expect(createdMessage).toBeNull();
});

test('signed-in users without a verified email cannot send messages', async ({ page, identities }) => {
	const visitor = identities.create();
	const message = `Unverified attempt ${randomUUID()}`;
	await authenticate(page, visitor);
	const db = await previewDatabase();
	await db.prepare('UPDATE users SET email_verified = 0 WHERE email = ?').bind(visitor.email).run();
	await page.goto('/apps/messages/');
	await expect(page.getByRole('form', { name: 'Send message', exact: true })).toHaveCount(0);
	await expect(page.getByRole('status').filter({ hasText: `enter the code I sent to ${visitor.email} to confirm your email address` })).toBeVisible();
	const response = await page.request.post('/apps/messages/', {
		headers: { Origin: new URL(page.url()).origin },
		form: { message },
	});
	expect(response.status()).toBe(403);
	expect(await response.text()).toContain('Verify your email address before sending messages.');
	const createdMessage = await db.prepare('SELECT id FROM messages WHERE content = ?').bind(message).first();
	expect(createdMessage).toBeNull();
});
