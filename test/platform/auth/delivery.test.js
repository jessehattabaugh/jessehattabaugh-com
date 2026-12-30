import { randomUUID } from 'node:crypto';
import { test, expect, signOutOfJessages, signIn, emailSignIn, confirmationLink, openAccount } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';
import { expireVerification } from '../../shared/fixtures.js';
import { paths } from '../../../shared/routes.js';

test.describe('real email delivery and verification', () => {
	test.skip(process.env.E2E_EMAIL_FLOW !== '1', 'Opt in with E2E_EMAIL_FLOW=1 and a controlled E2E_EMAIL_DOMAIN; this suite sends real email.');

	test('root email sign-in returns to the app that requested authentication', async ({ page, identities }) => {
		const visitor = identities.deliverable();
		await page.goto(paths.rainbow);
		await page.getByRole('navigation', { name: 'Site account' }).getByRole('button', { name: 'Account menu for signed-out visitor', exact: true }).click();
		await page.getByRole('navigation', { name: 'Site account' }).getByRole('link', { name: 'Sign in', exact: true }).click();
		await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toBeVisible();
		await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
		await page.getByLabel('Email', { exact: true }).fill(visitor.email);
		await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
		await page.getByLabel('Name', { exact: true }).fill(visitor.name);
		await page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
		await expect(page.getByRole('group', { name: 'Email code' })).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'Digit 1 of 6' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Email me a sign-in code', exact: true })).toHaveCount(0);
		await page.goto(await confirmationLink(page, visitor.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: `Account menu for ${visitor.name}`, exact: true })).toBeVisible();
	});

	test('a visitor verifies their email, sends messages, and signs out', async ({ page, identities }) => {
		const identity = identities.deliverable();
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
		const firstDialog = page.getByRole('dialog', { name: 'New message', exact: true });
		await firstDialog.getByLabel('Send a message to Jesse', { exact: true }).fill(first);
		await firstDialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		await expect(page.getByText(first, { exact: true })).toBeVisible();
		const second = `Second message ${randomUUID()}`;
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		const secondDialog = page.getByRole('dialog', { name: 'New message', exact: true });
		await secondDialog.getByLabel('Send a message to Jesse', { exact: true }).fill(second);
		await secondDialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		await expect(page.getByText(second, { exact: true })).toBeVisible();
		await page.reload();
		await expect(page.getByText(first, { exact: true })).toBeVisible();
		await signOutOfJessages(page);
		await expect(page.getByRole('link', { name: 'Create an account or sign in', exact: true })).toBeVisible();
		await page.goto(confirmation);
		await expect(page.getByRole('alert')).toContainText('expired or is invalid');
	});

	test('email sign-in recovers the same conversation on another browser', async ({ page, browser, identities }, testInfo) => {
		const identity = identities.deliverable();
		await emailSignIn(page, identity);
		const message = `Cross-device message ${randomUUID()}`;
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'New message', exact: true });
		await dialog.getByLabel('Send a message to Jesse', { exact: true }).fill(message);
		await dialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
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
		const identity = identities.deliverable();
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
		await expect(page.getByRole('link', { name: 'Create an account or sign in', exact: true })).toBeVisible();
	});

	test('a confirmed recovery email keeps message history on the same account', async ({ page, identities }) => {
		const identity = identities.create();
		const recovery = identities.deliverable();
		await signIn(page, identity);
		const message = `History retained ${randomUUID()}`;
		await page.getByRole('link', { name: 'New message', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'New message', exact: true });
		await dialog.getByLabel('Send a message to Jesse', { exact: true }).fill(message);
		await dialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		await openAccount(page);
		await page.getByText('Recovery email', { exact: true }).first().click();
		await page.getByRole('textbox', { name: 'Recovery email', exact: true }).fill(recovery.email);
		await page.getByRole('button', { name: 'Confirm recovery email', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email to confirm your request.' })).toBeVisible();
		await page.goto(await confirmationLink(page, recovery.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await signOutOfJessages(page);
		await signIn(page, { ...identity, email: recovery.email });
		await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
	});

	test('passkey signup requires email verification before sending messages, then signs in directly', { tag: '@js' }, async ({ page, context, identities }) => {
		const cdp = await context.newCDPSession(page);
		await cdp.send('WebAuthn.enable');
		await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
		const identity = identities.deliverable();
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
		const dialog = page.getByRole('dialog', { name: 'New message', exact: true });
		await dialog.getByLabel('Send a message to Jesse', { exact: true }).fill(message);
		await dialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		// Subsequent sign-in uses the passkey directly without an email link.
		await signOutOfJessages(page);
		await page.goto(paths.login);
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
		await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
	});

	test('an existing email account can later create a passkey and associate it after confirming the email link', { tag: '@js' }, async ({ page, context, identities }) => {
		const cdp = await context.newCDPSession(page);
		await cdp.send('WebAuthn.enable');
		await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
		const identity = identities.deliverable();
		await emailSignIn(page, identity);
		await signOutOfJessages(page);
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
		await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
		await signOutOfJessages(page);
		await page.goto(paths.login);
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
	});
});
