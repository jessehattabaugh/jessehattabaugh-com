import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { test, expect, signOutOfJessages, signIn } from '../shared/auth.js';
import { previewDatabase } from '../shared/database.js';
import { createUser, getUserByEmailAny } from '../../server/data/accounts.js';
import { createEmailVerification } from '../../server/data/email-verification.js';

// Minimal valid 1x1 PNG (67 bytes) for real browser file upload tests.
const SAMPLE_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64',
);

// Minimal valid MP4 ftyp header (24 bytes) for video upload & Range tests.
const SAMPLE_MP4 = Buffer.from([
	0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
	0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
	0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31,
]);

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
		await signIn(other, identities.create());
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

test('installation and post notifications are available from the Jessages toolbar', async ({ page, isMobile, javaScriptEnabled }) => {
	await page.goto('/apps/messages/');
	const toolbar = page.getByRole('complementary', { name: 'Jessages toolbar' });
	if (isMobile) {
		await toolbar.getByRole('button', { name: 'Installation and notifications' }).click();
	}
	// Native install controls do not yet have a Playwright role.
	const native = await page.evaluate(() => { return 'HTMLInstallElement' in window; });
	await expect(toolbar).not.toContainText('<a href="#install">', { useInnerText: true });
	if (native || javaScriptEnabled) {
		await expect(toolbar.getByRole('link', { name: 'Install app' })).toBeHidden();
	}
	const install = native ? toolbar.locator('install') : toolbar.getByRole(javaScriptEnabled ? 'button' : 'link', { name: 'Install app' });
	if (native || !javaScriptEnabled || await install.isVisible()) {
		await expect(install).toBeInViewport();
		if (isMobile) {
			await expect(install).toHaveCSS('border-width', '0px');
			await expect(install).toHaveCSS('border-radius', '12px');
			if (native) { await expect(install).toHaveCSS('justify-self', 'start'); }
		} else {
			const compose = toolbar.getByRole('link', { name: 'New message' });
			await expect(install).toHaveCSS('width', await compose.evaluate((el) => { return getComputedStyle(el).width; }));
			await compose.hover();
			const hoverColor = await compose.evaluate(async (el) => {
				await Promise.all(el.getAnimations().map((animation) => { return animation.finished; }));
				return getComputedStyle(el).backgroundColor;
			});
			await install.hover();
			await expect(install).toHaveCSS('color', 'rgb(255, 255, 255)');
			await expect(install).toHaveCSS('background-color', hoverColor);
		}
	}
	if (javaScriptEnabled) {
		const enable = toolbar.getByRole('button', { name: 'Enable post notifications' });
		const instructions = toolbar.getByRole('link', { name: /How to enable push notifications/ });
		await expect(enable.or(instructions)).toBeInViewport({ timeout: 15000 });
		if (isMobile && await enable.isVisible()) { await expect(enable).toHaveCSS('justify-content', 'flex-start'); }
	}
});

test('the Jessages toolbar keeps the account menu available at every width', async ({ page, identities }) => {
	const identity = identities.create();
	await signIn(page, identity);
	const toolbar = page.getByRole('complementary', { name: 'Jessages toolbar' });
	await expect(page.getByRole('region', { name: 'Account', exact: true })).toHaveCount(0);
	const account = toolbar.getByRole('button', { name: `Account menu for ${identity.name}` });
	const avatar = account.locator('img');
	const hash = createHash('sha256').update(identity.email.toLowerCase()).digest('hex');
	await expect(avatar).toHaveAttribute('src', new RegExp(`^https://www\\.gravatar\\.com/avatar/${hash}\\?`));
	await expect(avatar).toBeInViewport();
	const signOut = toolbar.getByRole('button', { name: 'Sign out' });
	await expect(signOut).toBeHidden();
	await account.press('Enter');
	await expect(signOut).toBeInViewport();
	const home = toolbar.getByRole('link', { name: 'Back to jessehattabaugh.com' });
	await expect(home).toBeInViewport();
	const bottomItem = await home.boundingBox();
	const trigger = await account.boundingBox();
	if (!bottomItem || !trigger) { throw new Error('Expected a visible menu above the account button'); }
	const gap = trigger.y - (bottomItem.y + bottomItem.height);
	expect(gap).toBeGreaterThanOrEqual(0);
	expect(gap).toBeLessThan(48);
	await page.keyboard.press('Escape');
	await expect(signOut).toBeHidden();

	const handle = account.getByText(`@${identity.email.split('@')[0]}`, { exact: true });
	await page.setViewportSize({ width: 1260, height: 800 });
	await expect(account.getByText(identity.name, { exact: true })).toBeVisible();
	await expect(handle).toBeVisible();
	const bounds = await account.boundingBox();
	expect(bounds?.x).toBeLessThan(300);
	expect(bounds?.y).toBeGreaterThan(700);
	await page.setViewportSize({ width: 1259, height: 800 });
	await expect(handle).toBeHidden();
	await expect(avatar).toBeInViewport();
	await signOutOfJessages(page);
	await expect(toolbar.getByRole('button', { name: /signed-out visitor/ })).toBeVisible();
});

