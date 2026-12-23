import { test as base, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { previewDatabase } from './database.js';
import { pendingVerification, deleteFixtureUser } from './fixtures.js';
import { createUser, getOrCreateUserByEmail, markEmailVerified } from '../../server/data/accounts.js';
import { createEmailVerification } from '../../server/data/email-verification.js';
import { paths } from '../../shared/routes.js';

/** @typedef {{ create(): { name: string, email: string }, owner(): Promise<{ name: string, email: string }> }} IdentityFactory */

/**
 * Routine tests seed account/proof records in isolated preview D1. Only the
 * opt-in email suite sends through the real binding; it reads tokens from D1
 * and validates binding acceptance and confirmation, not inbox deliverability.
 * @type {import('@playwright/test').TestType<import('@playwright/test').PlaywrightTestArgs & import('@playwright/test').PlaywrightTestOptions & { identities: IdentityFactory }, import('@playwright/test').PlaywrightWorkerArgs & import('@playwright/test').PlaywrightWorkerOptions>}
 */
export const test = /** @type {any} */ (base).extend({
	// Playwright discovers fixture dependencies from a destructured parameter.
	// eslint-disable-next-line no-empty-pattern
	identities: async ({}, /** @type {(value: IdentityFactory) => Promise<void>} */ use) => {
		/** @type {string[]} */
		const emails = [];
		const domain = process.env.E2E_EMAIL_DOMAIN || 'example.invalid';
		if (process.env.E2E_EMAIL_FLOW === '1' && !process.env.E2E_EMAIL_DOMAIN) { throw new Error('Email delivery tests require E2E_EMAIL_DOMAIN set to a controlled catch-all mailbox domain.'); }
		try { await use({
			create() {
				const email = `e2e-${randomUUID()}@${domain}`;
				emails.push(email);
				return { name: `Visitor ${randomUUID()}`, email };
			},
			async owner() {
				const email = `e2e-${randomUUID()}@${domain}`;
				emails.push(email);
				const identity = { name: `Owner ${randomUUID()}`, email };
				const db = await previewDatabase();
				const id = randomUUID();
				await createUser(db, { id, displayName: identity.name, email, isOwner: true });
				await markEmailVerified(db, id);
				return identity;
			},
		}); } finally {
			if (emails.length > 0) {
				const db = await previewDatabase();
				await Promise.all(
					emails.map((email) => {
						return deleteFixtureUser(db, email);
					}),
				);
			}
		}
	},
});
export { expect };

/** @param {import('@playwright/test').Page} page */
export async function signOutOfJessages(page) {
	await page.getByRole('button', { name: /^Account menu for / }).click();
	await page.getByRole('button', { name: 'Sign out', exact: true }).click();
}

/** @param {import('@playwright/test').Page} page @param {string} email */
export async function confirmationLink(page, email) {
	const db = await previewDatabase();
	/** @type {{ id: string } | null | undefined} */
	let token;
	await expect.poll(async () => {
		token = await pendingVerification(db, email);
		return !!token;
	}, { timeout: 15000 }).toBe(true);
	if (!token) { throw new Error('Expected verification token'); }
	const link = new URL(paths.verify, page.url());
	link.searchParams.set('token', token.id);
	return link.toString();
}

/** @param {import('@playwright/test').Page} page @param {{ name: string, email: string }} identity */
export async function emailSignIn(page, identity) {
	if (process.env.E2E_EMAIL_FLOW !== '1') { throw new Error('Real email delivery requires E2E_EMAIL_FLOW=1.'); }
	await page.goto(paths.login);
	await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
	await page.getByLabel('Email', { exact: true }).fill(identity.email);
	const [firstResponse] = await Promise.all([
		page.waitForResponse((response) => { return new URL(response.url()).pathname === paths.login && response.request().method() === 'POST'; }),
		page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click(),
	]);
	if (firstResponse.status() >= 400) {
		throw new Error(`Email sign-in failed: HTTP ${firstResponse.status()}, service code ${firstResponse.headers()['x-preview-service-error'] ?? 'unavailable'}.`);
	}
	const nameInput = page.getByLabel('Name', { exact: true });
	if (await nameInput.isVisible()) {
		await nameInput.fill(identity.name);
		const [secondResponse] = await Promise.all([
			page.waitForResponse((response) => { return new URL(response.url()).pathname === paths.login && response.request().method() === 'POST'; }),
			page.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click(),
		]);
		if (secondResponse.status() >= 400) {
			throw new Error(`Email sign-in failed: HTTP ${secondResponse.status()}, service code ${secondResponse.headers()['x-preview-service-error'] ?? 'unavailable'}.`);
		}
	}
	await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Email me a sign-in code', exact: true })).toHaveCount(0);
	await page.goto(await confirmationLink(page, identity.email));
	await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
	await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
	await page.waitForLoadState('load');
}

/** Exchange a real preview proof for the Worker's cookie in this browser context.
 * Only the auth suite needs to open and submit the confirmation page.
 * @param {import('@playwright/test').Page} page
 * @param {{name: string, email: string}} identity
 */
export async function authenticate(page, identity) {
	const db = await previewDatabase();
	const user = await getOrCreateUserByEmail(db, { displayName: identity.name, email: identity.email });
	const token = randomUUID();
	await createEmailVerification(db, { id: token, userId: user.id, email: identity.email, purpose: 'login' });
	const url = new URL(paths.verify, process.env.PREVIEW_URL);
	const response = await page.request.post(url.href, {
		headers: { Origin: url.origin },
		form: { token },
		maxRedirects: 0,
	});
	expect(response.status(), 'Preview sign-in must accept the fresh proof').toBe(303);
	expect(response.headers().location).toBe(paths.messages);
}

/** @param {import('@playwright/test').Page} page @param {{name: string, email: string}} identity */
export async function signIn(page, identity) {
	await authenticate(page, identity);
	await page.goto(new URL(paths.messages, process.env.PREVIEW_URL).href, { waitUntil: 'domcontentloaded' });
	await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
}

/** @param {import('@playwright/test').Page} page */
export async function openAccount(page) {
	await page.getByRole('button', { name: /^Account menu for / }).click();
	await page.getByRole('navigation', { name: 'Site account' }).getByRole('link', { name: 'Your account', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Your account', exact: true })).toBeVisible();
}
