import { test as base, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { previewDatabase } from './database.js';
import { pendingVerification, deleteFixtureUser, failFixtureMessage } from './fixtures.js';
import { createUser, getUserByEmailAny, markEmailVerified } from '../../server/data/accounts.js';
import { getOrCreateConversation, createMessage } from '../../server/apps/messages/data.js';
import { createEmailVerification } from '../../server/data/email-verification.js';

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
			const db = await previewDatabase();
			await Promise.all(
				emails.map((email) => {
					return deleteFixtureUser(db, email);
				}),
			);
		}
	},
});
export { expect };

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
	const link = new URL('/verify', page.url());
	link.searchParams.set('token', token.id);
	return link.toString();
}

/** @param {import('@playwright/test').Page} page @param {{ name: string, email: string }} identity */
export async function emailSignIn(page, identity) {
	if (process.env.E2E_EMAIL_FLOW !== '1') { throw new Error('Real email delivery requires E2E_EMAIL_FLOW=1.'); }
	await page.goto('/login');
	await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
	await page.getByLabel('Email', { exact: true }).fill(identity.email);
	const [firstResponse] = await Promise.all([
		page.waitForResponse((response) => { return new URL(response.url()).pathname === '/login' && response.request().method() === 'POST'; }),
		page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click(),
	]);
	if (firstResponse.status() >= 400) {
		throw new Error(`Email sign-in failed: HTTP ${firstResponse.status()}, service code ${firstResponse.headers()['x-preview-service-error'] ?? 'unavailable'}.`);
	}
	const nameInput = page.getByLabel('Name', { exact: true });
	if (await nameInput.isVisible()) {
		await nameInput.fill(identity.name);
		const [secondResponse] = await Promise.all([
			page.waitForResponse((response) => { return new URL(response.url()).pathname === '/login' && response.request().method() === 'POST'; }),
			page.getByRole('button', { name: 'Email me a sign-in link', exact: true }).click(),
		]);
		if (secondResponse.status() >= 400) {
			throw new Error(`Email sign-in failed: HTTP ${secondResponse.status()}, service code ${secondResponse.headers()['x-preview-service-error'] ?? 'unavailable'}.`);
		}
	}
	await expect(page.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Email me a sign-in link', exact: true })).toHaveCount(0);
	await page.goto(await confirmationLink(page, identity.email));
	await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
	await expect(page.getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
	await page.waitForLoadState('load');
}

/** Routine tests seed a real D1 proof and confirm it through the root form.
 * The deployed Worker issues the signed session; no email is sent.
 * @param {import('@playwright/test').Page} page
 * @param {{name: string, email: string}} identity
 */
export async function signIn(page, identity) {
	const db = await previewDatabase();
	let user = await getUserByEmailAny(db, identity.email);
	if (!user) {
		await createUser(db, { id: randomUUID(), displayName: identity.name, email: identity.email });
		user = await getUserByEmailAny(db, identity.email);
	}
	if (!user) { throw new Error('Fixture account missing'); }
	const token = randomUUID();
	await createEmailVerification(db, { id: token, userId: user.id, email: identity.email, purpose: 'login' });
	const link = new URL('/verify', process.env.PREVIEW_URL);
	link.searchParams.set('token', token);
	await page.goto(link.toString());
	await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
	await expect(page.getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
	await page.waitForLoadState('load');
}

/** A pending proof is fixture data; browser confirmation still uses the real
 * root route and D1 transaction. Delivery itself belongs to the opt-in suite.
 * @param {import('@playwright/test').Page} page
 * @param {{name: string, email: string}} identity
 * @param {string} message
 */
export async function pendingMessage(page, identity, message) {
	const db = await previewDatabase();
	const userId = randomUUID();
	const token = randomUUID();
	await createUser(db, { id: userId, displayName: identity.name, email: identity.email });
	const conversation = await getOrCreateConversation(db, userId);
	await createEmailVerification(db, { id: token, userId, email: identity.email, purpose: 'guest-message' });
	await createMessage(db, { id: randomUUID(), conversationId: conversation.id, senderUserId: userId, content: message, verified: false, verificationId: token });
	const link = new URL('/verify', process.env.PREVIEW_URL);
	link.searchParams.set('token', token);
	return link.toString();
}

/**
 * Submit an unauthenticated guest message through the real form and wait for
 * its D1 confirmation token. Used by the opt-in real-email suite.
 * @param {import('@playwright/test').Page} page
 * @param {{ name: string, email: string }} identity
 * @param {string} message
 */
export async function submitPendingMessage(page, identity, message) {
	await page.goto('/apps/messages/');
	await page.getByLabel('Name', { exact: true }).fill(identity.name);
	await page.getByLabel('Email', { exact: true }).fill(identity.email);
	await page.getByLabel('Message', { exact: true }).fill(message);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Your message has been submitted unverified' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Message history', exact: true })).toHaveCount(0);
	return confirmationLink(page, identity.email);
}

/**
 * Verify that the owner sees a pending message as unverified, then verified
 * once the visitor confirms their email link.
 * @param {{
 *   page: import('@playwright/test').Page,
 *   browser: import('@playwright/test').Browser,
 *   projectUse: import('@playwright/test').BrowserContextOptions,
 *   visitor: { name: string, email: string },
 *   owner: { name: string, email: string },
 *   message: string,
 *   link: string,
 * }} options
 */
export async function verifyOwnerMessageFlow({ page, browser, projectUse, visitor, owner, message, link }) {
	const ownerContext = await browser.newContext({ ...projectUse });
	try {
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		await ownerPage.getByRole('navigation', { name: 'Conversations' }).getByRole('link', { name: visitor.name, exact: true }).click();
		const bubble = ownerPage.getByRole('listitem').filter({ hasText: message });
		await expect(bubble.getByText('Unverified', { exact: true })).toBeVisible();
		await page.goto(link);
		await expect(page.getByRole('navigation', { name: 'Main navigation', exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Message history', exact: true })).toBeVisible();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		await ownerPage.getByRole('link', { name: 'Refresh messages', exact: true }).click();
		await expect(bubble.getByText('Verified', { exact: true })).toBeVisible();
		await expect(ownerPage.getByText(message, { exact: true })).toHaveCount(1);
	} finally { await ownerContext.close(); }
}

/**
 * Verify that a D1 failure during confirmation returns 500 without losing the
 * pending message, and retrying the same confirmation link succeeds.
 * @param {{
 *   page: import('@playwright/test').Page,
 *   identity: { name: string, email: string },
 *   message: string,
 *   link: string,
 * }} options
 */
export async function verifyRetryableMessageFailure({ page, identity, message, link }) {
	const db = await previewDatabase();
	try {
		await failFixtureMessage(db, message, true);
		await page.goto(link);
		const failed = page.waitForResponse((response) => {
			return (
				response.request().method() === 'POST' &&
				new URL(response.url()).pathname === '/verify'
			);
		});
		await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
		expect((await failed).status()).toBe(500);
		await expect(page.getByRole('heading', { level: 1, name: 'Something went wrong', exact: true })).toBeVisible();
	} finally { await failFixtureMessage(db, message, false); }
	await page.goto(link);
	await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
	await expect(page.getByText(`Signed in as ${identity.name}.`, { exact: true })).toBeVisible();
	await expect(page.getByRole('list', { name: 'Messages', exact: true }).getByText(message, { exact: true })).toHaveCount(1);
}