/** @param {import('@playwright/test').Page} page */
async function openAccount(page) {
	await page.getByRole('button', { name: /^Account menu for / }).click();
	await page.getByRole('navigation', { name: 'Site account' }).getByRole('link', { name: 'Your account', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
}

test('invalid owner setup tokens can be corrected on Your account', async ({ page, identities }) => {
	await signIn(page, identities.create());
	await openAccount(page);
	const setup = page.getByText('Set up the site owner', { exact: true });
	test.skip(!await setup.isVisible(), 'Setup requires a configured token and a preview without an existing owner.');
	await setup.click();
	const input = page.getByLabel('Owner setup token');
	async function submitInvalidToken() {
		const token = randomUUID();
		await input.fill(token);
		const [response] = await Promise.all([
			page.waitForResponse((res) => { return res.request().method() === 'POST'; }),
			page.getByRole('button', { name: 'Become site owner' }).click(),
		]);
		expect(response.status()).toBe(422);
		await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
		await expect(page.getByRole('alert')).toHaveText('The owner setup token is invalid.');
		await expect(input).toBeVisible();
		await expect(input).toHaveAccessibleDescription('The owner setup token is invalid.');
		await expect(input).toHaveValue(token);
	}
	await submitInvalidToken();
	await submitInvalidToken();
});

test('shared account controls validate, reject conflicting emails, and retain history across recovery email updates', async ({ page, identities }) => {
	const identity = identities.create();
	const existingOther = identities.create();
	const recovery = identities.create();
	const db = await previewDatabase();
	await createUser(db, { id: randomUUID(), displayName: existingOther.name, email: existingOther.email });

	await signIn(page, identity);
	const message = `History retained ${randomUUID()}`;
	await page.getByRole('link', { name: 'New message', exact: true }).click();
	await page.getByLabel('Message', { exact: true }).fill(message);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(page.getByText(message, { exact: true })).toBeVisible();

	await openAccount(page);
	await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toBeVisible();

	await page.getByText('Recovery email', { exact: true }).first().click();
	const input = page.getByRole('textbox', { name: 'Recovery email', exact: true });
	await input.evaluate((element) => { element.setAttribute('type', 'text'); });
	await input.fill('invalid-email');
	await page.getByRole('button', { name: 'Confirm recovery email', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('valid recovery email');
	await page.getByText('Recovery email', { exact: true }).first().click();
	await expect(input).toHaveValue('invalid-email');

	await input.fill(existingOther.email);
	await page.getByRole('button', { name: 'Confirm recovery email', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('That email belongs to another account.');

	const user = await getUserByEmailAny(db, identity.email);
	if (!user) { throw new Error('Expected signed-in user'); }
	const token = randomUUID();
	await createEmailVerification(db, {
		id: token,
		userId: user.id,
		email: recovery.email,
		purpose: 'profile',
		payload: JSON.stringify({ returnTo: '/apps/messages/' }),
	});
	await page.goto(`/verify?token=${token}`);
	await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
	await signOutOfJessages(page);
	await signIn(page, { ...identity, email: recovery.email });
	await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
	await expect(page.getByText(message, { exact: true })).toBeVisible();
});

test('invalid confirmation links offer a fresh sign-in', async ({ page }) => {
	const response = await page.goto(`/verify?token=${randomUUID()}`);
	expect(response?.status()).toBe(400);
	await expect(page.getByRole('alert')).toContainText('expired or is invalid');
	await page.getByRole('link', { name: 'Request a new sign-in code' }).click();
	await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
});

test('sign-in validates emails, prompts for name when unknown, and offers code entry after requesting a code', async ({ page, identities }) => {
	const visitor = identities.create();
	await page.goto('/login');
	const emailInput = page.getByLabel('Email', { exact: true });
	await expect(emailInput).toBeVisible();
	await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
	await emailInput.evaluate((element) => { element.setAttribute('type', 'text'); });
	await emailInput.fill('not-an-email');
	await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('Enter a valid email address.');
	await expect(emailInput).toHaveValue('not-an-email');

	await emailInput.fill(visitor.email);
	await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
	await expect(page.getByLabel('Name', { exact: true })).toBeVisible();
	await expect(page.getByText(visitor.email)).toBeVisible();
	await page.goto('/login?checkEmail=1');
	await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Email me a sign-in code', exact: true })).toHaveCount(0);
	await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
});

test('passkey sign-in without a valid passkey asks for email, then name only for new accounts', async ({ page, context, identities, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'WebAuthn is a browser JavaScript API; email sign-in is covered in all projects.');
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });

	const unknown = identities.create();
	await page.goto('/login');
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByText(/No valid passkey was found/)).toBeVisible();
	await page.getByLabel('Email', { exact: true }).fill(unknown.email);
	await page.getByRole('button', { name: 'Continue', exact: true }).click();
	await expect(page.getByLabel('Name', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Create passkey', exact: true })).toBeVisible();

	const existing = identities.create();
	await signIn(page, existing);
	await signOutOfJessages(page);
	await page.goto('/login');
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByText(/No valid passkey was found/)).toBeVisible();
	await page.getByLabel('Email', { exact: true }).fill(existing.email);
	await page.getByRole('button', { name: 'Continue', exact: true }).click();
	await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Create passkey', exact: true })).toBeVisible();
});

test('a pending passkey is unusable until its own email link is confirmed, and an unrelated login does not attach it', async ({ page, context, identities, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'WebAuthn is a browser JavaScript API; email sign-in is covered in all projects.');
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });

	const identity = identities.create();
	await signIn(page, identity);
	await openAccount(page);
	await Promise.all([
		page.waitForEvent('load'),
		page.getByRole('button', { name: 'Add a passkey', exact: true }).click(),
	]);
	await signOutOfJessages(page);

	// Move the passkey out of passkeys into an unconfirmed passkey-link verification,
	// matching the state right after unverified passkey signup before mailbox confirmation.
	const db = await previewDatabase();
	const row = /** @type {{ id: string, user_id: string, public_key: string, counter: number, transports: string, backed_up: number } | null} */ (
		await db.prepare('SELECT p.* FROM passkeys p JOIN users u ON u.id = p.user_id WHERE u.email = ? LIMIT 1').bind(identity.email).first()
	);
	if (!row) { throw new Error('Expected registered passkey'); }
	await db.prepare('DELETE FROM passkeys WHERE id = ?').bind(row.id).run();
	await db.prepare('UPDATE users SET email_verified = 0 WHERE id = ?').bind(row.user_id).run();
	const passkeyToken = randomUUID();
	await createEmailVerification(db, {
		id: passkeyToken,
		userId: row.user_id,
		email: identity.email,
		purpose: 'passkey-link',
		payload: JSON.stringify({
			returnTo: '/apps/messages/',
			passkey: {
				id: row.id,
				publicKey: row.public_key,
				counter: Number(row.counter),
				transports: JSON.parse(row.transports || '[]'),
				backedUp: Boolean(Number(row.backed_up)),
			},
		}),
	});

	// Before confirmation, the passkey cannot sign in.
	await page.goto('/login');
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByText(/No valid passkey was found/)).toBeVisible();

	// If the real owner confirms a separate email sign-in link, the pending passkey stays unattached.
	await signIn(page, identity);
	await signOutOfJessages(page);
	await page.goto('/login');
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByText(/No valid passkey was found/)).toBeVisible();

	// Confirming the passkey-link email itself attaches the passkey so it can sign in directly.
	await page.goto(`/verify?token=${passkeyToken}`);
	await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
	await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
	await signOutOfJessages(page);
	await page.goto('/login');
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
});

