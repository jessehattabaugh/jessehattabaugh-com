import { randomUUID } from 'node:crypto';
import { test, expect, signIn, emailSignIn, confirmationLink } from '../shared/auth.js';
import { previewDatabase } from '../shared/database.js';
import { expireVerification } from '../shared/fixtures.js';
import { paths } from '../../shared/routes.js';
import { createUser } from '../../server/data/accounts.js';
import { createEmailVerification } from '../../server/data/email-verification.js';
import { createEmailCode, emailCodeToken } from '../../server/auth/email-code.js';

/** @param {{name: string, email: string}} visitor */
async function pendingSignIn(visitor) {
	const db = await previewDatabase();
	const userId = randomUUID();
	const code = createEmailCode();
	const id = await emailCodeToken(code);
	if (!id) { throw new Error('Expected a valid email code'); }
	await createUser(db, { id: userId, displayName: visitor.name, email: visitor.email });
	await createEmailVerification(db, {
		id, userId, email: visitor.email, purpose: 'login', payload: JSON.stringify({ returnTo: paths.rainbow }),
	});
	return { id, code, link: `${paths.verify}?token=${id}` };
}

test('a code signs in the chosen browser and invalidates the link in another browser', async ({ page, browser, identities }, testInfo) => {
	const visitor = identities.create();
	const { code, link } = await pendingSignIn(visitor);
	const other = await browser.newContext({ ...testInfo.project.use });
	try {
		const mail = await other.newPage();
		await mail.goto(link);
		await expect(mail.getByRole('button', { name: 'Confirm email' })).toBeVisible();
		await page.goto(paths.login);
		await page.getByRole('link', { name: 'I already have a code' }).click();
		const input = page.getByRole('textbox', { name: 'Email code' });
		const submit = page.getByRole('button', { name: 'Use code' });
		const wrong = (code.startsWith('A') ? 'B' : 'A') + code.slice(1);
		await input.fill(wrong);
		await submit.click();
		await expect(page.getByRole('alert')).toContainText('That code is invalid');
		await expect(input).toHaveValue(wrong);
		await input.fill(` ${code.toLowerCase().replaceAll('-', ' ')} `);
		await submit.click();
		await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
		await expect(page.getByText(`Signed in as ${visitor.name}.`, { exact: true })).toBeVisible();
		await mail.getByRole('button', { name: 'Confirm email' }).click();
		await expect(mail.getByRole('alert')).toContainText('expired or is invalid');
		await mail.goto(`${paths.login}?checkEmail=1`);
		await mail.getByRole('textbox', { name: 'Email code' }).fill(code);
		await mail.getByRole('button', { name: 'Use code' }).click();
		await expect(mail.getByRole('alert')).toContainText('already used');
		await mail.goto(paths.rainbow);
		await expect(mail.getByText('Signed out', { exact: true })).toBeVisible();
	} finally { await other.close(); }
});

test('an expired code or a code whose link was confirmed cannot sign in', async ({ page, identities }) => {
	const expired = await pendingSignIn(identities.create());
	await expireVerification(await previewDatabase(), expired.id);
	const used = await pendingSignIn(identities.create());
	await page.goto(used.link);
	await page.getByRole('button', { name: 'Confirm email' }).click();
	await page.getByRole('button', { name: 'Sign out', exact: true }).click();
	/** @param {string} code */
	async function expectRejected(code) {
		await page.goto(`${paths.login}?checkEmail=1`);
		await page.getByRole('textbox', { name: 'Email code' }).fill(code);
		await page.getByRole('button', { name: 'Use code' }).click();
		await expect(page.getByRole('alert')).toContainText('invalid, expired or already used');
		await page.goto(paths.rainbow);
		await expect(page.getByText('Signed out', { exact: true })).toBeVisible();
	}
	await expectRejected(expired.code);
	await expectRejected(used.code);
});

