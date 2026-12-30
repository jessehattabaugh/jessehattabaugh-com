import { randomUUID } from 'node:crypto';
import { test, expect } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';
import { expireVerification } from '../../shared/fixtures.js';
import { paths } from '../../../shared/routes.js';
import { createUser } from '../../../server/data/accounts.js';
import { createEmailVerification } from '../../../server/data/email-verification.js';
import { createEmailCode, createEmailToken, emailCodeHash } from '../../../server/auth/email-code.js';
import { reserveEmailVerification } from '../../../server/auth/service.js';

/** @param {string} code */
function differentCode(code) {
	return `${code[0] === '0' ? '1' : '0'}${code.slice(1)}`;
}

/** @param {import('@playwright/test').Page} page @param {number} number */
function codeField(page, number) {
	return page.getByRole('textbox', { name: `Digit ${number} of 6`, exact: true });
}

/** @param {import('@playwright/test').Page} page @param {string} code */
async function fillCodeFields(page, code) {
	const digits = Array.from(code);
	/* eslint-disable no-await-in-loop */
	for (let index = 0; index < 6; index += 1) {
		await codeField(page, index + 1).fill(digits[index] ?? '');
	}
	/* eslint-enable no-await-in-loop */
}

/** @param {import('@playwright/test').Page} page @param {string} code */
async function expectCodeValues(page, code) {
	const digits = Array.from(code);
	await Promise.all(
		Array.from({ length: 6 }, (_, index) => {
			return expect(codeField(page, index + 1)).toHaveValue(digits[index] ?? '');
		}),
	);
}

/** @param {{name: string, email: string}} visitor */
async function pendingSignIn(visitor) {
	const db = await previewDatabase();
	const userId = randomUUID();
	await createUser(db, { id: userId, displayName: visitor.name, email: visitor.email });
	const { token: id, code } = await reserveEmailVerification(db, {
		userId, email: visitor.email, purpose: 'login', payload: JSON.stringify({ returnTo: paths.rainbow }),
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
		const submit = page.getByRole('button', { name: 'Use code' });
		const wrong = differentCode(code);
		await fillCodeFields(page, wrong);
		await submit.click();
		await expect(page.getByRole('alert')).toContainText('That code is invalid');
		await expectCodeValues(page, wrong);
		await fillCodeFields(page, code);
		await submit.click();
		await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: `Account menu for ${visitor.name}`, exact: true })).toBeVisible();
		await mail.getByRole('button', { name: 'Confirm email' }).click();
		await expect(mail.getByRole('alert')).toContainText('expired or is invalid');
		await mail.goto(`${paths.login}?checkEmail=1`);
		await fillCodeFields(mail, code);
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
		await fillCodeFields(page, code);
		await page.getByRole('button', { name: 'Use code' }).click();
		await expect(page.getByRole('alert')).toContainText('invalid, expired or already used');
		await expectCodeValues(page, code);
	}
	await expectRejected(expired.code);
	await expectRejected(used.code);
	await page.goto(paths.rainbow);
	await expect(page.getByRole('button', { name: 'Account menu for signed-out visitor', exact: true })).toBeVisible();
});

test('code entry focuses the first field, advances while typing, navigates cleanly, and supports pasting', { tag: '@js' }, async ({ page, identities }) => {
	const visitor = identities.create();
	const { code } = await pendingSignIn(visitor);
	await page.goto(`${paths.login}?checkEmail=1`);
	const first = codeField(page, 1);
	const second = codeField(page, 2);
	const fourth = codeField(page, 4);
	const sixth = codeField(page, 6);
	await expect(first).toBeFocused();

	// Clicking a later empty box or the group legend routes focus back to the first empty field.
	await fourth.click();
	await expect(first).toBeFocused();
	await page.getByRole('group', { name: 'Email code' }).locator('legend').click();
	await expect(first).toBeFocused();

	// Non-digits are ignored without advancing focus.
	await page.keyboard.type('a-');
	await expect(first).toHaveValue('');
	await expect(first).toBeFocused();

	// Typing digits advances cursor through all 6 fields.
	await page.keyboard.type('123456');
	await expectCodeValues(page, '123456');
	await expect(sixth).toBeFocused();

	// Backspace clears the current digit; pressing again clears and moves back to the previous field.
	await page.keyboard.press('Backspace');
	await expect(sixth).toHaveValue('');
	await expect(sixth).toBeFocused();
	await page.keyboard.press('Backspace');
	await expect(codeField(page, 5)).toHaveValue('');
	await expect(codeField(page, 5)).toBeFocused();

	// Arrow keys move between filled fields without trapping Tab.
	await page.keyboard.press('ArrowLeft');
	await expect(fourth).toBeFocused();
	await page.keyboard.press('ArrowLeft');
	await expect(codeField(page, 3)).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(fourth).toBeFocused();
	await page.keyboard.press('Home');
	await expect(first).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(page.getByRole('button', { name: 'Use code', exact: true })).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(first).toBeFocused();

	// Pasting a formatted 6-digit code fills all six fields and signs the user in.
	const formatted = ` ${code.slice(0, 3)}-${code.slice(3)} `;
	await second.evaluate((element, text) => {
		const data = new DataTransfer();
		data.setData('text/plain', text);
		element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
	}, formatted);
	await expectCodeValues(page, code);
	await page.getByRole('button', { name: 'Use code', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: `Account menu for ${visitor.name}`, exact: true })).toBeVisible();
});