test('passkeys provide an optional alternative to email sign-in', async ({ page, context, identities, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'WebAuthn is a browser JavaScript API; email sign-in is covered in all projects.');
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
	await signIn(page, identities.create());
	// Sign out exists before enrollment; wait for the completed enrollment's
	// navigation rather than allowing logout to interrupt the credential request.
	await openAccount(page);
	await Promise.all([
		page.waitForEvent('load'),
		page.getByRole('button', { name: 'Add a passkey', exact: true }).click(),
	]);
	await signOutOfJessages(page);
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('navigation', { name: 'Site account' }).getByRole('link', { name: 'Sign in', exact: true }).click();
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
});

test('signed account status follows the visitor between apps and clears on sign-out', async ({ page, identities }) => {
	const identity = identities.create();
	await signIn(page, identity);
	// These navigations share one page and must run in order.
	/* eslint-disable no-await-in-loop */
	for (const path of ['/apps/rainbow-hour/', '/apps/lightsfinder/']) {
		await page.goto(path);
		await expect(page.getByRole('navigation', { name: 'Site account', exact: true }).getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
	}
	/* eslint-enable no-await-in-loop */
	await page.goto('/apps/messages/');
	await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('navigation', { name: 'Site account', exact: true }).getByRole('button', { name: 'Sign out', exact: true }).click();
	await page.goto('/apps/lightsfinder/');
	await expect(page.getByRole('navigation', { name: 'Site account', exact: true }).getByText('Signed out', { exact: true })).toBeVisible();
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
	await signIn(page, visitor);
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

test('the owner publishes a post with a photo, OpenGraph link preview, share links, and RSS entry', async ({ page, browser, request, identities, javaScriptEnabled }, testInfo) => {
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Microblog ${randomUUID()}`;
	const postText = `${marker} https://example.com/`;
	const altText = `Alt ${randomUUID()}`;

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(postText);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'photo.png',
		mimeType: 'image/png',
		buffer: SAMPLE_PNG,
	});
	if (javaScriptEnabled) {
		await expect(page.getByRole('img', { name: 'Selected media preview', exact: true })).toBeVisible();
	}
	await page.getByLabel('Alt text', { exact: true }).fill(altText);
	await page.getByRole('button', { name: 'Post', exact: true }).click();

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
	await item.getByText('Share', { exact: true }).click();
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

test('the owner can publish a video post served with byte-range support', async ({ page, request, identities }) => {
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Video ${randomUUID()}`;

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'clip.mp4',
		mimeType: 'video/mp4',
		buffer: SAMPLE_MP4,
	});
	await page.getByRole('button', { name: 'Post', exact: true }).click();

	const item = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: marker });
	await expect(item).toBeVisible();
	const videoSrc = await item.locator('video').getAttribute('src');
	expect(videoSrc).toContain('/apps/messages/media?id=');

	const rangeResponse = await request.get(videoSrc ?? '', { headers: { Range: 'bytes=0-7' } });
	expect(rangeResponse.status()).toBe(206);
	expect(rangeResponse.headers()['content-type']).toBe('video/mp4');
	expect(rangeResponse.headers()['content-range']).toBe(`bytes 0-7/${SAMPLE_MP4.length}`);
	expect((await rangeResponse.body()).length).toBe(8);
});

test('videos larger than 2 MiB return a complete 200 body without Range and bounded 206 slices with Range', async ({ page, request, identities }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP media streaming semantics do not depend on viewport or JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Large video ${randomUUID()}`;
	const sentinel = Buffer.from('END-OF-VIDEO-OK!');
	const largeMp4 = Buffer.alloc(2 * 1024 * 1024 + 64 * 1024);
	SAMPLE_MP4.copy(largeMp4, 0);
	sentinel.copy(largeMp4, largeMp4.length - sentinel.length);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'large.mp4',
		mimeType: 'video/mp4',
		buffer: largeMp4,
	});
	await page.getByRole('button', { name: 'Post', exact: true }).click();

	const item = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: marker });
	await expect(item).toBeVisible();
	const videoSrc = await item.locator('video').getAttribute('src');
	expect(videoSrc).toContain('/apps/messages/media?id=');

	const fullResponse = await request.get(videoSrc ?? '');
	expect(fullResponse.status()).toBe(200);
	expect(fullResponse.headers()['content-range']).toBeUndefined();
	expect(fullResponse.headers()['content-length']).toBe(String(largeMp4.length));
	const fullBody = await fullResponse.body();
	expect(fullBody.length).toBe(largeMp4.length);
	expect(fullBody.subarray(fullBody.length - sentinel.length).toString()).toBe('END-OF-VIDEO-OK!');

	const openSlice = await request.get(videoSrc ?? '', { headers: { Range: 'bytes=0-' } });
	expect(openSlice.status()).toBe(206);
	expect(openSlice.headers()['content-range']).toBe(`bytes 0-2097151/${largeMp4.length}`);
	expect((await openSlice.body()).length).toBe(2 * 1024 * 1024);

	const tailStart = largeMp4.length - sentinel.length;
	const tailSlice = await request.get(videoSrc ?? '', { headers: { Range: `bytes=${tailStart}-` } });
	expect(tailSlice.status()).toBe(206);
	expect(tailSlice.headers()['content-range']).toBe(`bytes ${tailStart}-${largeMp4.length - 1}/${largeMp4.length}`);
	expect((await tailSlice.body()).toString()).toBe('END-OF-VIDEO-OK!');
});