test.describe('real email delivery and verification', () => {
	test.skip(process.env.E2E_EMAIL_FLOW !== '1', 'Opt in with E2E_EMAIL_FLOW=1 and a controlled E2E_EMAIL_DOMAIN; this suite sends real email.');

	test('root email sign-in returns to the app that requested authentication', async ({ page, identities }) => {
		const visitor = identities.create();
		await page.goto(paths.rainbow);
		await page.getByRole('navigation', { name: 'Site account' }).getByRole('link', { name: 'Sign in', exact: true }).click();
		await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toBeVisible();
		await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
		await page.getByLabel('Email', { exact: true }).fill(visitor.email);
		await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
		await page.getByLabel('Name', { exact: true }).fill(visitor.name);
		await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
		await expect(page.getByLabel('Email code')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Email me a sign-in code', exact: true })).toHaveCount(0);
		await page.goto(await confirmationLink(page, visitor.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
		await expect(page.getByText(`Signed in as ${visitor.name}.`, { exact: true })).toBeVisible();
	});

	test('a visitor verifies their email, sends messages, and signs out', async ({ page, identities }) => {
		const identity = identities.create();
		await page.goto(paths.login);
		await page.getByLabel('Email', { exact: true }).fill(identity.email);
		await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
		await page.getByLabel('Name', { exact: true }).fill(identity.name);
		await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
		const confirmation = await confirmationLink(page, identity.email);
		await page.goto(confirmation);
		// Loading an email link does not consume it (mail scanners can visit safely).
		await page.reload();
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		const first = `First message ${randomUUID()} <script>alert(1)</script>`;
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		await page.getByLabel('Message', { exact: true }).fill(first);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByText(first, { exact: true })).toBeVisible();
		const second = `Second message ${randomUUID()}`;
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		await page.getByLabel('Message', { exact: true }).fill(second);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByText(second, { exact: true })).toBeVisible();
		await page.reload();
		await expect(page.getByText(first, { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await expect(page.getByRole('link', { name: 'Sign in to your conversation' })).toBeVisible();
		await page.goto(confirmation);
		await expect(page.getByRole('alert')).toContainText('expired or is invalid');
	});

	test('email sign-in recovers the same conversation on another browser', async ({ page, browser, identities }, testInfo) => {
		const identity = identities.create();
		await emailSignIn(page, identity);
		const message = `Cross-device message ${randomUUID()}`;
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		await page.getByLabel('Message', { exact: true }).fill(message);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		const context = await browser.newContext({ ...testInfo.project.use });
		try {
			const other = await context.newPage();
			await emailSignIn(other, identity);
			await other.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
			await expect(other.getByText(message, { exact: true })).toBeVisible();
		} finally { await context.close(); }
	});

	test('an expired confirmation link cannot sign in', async ({ page, identities }) => {
		const identity = identities.create();
		await page.goto(paths.login);
		await page.getByLabel('Email', { exact: true }).fill(identity.email);
		await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
		await page.getByLabel('Name', { exact: true }).fill(identity.name);
		await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
		const link = await confirmationLink(page, identity.email);
		await expireVerification(await previewDatabase(), new URL(link).searchParams.get('token') ?? '');
		await page.goto(paths.login);
		await page.getByLabel('Email', { exact: true }).fill(identity.email);
		await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
		const response = await page.goto(link);
		expect(response?.status()).toBe(400);
		await expect(page.getByRole('alert')).toContainText('expired or is invalid');
		await page.goto(paths.messages);
		await expect(page.getByRole('link', { name: 'Sign in to your conversation' })).toBeVisible();
	});

	test('a confirmed recovery email keeps message history on the same account', async ({ page, identities }) => {
		const identity = identities.create();
		const recovery = identities.create();
		await signIn(page, identity);
		const message = `History retained ${randomUUID()}`;
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		await page.getByLabel('Message', { exact: true }).fill(message);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		await page.getByText('Recovery email', { exact: true }).first().click();
		await page.getByRole('textbox', { name: 'Recovery email', exact: true }).fill(recovery.email);
		await page.getByRole('button', { name: 'Confirm recovery email', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email to confirm your request.' })).toBeVisible();
		await page.goto(await confirmationLink(page, recovery.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await signIn(page, { ...identity, email: recovery.email });
		await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
	});

	test('passkey signup requires email verification before sending messages, then signs in directly', async ({ page, context, identities, javaScriptEnabled }) => {
		test.skip(!javaScriptEnabled, 'WebAuthn requires JavaScript.');
		const cdp = await context.newCDPSession(page);
		await cdp.send('WebAuthn.enable');
		await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
		const identity = identities.create();
		await page.goto(paths.login);
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByText(/No valid passkey was found/)).toBeVisible();
		await page.getByLabel('Email', { exact: true }).fill(identity.email);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await page.getByLabel('Name', { exact: true }).fill(identity.name);
		await page.getByRole('button', { name: 'Create passkey', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
		// Before confirming email, the passkey is not yet usable to sign in.
		await page.goto(paths.login);
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByText(/No valid passkey was found/)).toBeVisible();
		// Confirm the email sign-in link to verify the account and attach the passkey.
		await page.goto(await confirmationLink(page, identity.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		const message = `Verified passkey message ${randomUUID()}`;
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		await page.getByLabel('Message', { exact: true }).fill(message);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		// Subsequent sign-in uses the passkey directly without an email link.
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await page.goto(paths.login);
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
		await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
	});

	test('an existing email account can later create a passkey and associate it after confirming the email link', async ({ page, context, identities, javaScriptEnabled }) => {
		test.skip(!javaScriptEnabled, 'WebAuthn requires JavaScript.');
		const cdp = await context.newCDPSession(page);
		await cdp.send('WebAuthn.enable');
		await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
		const identity = identities.create();
		await emailSignIn(page, identity);
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await page.goto(paths.login);
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByText(/No valid passkey was found/)).toBeVisible();
		await page.getByLabel('Email', { exact: true }).fill(identity.email);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
		await page.getByRole('button', { name: 'Create passkey', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
		await page.goto(await confirmationLink(page, identity.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await expect(page.getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await page.goto(paths.login);
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
	});
});