test('repeated incorrect codes are rate limited while the verification link remains usable', { tag: '@once' }, async ({ page, request, baseURL, identities }) => {
	const visitor = identities.create();
	const { code, link } = await pendingSignIn(visitor);
	const wrong = differentCode(code);
	const verifyUrl = new URL(paths.verify, baseURL);
	await (await previewDatabase()).prepare('DELETE FROM email_code_attempts').run();

	/* eslint-disable no-await-in-loop */
	for (let attempt = 0; attempt < 10; attempt += 1) {
		const response = await request.post(verifyUrl.href, {
			headers: { Origin: verifyUrl.origin },
			form: { code: wrong, returnTo: paths.rainbow },
		});
		expect(response.status(), `attempt ${attempt + 1}`).toBe(422);
	}
	/* eslint-enable no-await-in-loop */

	const blocked = await request.post(verifyUrl.href, {
		headers: { Origin: verifyUrl.origin },
		form: { code, returnTo: paths.rainbow },
	});
	expect(blocked.status()).toBe(429);
	expect(await blocked.text()).toContain('Too many incorrect codes');

	// The independent 256-bit verification link still works when code entry is throttled.
	await page.goto(link);
	await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: `Account menu for ${visitor.name}`, exact: true })).toBeVisible();
});

test('active verification codes are reserved atomically and retry on conflict', { tag: '@once' }, async ({ page, identities }) => {
	const db = await previewDatabase();
	const userA = identities.create();
	const userB = identities.create();
	const userAId = randomUUID();
	const userBId = randomUUID();
	await createUser(db, { id: userAId, displayName: userA.name, email: userA.email });
	await createUser(db, { id: userBId, displayName: userB.name, email: userB.email });

	const codeA = createEmailCode();
	const codeB = differentCode(codeA);
	const codeHashA = await emailCodeHash(codeA);
	if (!codeHashA) { throw new Error('Expected a valid email code'); }

	// User A reserves codeA atomically.
	const reservedA = await createEmailVerification(db, {
		id: createEmailToken(),
		codeHash: codeHashA,
		userId: userAId,
		email: userA.email,
		purpose: 'login',
		payload: JSON.stringify({ returnTo: paths.rainbow }),
	});
	expect(reservedA).toBe(true);

	// User B cannot reserve the same active codeHash.
	const conflictingB = await createEmailVerification(db, {
		id: createEmailToken(),
		codeHash: codeHashA,
		userId: userBId,
		email: userB.email,
		purpose: 'login',
		payload: JSON.stringify({ returnTo: paths.rainbow }),
	});
	expect(conflictingB).toBe(false);

	// reserveEmailVerification retries when the first generated code conflicts.
	const candidates = [codeA, codeB];
	let attempts = 0;
	const reservedB = await reserveEmailVerification(
		db,
		{ userId: userBId, email: userB.email, purpose: 'login', payload: JSON.stringify({ returnTo: paths.rainbow }) },
		{
			generateCode() {
				const next = candidates[attempts] ?? createEmailCode();
				attempts += 1;
				return next;
			},
		},
	);
	expect(attempts).toBe(2);
	expect(reservedB.code).toBe(codeB);

	// Entering codeA signs into User A, never User B.
	await page.goto(`${paths.login}?checkEmail=1`);
	await fillCodeFields(page, codeA);
	await page.getByRole('button', { name: 'Use code', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: `Account menu for ${userA.name}`, exact: true })).toBeVisible();

	// Once consumed, codeA can be reserved again.
	const reusedId = createEmailToken();
	const reservedAfterConsume = await createEmailVerification(db, {
		id: reusedId,
		codeHash: codeHashA,
		userId: userAId,
		email: userA.email,
		purpose: 'login',
		payload: JSON.stringify({ returnTo: paths.rainbow }),
	});
	expect(reservedAfterConsume).toBe(true);

	// Once expired, opportunistic cleanup in createEmailVerification frees codeA atomically.
	await expireVerification(db, reusedId);
	const reservedAfterExpire = await createEmailVerification(db, {
		id: createEmailToken(),
		codeHash: codeHashA,
		userId: userBId,
		email: userB.email,
		purpose: 'login',
		payload: JSON.stringify({ returnTo: paths.rainbow }),
	});
	expect(reservedAfterExpire).toBe(true);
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
