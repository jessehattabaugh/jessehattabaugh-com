import { paths, routes } from '../../../shared/routes.js';
import { createHash, randomUUID } from 'node:crypto';
import { test, expect, signOutOfJessages, openAccount, signIn, confirmationLink } from '../../shared/auth.js';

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

test('shared account controls validate, reject conflicting emails, and retain history across recovery email updates', async ({ page, request, baseURL, identities }) => {
	const identity = identities.create();
	const existingOther = identities.create();
	const recovery = identities.create();
	const loginUrl = new URL(paths.login, baseURL);
	const seedOther = await request.post(loginUrl.href, {
		headers: { Origin: loginUrl.origin },
		form: { email: existingOther.email, name: existingOther.name },
		maxRedirects: 0,
	});
	expect(seedOther.status()).toBe(303);

	await signIn(page, identity);
	const message = `History retained ${randomUUID()}`;
	await page.getByRole('link', { name: 'New message', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New message', exact: true });
	await dialog.getByLabel('Send a message to Jesse', { exact: true }).fill(message);
	await dialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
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

	await page.getByText('Recovery email', { exact: true }).first().click();
	await input.fill(recovery.email);
	await page.getByRole('button', { name: 'Confirm recovery email', exact: true }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Check your email to confirm your request.' })).toBeVisible();
	await page.goto(await confirmationLink(page, recovery.email, 'profile'));
	await page.getByRole('button', { name: 'Confirm email', exact: true }).click();
	await signOutOfJessages(page);
	await signIn(page, { ...identity, email: recovery.email });
	await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
	await expect(page.getByText(message, { exact: true })).toBeVisible();
});

test('signed account status follows the visitor between apps and clears on sign-out', { tag: '@desktop' }, async ({ page, identities }) => {
	const identity = identities.create();
	const hash = createHash('sha256').update(identity.email.toLowerCase()).digest('hex');
	await signIn(page, identity);
	// These navigations share one page and must run in order.
	/* eslint-disable no-await-in-loop */
	for (const path of ['/apps/rainbow-hour/', '/apps/lightsfinder/']) {
		await page.goto(path);
		const trigger = page.getByRole('navigation', { name: 'Site account', exact: true }).getByRole('button', { name: `Account menu for ${identity.name}`, exact: true });
		await expect(trigger).toBeVisible();
		await expect(trigger.locator('[data-avatar] img')).toHaveAttribute('src', new RegExp(`^https://www\\.gravatar\\.com/avatar/${hash}\\?`));
		await expect(trigger.getByText(identity.name, { exact: true })).toBeVisible();
		const identityName = trigger.locator('[data-identity] strong');
		await expect(identityName).toHaveCSS('white-space', 'nowrap');
		const lineMetrics = await identityName.evaluate((el) => {
			const rect = el.getBoundingClientRect();
			const range = document.createRange();
			range.selectNodeContents(el);
			const tops = new Set(Array.from(range.getClientRects(), (box) => { return Math.round(box.top); }));
			const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
			return { height: rect.height, lineHeight, lines: tops.size };
		});
		expect(lineMetrics.lines).toBe(1);
		expect(lineMetrics.height).toBeLessThanOrEqual(lineMetrics.lineHeight * 1.5);
	}
	/* eslint-enable no-await-in-loop */
	await page.goto('/apps/messages/');
	await expect(page.getByRole('button', { name: `Account menu for ${identity.name}`, exact: true })).toBeVisible();
	await page.goto('/apps/rainbow-hour/');
	await page.setViewportSize({ width: 390, height: 800 });
	const rainbowTrigger = page.getByRole('navigation', { name: 'Site account', exact: true }).getByRole('button', { name: `Account menu for ${identity.name}`, exact: true });
	await expect(rainbowTrigger.locator('[data-avatar] img')).toBeVisible();
	await expect(rainbowTrigger.locator('[data-identity]')).toBeHidden();
	await expect(rainbowTrigger.locator('[data-menu-indicator]')).toBeHidden();
	await rainbowTrigger.click();
	await page.getByRole('navigation', { name: 'Site account', exact: true }).getByRole('button', { name: 'Sign out', exact: true }).click();
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.goto('/apps/lightsfinder/');
	const signedOutTrigger = page.getByRole('navigation', { name: 'Site account', exact: true }).getByRole('button', { name: 'Account menu for signed-out visitor', exact: true });
	await expect(signedOutTrigger).toBeVisible();
	await signedOutTrigger.click();
	await expect(page.getByRole('navigation', { name: 'Site account', exact: true }).getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Site account', exact: true }).getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
});

/** @param {import('@playwright/test').Page} page */
async function expectBottomLeftAccount(page) {
	await expect(page.locator('body > header')).toHaveCount(0);
	const account = page.getByRole('navigation', { name: 'Site account', exact: true });
	await expect(account).toBeVisible();
	const viewport = page.viewportSize();
	if (!viewport) { throw new Error('Expected viewport size'); }
	const box = await account.boundingBox();
	if (!box) { throw new Error('Expected site-account bounding box'); }
	expect(box.x).toBeLessThanOrEqual(40);
	expect(box.y + box.height).toBeGreaterThanOrEqual(viewport.height - 40);
	const install = page.locator('footer app-install > :is(install, [data-install]):not([hidden])').first();
	if (await install.isVisible()) {
		const installBox = await install.boundingBox();
		if (installBox) {
			expect(box.x + box.width).toBeLessThanOrEqual(installBox.x);
		}
	}
}

test('signed-out app and About pages link to home and preserve the account return destination', async ({ page }) => {
	await [paths.lightsfinder, paths.crunch, paths.rainbow].reduce((chain, appPath) => {
		return chain.then(async () => {
			await page.goto(appPath);
			await expectBottomLeftAccount(page);
		});
	}, Promise.resolve());
	const account = page.getByRole('navigation', { name: 'Site account', exact: true });
	await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toHaveCount(0);
	await account.getByRole('button', { name: 'Account menu for signed-out visitor', exact: true }).click();
	await expect(account.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	await account.getByRole('link', { name: 'Back to jessehattabaugh.com', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: routes.home.heading, exact: true })).toBeVisible();
	await page.goto(paths.rainbowDocs);
	await expectBottomLeftAccount(page);
	await account.getByRole('button', { name: 'Account menu', exact: true }).click();
	await expect(account.getByRole('link', { name: 'Back to jessehattabaugh.com', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: /^Open / })).toHaveAttribute('href', paths.rainbow);
	await account.getByRole('link', { name: 'Your account', exact: true }).click();
	await expect(page).toHaveURL(`${paths.login}?returnTo=${encodeURIComponent(paths.rainbow)}`);
});

test('footer site-account adopts each app theme without per-app color overrides', { tag: '@once' }, async ({ page }) => {
	const readAccountTheme = async () => {
		return page.evaluate(() => {
			const host = document.querySelector('body > footer site-account');
			const trigger = host?.querySelector('[popovertarget]');
			const avatar = host?.querySelector('[data-avatar]');
			const probe = document.createElement('div');
			probe.style.backgroundColor = 'var(--color-surface)';
			document.documentElement.append(probe);
			const rootSurface = getComputedStyle(probe).backgroundColor;
			probe.remove();
			if (!host || !trigger || !avatar) { return null; }
			return {
				colorScheme: getComputedStyle(host).colorScheme,
				triggerBg: getComputedStyle(trigger).backgroundColor,
				triggerColor: getComputedStyle(trigger).color,
				avatarColor: getComputedStyle(avatar).color,
				rootSurface,
			};
		});
	};

	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto(paths.crunch);
	expect(await readAccountTheme()).toMatchObject({
		colorScheme: 'light',
		triggerBg: 'rgb(255, 249, 238)',
		triggerColor: 'rgb(61, 57, 48)',
		avatarColor: 'rgb(56, 95, 73)',
	});

	await page.emulateMedia({ colorScheme: 'light' });
	await page.goto(paths.lightsfinder);
	const lightsfinder = await readAccountTheme();
	expect(lightsfinder).toMatchObject({
		colorScheme: 'dark',
		triggerColor: 'rgb(245, 237, 248)',
		avatarColor: 'rgb(213, 175, 245)',
	});
	expect(lightsfinder?.triggerBg).toBe(lightsfinder?.rootSurface);

	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto(paths.rainbow);
	expect(await readAccountTheme()).toMatchObject({
		colorScheme: 'light',
		triggerBg: 'rgba(255, 255, 255, 0.88)',
		triggerColor: 'rgb(15, 23, 42)',
		avatarColor: 'rgb(91, 33, 182)',
	});

	await page.emulateMedia({ colorScheme: 'light' });
	await page.goto(paths.messagesDocs);
	expect(await readAccountTheme()).toMatchObject({
		triggerBg: 'rgb(255, 255, 255)',
		triggerColor: 'rgb(15, 20, 25)',
		avatarColor: 'rgb(0, 110, 199)',
	});

	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto(paths.messagesDocs);
	expect(await readAccountTheme()).toMatchObject({
		triggerBg: 'rgb(0, 0, 0)',
		triggerColor: 'rgb(231, 233, 234)',
		avatarColor: 'rgb(56, 169, 245)',
	});
});
