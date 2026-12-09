import { randomUUID } from 'node:crypto';
import { paths } from '../../shared/routes.js';
import { test, expect, signIn, emailSignIn, confirmationLink, submitPendingMessage, verifyOwnerMessageFlow, verifyRetryableMessageFailure } from '../shared/messages.js';
import { previewDatabase } from '../shared/database.js';
import { expireVerification } from '../shared/fixtures.js';

test.describe('real email delivery and verification', () => {
	test.skip(process.env.E2E_EMAIL_FLOW !== '1', 'Opt in with E2E_EMAIL_FLOW=1 and a controlled E2E_EMAIL_DOMAIN; this suite sends real email.');

	test('the owner sees a submitted message as unverified, then verified after email confirmation', async ({ page, browser, identities }, testInfo) => {
		const visitor = identities.create();
		const owner = await identities.owner();
		const message = `Pending message ${randomUUID()}`;
		const link = await submitPendingMessage(page, visitor, message);
		await verifyOwnerMessageFlow({ page, browser, projectUse: testInfo.project.use, visitor, owner, message, link });
	});

	test('anonymous use of a verified email never signs in or automatically verifies the message', async ({ page, browser, identities }, testInfo) => {
		const visitor = identities.create();
		await emailSignIn(page, visitor);
		const guestContext = await browser.newContext({ ...testInfo.project.use });
		try {
			const guest = await guestContext.newPage();
			const message = `Unproven sender ${randomUUID()}`;
			await guest.goto('/apps/messages/');
			await guest.getByLabel('Name', { exact: true }).fill('Unproven sender');
			await guest.getByLabel('Email', { exact: true }).fill(visitor.email);
			await guest.getByLabel('Message', { exact: true }).fill(message);
			await guest.getByRole('button', { name: 'Send', exact: true }).click();
			await expect(guest.getByRole('status').filter({ hasText: 'submitted unverified' })).toBeVisible();
			await expect(guest.getByRole('heading', { name: 'Message history', exact: true })).toHaveCount(0);
			// A separate login is proof of identity, not approval of this submission.
			await emailSignIn(page, visitor);
			await expect(page.getByRole('listitem').filter({ hasText: message }).getByText('Unverified', { exact: true })).toBeVisible();
		} finally { await guestContext.close(); }
	});

	test('root email sign-in returns to the app that requested authentication', async ({ page, identities }) => {
		const visitor = identities.create();
		await page.goto('/apps/rainbow-hour/');
		await page.getByRole('navigation', { name: 'Site account' }).getByRole('link', { name: 'Sign in', exact: true }).click();
		await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
		await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
		await page.getByLabel('Email', { exact: true }).fill(visitor.email);
		await page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click();
		await page.getByLabel('Name', { exact: true }).fill(visitor.name);
		await page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Email me a sign-in link', exact: true })).toHaveCount(0);
		await page.goto(await confirmationLink(page, visitor.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
		await expect(page.getByText(`Signed in as ${visitor.name}.`, { exact: true })).toBeVisible();
	});

	test('an unverified message survives a verification failure and its confirmation can be retried', async ({ page, identities }) => {
		const identity = identities.create();
		const message = randomUUID();
		const link = await submitPendingMessage(page, identity, message);
		await verifyRetryableMessageFailure({ page, identity, message, link });
	});

	test('a guest confirms their email, reads history, sends another message, and signs out', async ({ page, identities }) => {
		const identity = identities.create();
		const first = `First message ${randomUUID()} <script>alert(1)</script>`;
		const confirmation = await submitPendingMessage(page, identity, first);
		await page.goto(confirmation);
		// Loading an email link does not consume it (mail scanners can visit safely).
		await page.reload();
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await expect(page.getByText(first, { exact: true })).toBeVisible();
		const second = `Second message ${randomUUID()}`;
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
		await page.getByLabel('Message', { exact: true }).fill(message);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		const context = await browser.newContext({ ...testInfo.project.use });
		try {
			const other = await context.newPage();
			await emailSignIn(other, identity);
			await expect(other.getByText(message, { exact: true })).toBeVisible();
		} finally { await context.close(); }
	});

	test('an expired confirmation link cannot sign in or verify a submitted message', async ({ page, identities }) => {
		const identity = identities.create();
		const link = await submitPendingMessage(page, identity, `Expired draft ${randomUUID()}`);
		await expireVerification(await previewDatabase(), new URL(link).searchParams.get('token') ?? '');
		// A new email request performs expired-proof maintenance. A submitted
		// message still cannot be verified after that cleanup, in JS/no-JS browsers.
		await page.goto('/login');
		await page.getByLabel('Email', { exact: true }).fill(identity.email);
		await page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
		const response = await page.goto(link);
		expect(response?.status()).toBe(400);
		await expect(page.getByRole('alert')).toContainText('expired or is invalid');
		await page.goto('/apps/messages/');
		await expect(page.getByRole('link', { name: 'Sign in to your conversation' })).toBeVisible();
	});

	test('a confirmed recovery email keeps message history on the same account', async ({ page, identities }) => {
		const identity = identities.create();
		const recovery = identities.create();
		await signIn(page, identity);
		const message = `History retained ${randomUUID()}`;
		await page.getByLabel('Message', { exact: true }).fill(message);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		await page.getByText('Recovery email', { exact: true }).first().click();
		await page.getByRole('textbox', { name: 'Recovery email', exact: true }).fill(recovery.email);
		await page.getByRole('button', { name: 'Confirm recovery email', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Your message has been submitted unverified' })).toBeVisible();
		await page.goto(await confirmationLink(page, recovery.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await signIn(page, { ...identity, email: recovery.email });
		await expect(page.getByText(message, { exact: true })).toBeVisible();
	});

	test('email sign-in from Lightsfinder returns to the app', async ({ page, identities }) => {
		const identity = identities.create();
		await page.goto(`${paths.lightsfinder}?view=share`);
		await page.getByRole('link', { name: 'Sign in to share lights' }).click();
		await page.getByLabel('Email', { exact: true }).fill(identity.email);
		await page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click();
		await page.getByLabel('Name', { exact: true }).fill(identity.name);
		await page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
		await page.goto(await confirmationLink(page, identity.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Lightsfinder', exact: true })).toBeVisible();
		await expect(page.getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
	});

	test('passkey signup requires email verification before sending messages, then signs in directly', async ({ page, context, identities, javaScriptEnabled }) => {
		test.skip(!javaScriptEnabled, 'WebAuthn requires JavaScript.');
		const cdp = await context.newCDPSession(page);
		await cdp.send('WebAuthn.enable');
		await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
		const identity = identities.create();
		await page.goto('/login');
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByText(/No valid passkey was found/)).toBeVisible();
		await page.getByLabel('Email', { exact: true }).fill(identity.email);
		await page.getByRole('button', { name: 'Continue', exact: true }).click();
		await page.getByLabel('Name', { exact: true }).fill(identity.name);
		await page.getByRole('button', { name: 'Create passkey', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
		// Before confirming email, the passkey is not yet usable to sign in.
		await page.goto('/login');
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByText(/No valid passkey was found/)).toBeVisible();
		// Confirm the email sign-in link to verify the account and attach the passkey.
		await page.goto(await confirmationLink(page, identity.email));
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		const message = `Verified passkey message ${randomUUID()}`;
		await page.getByLabel('Message', { exact: true }).fill(message);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		// Subsequent sign-in uses the passkey directly without an email link.
		await page.getByRole('button', { name: 'Sign out', exact: true }).click();
		await page.goto('/login');
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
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
		await page.goto('/login');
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
		await page.goto('/login');
		await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
		await expect(page.getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
	});
});