test('visitor messages stay private to everyone except the owner until flagged public', async ({ page, browser, request, identities }, testInfo) => {
	const visitor = identities.create();
	const owner = await identities.owner();
	const message = `Visitor note ${randomUUID()}`;

	await signIn(page, visitor);
	await page.getByRole('link', { name: 'New message', exact: true }).click();
	await expect(page.getByRole('form', { name: 'Send message' })).toContainText('I can publish your message and any attachment under your name');
	await page.getByLabel('Message', { exact: true }).fill(message);
	await page.getByLabel('Photo or video (optional)', { exact: true }).setInputFiles({
		name: 'private.png',
		mimeType: 'image/png',
		buffer: SAMPLE_PNG,
	});
	await page.getByRole('button', { name: 'Send', exact: true }).click();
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
		await ownerPage.goto('/apps/messages/');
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

test('the compose button sits in the left toolbar on wide screens, floats bottom-right on phones, and opens a modal', async ({ page, isMobile }) => {
	await page.goto('/apps/messages/');
	const trigger = page.getByRole('link', { name: 'New message', exact: true });
	await expect(trigger).toHaveAttribute('href', /compose=1/);
	if (isMobile) {
		const viewport = page.viewportSize();
		if (!viewport) { throw new Error('Expected mobile viewport size'); }
		const phone = /** @type {{ x: number, y: number, width: number, height: number }} */ (await trigger.boundingBox());
		expect(phone.x + phone.width).toBeGreaterThan(viewport.width - 40);
		expect(phone.y + phone.height).toBeGreaterThan(viewport.height - 140);
	} else {
		const heading = page.getByRole('heading', { name: 'Jessages', level: 1, exact: true });
		const wide = /** @type {{ x: number, width: number }} */ (await trigger.boundingBox());
		const timeline = /** @type {{ x: number }} */ (await heading.boundingBox());
		expect(wide.x + wide.width).toBeLessThanOrEqual(timeline.x);
	}

	await trigger.click();
	const dialog = page.getByRole('dialog', { name: 'New message', exact: true });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('link', { name: 'Close composer', exact: true }).click();
	await expect(dialog).toBeHidden();
});

/**
 * Verify an icon `<svg>` renders with contrasting pixels in the expected brightness range.
 * @param {import('@playwright/test').Locator} icon
 * @param {'bright' | 'dark'} expected
 */
async function expectContrastingIcon(icon, expected) {
	await expect.poll(async () => {
		const screenshot = await icon.screenshot({ scale: 'css' });
		const pixels = await sharp(screenshot).removeAlpha().raw().toBuffer();
		let count = 0;
		for (let offset = 0; offset < pixels.length; offset += 3) {
			const red = pixels[offset];
			const green = pixels[offset + 1];
			const blue = pixels[offset + 2];
			const matches = expected === 'bright'
				? Math.max(red, green, blue) >= 150
				: Math.min(red, green, blue) <= 100;
			if (matches) { count++; }
			if (count >= 15) { return true; }
		}
		return false;
	}, { message: `Icon renders with ${expected} contrasting pixels` }).toBe(true);
}

test('the app follows the visitor’s light and dark color scheme preference', async ({ page }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'Color scheme preference does not depend on viewport or JS.');
	const nav = page.getByRole('navigation', { name: 'Jessages links', exact: true });
	const homeIcon = nav.getByRole('link', { name: 'Home', exact: true }).locator('svg');
	const rssIcon = nav.getByRole('link', { name: 'RSS feed', exact: true }).locator('svg');

	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto('/apps/messages/');
	await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
	await expectContrastingIcon(homeIcon, 'bright');
	await expectContrastingIcon(rssIcon, 'bright');

	await page.emulateMedia({ colorScheme: 'light' });
	await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
	await expectContrastingIcon(homeIcon, 'dark');
	await expectContrastingIcon(rssIcon, 'dark');
});

test('older conversations past the first 100 remain accessible via pagination and direct links', async ({ page, identities }) => {
	const owner = await identities.owner();
	const runId = randomUUID();
	const total = 101;
	const oldestIndex = total - 1;
	const oldestName = `Archive Visitor ${runId}`;
	const oldestConversationId = randomUUID();
	const oldestMessage = `Archived note ${runId}`;
	const emailPrefix = `e2e-inbox-${runId}-`;
	const db = await previewDatabase();

	const rows = Array.from({ length: total }, (_, index) => {
		const isOldest = index === oldestIndex;
		return {
			userId: randomUUID(),
			conversationId: isOldest ? oldestConversationId : randomUUID(),
			messageId: randomUUID(),
			displayName: isOldest ? oldestName : `Filler ${runId} ${index}`,
			email: `${emailPrefix}${index}@example.invalid`,
			content: isOldest ? oldestMessage : `Filler message ${index}`,
			timestamp: isOldest ? '2000-01-01 00:00:01' : '2000-01-02 00:00:00',
		};
	});

	/** @type {Array<ReturnType<typeof db.prepare>>} */
	const statements = [];
	const chunkSize = 15;
	for (let offset = 0; offset < rows.length; offset += chunkSize) {
		const chunk = rows.slice(offset, offset + chunkSize);
		const userPlaceholders = chunk.map(() => { return '(?, ?, 0, ?, 1, ?)'; }).join(', ');
		const convPlaceholders = chunk.map(() => { return '(?, ?, ?)'; }).join(', ');
		const msgPlaceholders = chunk.map(() => { return '(?, ?, ?, ?, datetime(?), 0, ?)'; }).join(', ');
		statements.push(
			db.prepare(`INSERT INTO users (id, display_name, is_owner, email, email_verified, created_at) VALUES ${userPlaceholders}`)
				.bind(...chunk.flatMap((row) => { return [row.userId, row.displayName, row.email, row.timestamp]; })),
			db.prepare(`INSERT INTO conversations (id, visitor_user_id, created_at) VALUES ${convPlaceholders}`)
				.bind(...chunk.flatMap((row) => { return [row.conversationId, row.userId, row.timestamp]; })),
			db.prepare(`INSERT INTO messages (id, conversation_id, sender_user_id, content, verified_at, is_public, created_at) VALUES ${msgPlaceholders}`)
				.bind(...chunk.flatMap((row) => { return [row.messageId, row.conversationId, row.userId, row.content, row.timestamp, row.timestamp]; })),
		);
	}

	try {
		await db.batch(statements);
		await signIn(page, owner);
		await page.goto('/apps/messages/?view=inbox');

		const nav = page.getByRole('navigation', { name: 'Conversations', exact: true });
		await expect(nav.getByRole('link', { name: 'Older conversations', exact: true })).toBeVisible();
		await expect(nav.getByRole('link', { name: 'Newer conversations', exact: true })).toHaveCount(0);
		await expect(nav.getByRole('link', { name: oldestName, exact: true })).toHaveCount(0);

		await nav.getByRole('link', { name: 'Older conversations', exact: true }).click();
		await expect(page).toHaveURL(/conversationsPage=2/);
		await expect(nav.getByRole('link', { name: 'Newer conversations', exact: true })).toBeVisible();
		await expect(nav.getByRole('link', { name: oldestName, exact: true })).toBeVisible();

		await nav.getByRole('link', { name: 'Newer conversations', exact: true }).click();
		await expect(page).not.toHaveURL(/conversationsPage=2/);

		const directResponse = await page.goto(`/apps/messages/?conversationId=${encodeURIComponent(oldestConversationId)}`);
		expect(directResponse?.status()).toBe(200);
		await expect(page.getByRole('list', { name: 'Messages', exact: true }).getByText(oldestMessage, { exact: true })).toBeVisible();

		const reply = `Archive reply ${runId}`;
		await page.getByLabel('Message', { exact: true }).fill(reply);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByRole('list', { name: 'Messages', exact: true }).getByText(reply, { exact: true })).toBeVisible();
	} finally {
		await db.prepare('DELETE FROM users WHERE email LIKE ?').bind(`${emailPrefix}%`).run();
	}
});

