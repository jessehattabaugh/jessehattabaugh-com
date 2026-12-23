import { paths, routes } from '../../../shared/routes.js';
import { randomUUID } from 'node:crypto';
import { test, expect, signOutOfJessages, openAccount, signIn } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';
import { createUser, getUserByEmailAny } from '../../../server/data/accounts.js';
import { createEmailVerification } from '../../../server/data/email-verification.js';

test('invalid owner setup tokens can be corrected on Your account', { tag: '@desktop' }, async ({ page, identities }) => {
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

test('signed account status follows the visitor between apps and clears on sign-out', { tag: '@desktop' }, async ({ page, identities }) => {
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

test('signed-out app and About pages link to home and preserve the account return destination', async ({ page }) => {
	await page.goto(paths.rainbow);
	const account = page.getByRole('navigation', { name: 'Site account', exact: true });
	await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toHaveCount(0);
	await expect(account.getByText('Signed out', { exact: true })).toBeVisible();
	await expect(account.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	await account.getByRole('link', { name: 'Jesse Hattabaugh home', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: routes.home.heading, exact: true })).toBeVisible();
	await page.goto(paths.rainbowDocs);
	await expect(account.getByRole('link', { name: 'Jesse Hattabaugh home', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: /^Open / })).toHaveAttribute('href', paths.rainbow);
	await account.getByRole('link', { name: 'Your account' }).click();
	await expect(page).toHaveURL(`${paths.login}?returnTo=${encodeURIComponent(paths.rainbow)}`);
});
