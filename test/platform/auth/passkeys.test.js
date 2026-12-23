import { randomUUID } from 'node:crypto';
import { test, expect, signOutOfJessages, openAccount, signIn } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';
import { createEmailVerification } from '../../../server/data/email-verification.js';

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