test('both participants can browse messages older than the latest 100', async ({ page, browser, identities }, testInfo) => {
	const visitor = identities.create();
	const owner = await identities.owner();
	const runId = randomUUID();
	const visitorId = randomUUID();
	const conversationId = randomUUID();
	const total = 105;
	const oldestMessage = `Msg 1 ${runId}`;
	const fifthMessage = `Msg 5 ${runId}`;
	const newestMessage = `Msg 105 ${runId}`;
	const db = await previewDatabase();

	const messageRows = Array.from({ length: total }, (_, index) => {
		const number = index + 1;
		const totalSeconds = number;
		const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
		const seconds = String(totalSeconds % 60).padStart(2, '0');
		return {
			id: randomUUID(),
			content: `Msg ${number} ${runId}`,
			createdAt: `2000-01-01 00:${minutes}:${seconds}`,
		};
	});

	/** @type {Array<ReturnType<typeof db.prepare>>} */
	const statements = [
		db.prepare('INSERT INTO users (id, display_name, is_owner, email, email_verified, created_at) VALUES (?, ?, 0, ?, 1, ?)')
			.bind(visitorId, visitor.name, visitor.email, '2000-01-01 00:00:00'),
		db.prepare('INSERT INTO conversations (id, visitor_user_id, created_at) VALUES (?, ?, ?)')
			.bind(conversationId, visitorId, '2000-01-01 00:00:00'),
	];
	const chunkSize = 15;
	for (let offset = 0; offset < messageRows.length; offset += chunkSize) {
		const chunk = messageRows.slice(offset, offset + chunkSize);
		const placeholders = chunk.map(() => { return '(?, ?, ?, ?, datetime(?), 0, ?)'; }).join(', ');
		statements.push(
			db.prepare(`INSERT INTO messages (id, conversation_id, sender_user_id, content, verified_at, is_public, created_at) VALUES ${placeholders}`)
				.bind(...chunk.flatMap((row) => { return [row.id, conversationId, visitorId, row.content, row.createdAt, row.createdAt]; })),
		);
	}
	await db.batch(statements);

	await signIn(page, visitor);
	await page.goto('/apps/messages/?view=inbox');
	const visitorList = page.getByRole('list', { name: 'Messages', exact: true });
	await expect(visitorList.getByText(newestMessage, { exact: true })).toBeVisible();
	await expect(visitorList.getByText(oldestMessage, { exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Older messages', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Newer messages', exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Latest messages', exact: true })).toHaveCount(0);

	await page.getByRole('link', { name: 'Older messages', exact: true }).click();
	await expect(page).toHaveURL(/before=/);
	await expect(visitorList.getByText(oldestMessage, { exact: true })).toBeVisible();
	await expect(visitorList.getByText(fifthMessage, { exact: true })).toBeVisible();
	await expect(visitorList.getByText(newestMessage, { exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Older messages', exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Newer messages', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Latest messages', exact: true })).toBeVisible();

	await page.getByRole('link', { name: 'Newer messages', exact: true }).click();
	await expect(visitorList.getByText(newestMessage, { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Older messages', exact: true })).toBeVisible();

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		await ownerPage.goto(`/apps/messages/?conversationId=${encodeURIComponent(conversationId)}`);
		const ownerList = ownerPage.getByRole('list', { name: 'Messages', exact: true });
		await expect(ownerList.getByText(newestMessage, { exact: true })).toBeVisible();
		await ownerPage.getByRole('link', { name: 'Older messages', exact: true }).click();
		await expect(ownerList.getByText(oldestMessage, { exact: true })).toBeVisible();
		await ownerPage.getByRole('link', { name: 'Latest messages', exact: true }).click();
		await expect(ownerList.getByText(newestMessage, { exact: true })).toBeVisible();
	} finally {
		await ownerContext.close();
	}
});

test('pasting an image attaches it to the post and removing it clears its description', async ({ page, identities, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Clipboard attachments require JavaScript.');
	await signIn(page, await identities.owner());
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const content = page.getByLabel('What’s happening?', { exact: true });
	const alt = page.getByLabel('Alt text', { exact: true });
	const preview = page.getByRole('img', { name: 'Selected media preview' });
	await expect(alt).toBeHidden();
	const marker = `Paste ${randomUUID()}`;
	await content.fill(marker);
	const paste = async () => {
		await content.evaluate((element, data) => {
			const clipboardData = new DataTransfer();
			clipboardData.items.add(new File([new Uint8Array(data)], 'clipboard.png', { type: 'image/png' }));
			clipboardData.setData('text/plain', 'Image source');
			element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
		}, [...SAMPLE_PNG]);
	};
	await paste();
	await expect(preview).toBeVisible();
	await alt.fill('Old description');
	await page.getByRole('button', { name: 'Remove attachment' }).click();
	await expect(preview).toBeHidden();
	await expect(alt).toBeHidden();
	await paste();
	await expect(alt).toHaveValue('');
	await expect(content).toHaveValue(marker);
	const description = `Pasted photo ${randomUUID()}`;
	await alt.fill(description);
	await page.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(page.getByRole('img', { name: description, exact: true })).toBeVisible();
});

for (const width of [1024, 2400]) {
	test(`a ${width}px photo over 2 MB is published as a bounded WebP`, async ({ page, identities, request, javaScriptEnabled }) => {
		await signIn(page, await identities.owner());
		const alt = `Blue rectangle ${randomUUID()}`;
		// Uncompressed pixels exercise both sides of the 5 MiB temporary R2 threshold.
		const buffer = await sharp({ create: { width, height: 900, channels: 3, background: 'blue' } })
			.png({ compressionLevel: 0 }).toBuffer();
		expect(buffer.length).toBeGreaterThan(2 * 1024 * 1024);
		await page.getByRole('link', { name: 'New post', exact: true }).click();
		await page.getByLabel('Photo or video', { exact: true }).setInputFiles({ name: 'blue.png', mimeType: 'image/png', buffer });
		if (javaScriptEnabled) {
			await expect(page.getByRole('status').filter({ hasText: 'will be compressed' })).toBeVisible();
		}
		await page.getByLabel('Alt text', { exact: true }).fill(alt);
		await page.getByRole('button', { name: 'Post', exact: true }).click();
		const photo = page.getByRole('img', { name: alt, exact: true });
		await expect(photo).toBeVisible({ timeout: 30000 });
		const response = await request.get(await photo.getAttribute('src') ?? '');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toBe('image/webp');
		const bytes = await response.body();
		expect(bytes.length).toBeLessThanOrEqual(2 * 1024 * 1024);
		const metadata = await sharp(bytes).metadata();
		expect(metadata.width).toBe(Math.min(width, 2048));
		await expect(photo).toHaveAttribute('width', String(metadata.width));
		await expect(photo).toHaveAttribute('height', String(metadata.height));
	});
}

test('photos above the Cloudflare input limit are rejected before uploading', async ({ page, identities, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Client-side pre-upload validation requires JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Oversized photo ${randomUUID()}`;
	const oversizedPng = Buffer.alloc(20 * 1024 * 1024 + 1024);
	SAMPLE_PNG.copy(oversizedPng, 0);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'too-big.png',
		mimeType: 'image/png',
		buffer: oversizedPng,
	});
	await expect(page.getByRole('alert')).toContainText('up to 20 MB');
	await page.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'New post', exact: true })).toBeVisible();
	await expect(page.getByLabel('What’s happening?', { exact: true })).toHaveValue(marker);
});

test('R2 video posts expose ETag caching and 304 Not Modified responses', async ({ page, request, identities, javaScriptEnabled }, testInfo) => {
	test.skip(!javaScriptEnabled || testInfo.project.name !== 'Desktop Chrome', 'Progress indicator and R2 ETag checks run on Desktop Chrome with JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `R2 ETag video ${randomUUID()}`;
	const videoBytes = Buffer.alloc(256 * 1024);
	SAMPLE_MP4.copy(videoBytes, 0);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'clip.mp4',
		mimeType: 'video/mp4',
		buffer: videoBytes,
	});
	await page.getByRole('button', { name: 'Post', exact: true }).click();

	const item = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: marker });
	await expect(item).toBeVisible();
	const videoSrc = await item.locator('video').getAttribute('src');
	expect(videoSrc).toContain('/apps/messages/media?id=');

	const fullResponse = await request.get(videoSrc ?? '');
	expect(fullResponse.status()).toBe(200);
	const { etag } = fullResponse.headers();
	expect(etag).toBeTruthy();

	const notModified = await request.get(videoSrc ?? '', { headers: { 'If-None-Match': etag ?? '' } });
	expect(notModified.status()).toBe(304);
});

test('an unconvertible video keeps the draft open for a successful retry', async ({ page, identities, javaScriptEnabled }) => {
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Large unconvertible ${randomUUID()}`;
	const oversizedMp4 = Buffer.alloc(10 * 1024 * 1024 + 512 * 1024);
	SAMPLE_MP4.copy(oversizedMp4, 0);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
	const content = dialog.getByLabel('What’s happening?', { exact: true });
	const media = dialog.getByLabel('Photo or video', { exact: true });
	const post = dialog.getByRole('button', { name: 'Post', exact: true });
	const close = dialog.getByRole('link', { name: 'Close composer' });
	const progress = dialog.getByRole('progressbar');
	await content.fill(marker);
	if (javaScriptEnabled) { await expect(dialog.getByLabel('Alt text')).toBeHidden(); }
	await media.setInputFiles({
		name: 'too-large-invalid.mp4',
		mimeType: 'video/mp4',
		buffer: oversizedMp4,
	});
	await dialog.getByLabel('Alt text').fill('A short clip');
	await post.click();
	if (javaScriptEnabled) {
		await expect(progress).toBeInViewport();
		await expect(progress).toHaveAccessibleName(/Uploading video|Converting video/);
		await expect(post).toBeDisabled();
		await expect(media).toBeDisabled();
		await expect(close).toBeDisabled();
		await page.keyboard.press('Escape');
	}

	await expect(dialog.getByRole('alert')).toContainText(/Could not convert this video|still over 10 MB/, { timeout: 60000 });
	await expect(progress).toBeHidden();
	await expect(post).toBeEnabled();
	await expect(close).toBeEnabled();
	await expect(media).toBeEnabled();
	await expect(content).toHaveValue(marker);
	await expect(dialog.getByLabel('Alt text')).toHaveValue('A short clip');
	if (javaScriptEnabled) { await expect(media).toHaveValue(/too-large-invalid\.mp4$/); }

	await media.setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: SAMPLE_MP4 });
	await post.click();
	const feed = page.getByRole('list', { name: 'All messages', exact: true });
	await expect(feed.getByText(marker, { exact: true })).toBeVisible();
});

/**
 * Build a synthetic MP4 with `moov/mvhd` placed after `mdat` at EOF so tests verify R2 range-based duration checks.
 * @param {number} totalBytes
 * @param {number} durationSeconds
 * @returns {Buffer}
 */
function buildMp4WithEofMoov(totalBytes, durationSeconds) {
	const mvhd = Buffer.alloc(108);
	mvhd.writeUInt32BE(mvhd.length, 0);
	mvhd.write('mvhd', 4, 'ascii');
	mvhd.writeUInt32BE(1000, 20);
	mvhd.writeUInt32BE(Math.round(durationSeconds * 1000), 24);

	const moov = Buffer.alloc(8 + mvhd.length);
	moov.writeUInt32BE(moov.length, 0);
	moov.write('moov', 4, 'ascii');
	mvhd.copy(moov, 8);

	const mdatSize = totalBytes - SAMPLE_MP4.length - moov.length;
	const mp4 = Buffer.alloc(totalBytes);
	SAMPLE_MP4.copy(mp4, 0);
	mp4.writeUInt32BE(mdatSize, SAMPLE_MP4.length);
	mp4.write('mdat', SAMPLE_MP4.length + 4, 'ascii');
	moov.copy(mp4, totalBytes - moov.length);
	return mp4;
}

test('an overlong video over 10 MiB is rejected with 422 instead of being truncated', async ({ page, identities, javaScriptEnabled, isMobile }) => {
	test.skip(isMobile, 'Large video duration validation runs on desktop with and without JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Overlong video ${randomUUID()}`;
	const overlongMp4 = buildMp4WithEofMoov(10 * 1024 * 1024 + 512 * 1024, 75);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'too-long.mp4',
		mimeType: 'video/mp4',
		buffer: overlongMp4,
	});
	await page.getByRole('button', { name: 'Post', exact: true }).click();
	if (javaScriptEnabled) {
		await expect(page.getByRole('progressbar')).toBeVisible();
	}

	await expect(page.getByRole('alert')).toContainText('75 seconds long', { timeout: 60000 });
	await expect(page.getByRole('alert')).toContainText('1 minute or shorter');
	await expect(page.getByRole('dialog', { name: 'New post', exact: true })).toBeVisible();
	await expect(page.getByLabel('What’s happening?', { exact: true })).toHaveValue(marker);
	await expect(page.getByRole('list', { name: 'All messages', exact: true }).getByText(marker)).toHaveCount(0);
});

test('post-file multipart failures after >=5 MiB uploads reject cleanly', async ({ page, identities, javaScriptEnabled }, testInfo) => {
	test.skip(!javaScriptEnabled || testInfo.project.name !== 'Desktop Chrome', 'Raw multipart failure checks run once on Desktop Chrome with JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const { origin } = new URL(page.url());
	const mediaPayload = Buffer.alloc(5 * 1024 * 1024 + 64 * 1024);
	SAMPLE_MP4.copy(mediaPayload, 0);

	// 1. Oversized text part (> 131_072 bytes) after completed >=5 MiB file part -> 413
	const boundary1 = `----oversize-${randomUUID()}`;
	const oversizedBody = Buffer.concat([
		Buffer.from(
			`--${boundary1}\r\n`
			+ 'Content-Disposition: form-data; name="mode"\r\n\r\n'
			+ 'post\r\n'
			+ `--${boundary1}\r\n`
			+ 'Content-Disposition: form-data; name="media"; filename="clip.mp4"\r\n'
			+ 'Content-Type: video/mp4\r\n\r\n',
		),
		mediaPayload,
		Buffer.from(
			`\r\n--${boundary1}\r\n`
			+ 'Content-Disposition: form-data; name="content"\r\n\r\n'
			+ `${'a'.repeat(140 * 1024)}\r\n`
			+ `--${boundary1}--\r\n`,
		),
	]);
	const oversizedResponse = await page.request.post('/apps/messages/', {
		headers: {
			Origin: origin,
			'Content-Type': `multipart/form-data; boundary=${boundary1}`,
		},
		data: oversizedBody,
	});
	expect(oversizedResponse.status()).toBe(413);
	expect(await oversizedResponse.text()).toContain('The upload was too large or unreadable.');

	// 2. Malformed boundary trailer after completed >=5 MiB file part -> 400
	const boundary2 = `----malformed-${randomUUID()}`;
	const malformedBody = Buffer.concat([
		Buffer.from(
			`--${boundary2}\r\n`
			+ 'Content-Disposition: form-data; name="mode"\r\n\r\n'
			+ 'post\r\n'
			+ `--${boundary2}\r\n`
			+ 'Content-Disposition: form-data; name="media"; filename="clip.mp4"\r\n'
			+ 'Content-Type: video/mp4\r\n\r\n',
		),
		mediaPayload,
		Buffer.from(`\r\n--${boundary2}XX\r\n`),
	]);
	const malformedResponse = await page.request.post('/apps/messages/', {
		headers: {
			Origin: origin,
			'Content-Type': `multipart/form-data; boundary=${boundary2}`,
		},
		data: malformedBody,
	});
	expect(malformedResponse.status()).toBe(400);
	expect(await malformedResponse.text()).toContain('The upload was too large or unreadable.');
});

test('YouTube video links render an inline click-to-play player in posts and conversations', async ({ page, browser, identities, javaScriptEnabled }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();
	const postMarker = `YouTube post ${randomUUID()}`;
	const postUrl = 'https://youtu.be/jNQXAC9IVRw?t=5';
	const channelUrl = 'https://www.youtube.com/@YouTube';
	const replyMarker = `YouTube short ${randomUUID()}`;
	const shortUrl = 'https://www.youtube.com/shorts/jNQXAC9IVRw';

	await signIn(page, owner);
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(`${postMarker} ${postUrl} ${channelUrl}`);
	await page.getByRole('button', { name: 'Post', exact: true }).click();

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
		await visitorPage.getByLabel('Message', { exact: true }).fill(`${replyMarker} ${shortUrl}`);
		await visitorPage.getByRole('button', { name: 'Send', exact: true }).click();
		const threadItem = visitorPage.getByRole('list', { name: 'Messages', exact: true }).getByRole('listitem').filter({ hasText: replyMarker });
		await expect(threadItem).toBeVisible();
		await expect(threadItem.locator('youtube-embed')).toHaveCount(1);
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
