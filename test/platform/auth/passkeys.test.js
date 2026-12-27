import { test, expect, signOutOfJessages, openAccount, signIn, confirmationLink } from '../../shared/auth.js';
import { paths } from '../../../shared/routes.js';

test('passkey sign-in without a valid passkey asks for email, then name only for new accounts', { tag: '@once' }, async ({ page, context, request, baseURL, identities }) => {
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });

	const unknown = identities.create();
	await page.goto(paths.login);
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByText(/No valid passkey was found/)).toBeVisible();
	await page.getByLabel('Email', { exact: true }).fill(unknown.email);
	await page.getByRole('button', { name: 'Continue', exact: true }).click();
	await expect(page.getByLabel('Name', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Create passkey', exact: true })).toBeVisible();

	const existing = identities.create();
	const loginUrl = new URL(paths.login, baseURL);
	const seedExisting = await request.post(loginUrl.href, {
		headers: { Origin: loginUrl.origin },
		form: { email: existing.email, name: existing.name },
		maxRedirects: 0,
	});
	expect(seedExisting.status()).toBe(303);
	await page.goto(paths.login);
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByText(/No valid passkey was found/)).toBeVisible();
	await page.getByLabel('Email', { exact: true }).fill(existing.email);
	await page.getByRole('button', { name: 'Continue', exact: true }).click();
	await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Create passkey', exact: true })).toBeVisible();
});

test('a pending passkey is unusable until its own email link is confirmed, and an unrelated login does not attach it', { tag: '@once' }, async ({ page, context, identities }) => {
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
	const passkeyLink = await confirmationLink(page, identity.email, 'passkey-link');

	// Before confirmation, the passkey cannot sign in.
	await page.goto(paths.login);
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByText(/No valid passkey was found/)).toBeVisible();

	// If the real owner confirms a separate email sign-in link, the pending passkey stays unattached.
	await signIn(page, identity);
	await signOutOfJessages(page);
	await page.goto(paths.login);
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByText(/No valid passkey was found/)).toBeVisible();

	// Confirming the passkey-link email itself attaches the passkey so it can sign in directly.
	await page.goto(passkeyLink);
	await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
	await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
	await signOutOfJessages(page);
	await page.goto(paths.login);
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
});

test('passkeys provide an optional alternative to email sign-in', { tag: '@js' }, async ({ page, context, identities }) => {
	const cdp = await context.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
	const identity = identities.create();
	await signIn(page, identity);
	// Sign out exists before enrollment; wait for the completed enrollment's
	// navigation rather than allowing logout to interrupt the credential request.
	await openAccount(page);
	await Promise.all([
		page.waitForEvent('load'),
		page.getByRole('button', { name: 'Add a passkey', exact: true }).click(),
	]);
	await signOutOfJessages(page);
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('navigation', { name: 'Site account' }).getByRole('button', { name: 'Account menu for signed-out visitor', exact: true }).click();
	await page.getByRole('navigation', { name: 'Site account' }).getByRole('link', { name: 'Sign in', exact: true }).click();
	await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
	await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
});
