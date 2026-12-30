import { randomUUID } from 'node:crypto';
import { test, expect } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';
import { expireVerification } from '../../shared/fixtures.js';
import { paths } from '../../../shared/routes.js';
import { createUser } from '../../../server/data/accounts.js';
import { createEmailVerification } from '../../../server/data/email-verification.js';
import { createEmailCode, createEmailToken, emailCodeHash } from '../../../server/auth/email-code.js';

/** @param {string} code */
function differentCode(code) {
	return `${code[0] === '0' ? '1' : '0'}${code.slice(1)}`;
}

/** @param {{name: string, email: string}} visitor */
async function pendingSignIn(visitor) {
	const db = await previewDatabase();
	const userId = randomUUID();
	const code = createEmailCode();
	const id = createEmailToken();
	const codeHash = await emailCodeHash(code);
	if (!codeHash) { throw new Error('Expected a valid email code'); }
	await createUser(db, { id: userId, displayName: visitor.name, email: visitor.email });
	await createEmailVerification(db, {
		id, codeHash, userId, email: visitor.email, purpose: 'login', payload: JSON.stringify({ returnTo: paths.rainbow }),
	});
	return { id, code, link: `${paths.verify}?token=${id}` };
}

test.afterEach(async () => {
	const db = await previewDatabase();
	await db.prepare('DELETE FROM email_code_attempts').run();
});

test('a code signs in the chosen browser and invalidates the link in another browser', async ({ page, browser, identities }, testInfo) => {
	const visitor = identities.create();
	const { code, link } = await pendingSignIn(visitor);
	expect(code).toMatch(/^\d{6}$/);
	const other = await browser.newContext({ ...testInfo.project.use });
	try {
		const mail = await other.newPage();
		await mail.goto(link);
		await expect(mail.getByRole('button', { name: 'Confirm email' })).toBeVisible();
		await page.goto(paths.login);
		await page.getByRole('link', { name: 'I already have a code' }).click();
		const input = page.getByRole('textbox', { name: 'Email code' });
		const submit = page.getByRole('button', { name: 'Use code' });
		const wrong = differentCode(code);
		await input.fill(wrong);
		await submit.click();
		await expect(page.getByRole('alert')).toContainText('That code is invalid');
		await expect(input).toHaveValue(wrong);
		await input.fill(` ${code.slice(0, 3)} ${code.slice(3)} `);
		await submit.click();
		await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: `Account menu for ${visitor.name}`, exact: true })).toBeVisible();
		await mail.getByRole('button', { name: 'Confirm email' }).click();
		await expect(mail.getByRole('alert')).toContainText('expired or is invalid');
		await mail.goto(`${paths.login}?checkEmail=1`);
		await mail.getByRole('textbox', { name: 'Email code' }).fill(code);
		await mail.getByRole('button', { name: 'Use code' }).click();
		await expect(mail.getByRole('alert')).toContainText('already used');
		await mail.goto(paths.rainbow);
		await expect(mail.getByRole('button', { name: 'Account menu for signed-out visitor', exact: true })).toBeVisible();
	} finally { await other.close(); }
});

test('an expired code or a code whose link was confirmed cannot sign in', { tag: '@desktop' }, async ({ page, identities }) => {
	const expired = await pendingSignIn(identities.create());
	const used = await pendingSignIn(identities.create());
	await expireVerification(await previewDatabase(), expired.id);
	await page.goto(used.link, { waitUntil: 'domcontentloaded' });
	const [confirmation] = await Promise.all([
		page.waitForResponse((response) => { return response.request().method() === 'POST' && new URL(response.url()).pathname === paths.verify; }),
		page.getByRole('button', { name: 'Confirm email' }).click(),
	]);
	expect(confirmation.status()).toBe(303);
	await expect(page).toHaveURL(paths.rainbow);
	await page.getByRole('button', { name: /^Account menu for / }).click();
	await page.getByRole('button', { name: 'Sign out', exact: true }).click();
	await page.goto(`${paths.login}?checkEmail=1`);
	/** @param {string} code */
	async function expectRejected(code) {
		await page.getByRole('textbox', { name: 'Email code' }).fill(code);
		await page.getByRole('button', { name: 'Use code' }).click();
		await expect(page.getByRole('alert')).toContainText('invalid, expired or already used');
		await expect(page.getByRole('textbox', { name: 'Email code' })).toHaveValue(code);
	}
	await expectRejected(expired.code);
	await expectRejected(used.code);
	await page.goto(paths.rainbow);
	await expect(page.getByRole('button', { name: 'Account menu for signed-out visitor', exact: true })).toBeVisible();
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
