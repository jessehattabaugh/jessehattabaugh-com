import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { test, expect, signOutOfJessages, signIn } from '../../shared/auth.js';

/** @param {import('@playwright/test').Page} page */
async function dispatchInstallPrompt(page) {
	await page.evaluate(() => {
		const event = new Event('beforeinstallprompt', { cancelable: true });
		Object.assign(event, {
			prompt: () => {
				document.documentElement.dataset.installPrompted = 'true';
				return Promise.resolve();
			},
			userChoice: Promise.resolve({ outcome: 'accepted' }),
		});
		window.dispatchEvent(event);
	});
}

test('installation and post notifications are available from the Jessages toolbar', async ({ page, isMobile, javaScriptEnabled }) => {
	await page.goto('/apps/messages/');
	const toolbar = page.getByRole('complementary', { name: 'Jessages toolbar' });
	await expect(page.locator('#install')).toHaveCount(0);
	const rss = toolbar.getByRole('navigation', { name: 'Jessages links' }).getByRole('link', { name: 'RSS feed', exact: true });
	const compose = toolbar.getByRole('link', { name: 'Sign In', exact: true });
	const installButton = toolbar.getByRole('button', { name: 'Install app', exact: true });
	const installLink = toolbar.getByRole('link', { name: 'Install app', exact: true });
	if (!javaScriptEnabled) {
		await expect(installButton).toBeHidden();
		await expect(installLink).toBeVisible();
		await expect(installLink).toHaveAttribute('href', '/apps/install/');
		await installLink.click();
		await expect(page.getByRole('heading', { name: 'Install Web Apps', level: 1, exact: true })).toBeVisible();
		return;
	}

	const enable = toolbar.getByRole('button', { name: 'Enable notifications', exact: true });
	const instructions = toolbar.getByRole('link', { name: 'Enable notifications', exact: true });
	const push = enable.or(instructions);
	await expect(push).toBeInViewport({ timeout: 15000 });

	const hasWebInstall = await page.evaluate(() => { return typeof /** @type {Navigator & { install?: unknown }} */ (navigator).install === 'function'; });
	if (!hasWebInstall) {
		await expect(installButton).toBeHidden();
		await expect(installLink).toBeVisible();
		await expect(installLink).toHaveAttribute('href', /\/apps\/install\/#chrome$/);
		await dispatchInstallPrompt(page);
		await expect(installLink).toBeHidden();
	}
	await expect(installButton).toBeInViewport();

	// Measure after async toolbar controls appear so layout shifts cannot cancel the hover transition.
	const rssWidth = await rss.evaluate((el) => { return getComputedStyle(el).width; });
	await rss.hover();
	const hoverColor = await rss.evaluate(async (el) => {
		await Promise.all(el.getAnimations().map((animation) => { return animation.finished; }));
		return getComputedStyle(el).backgroundColor;
	});

	await expect(push.locator('svg')).toBeVisible();
	await expect(push).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await expect(push).toHaveCSS('width', rssWidth);
	await push.hover();
	await expect(push).toHaveCSS('background-color', hoverColor);
	await expect(push).toHaveCSS('transform', 'none');
	if (!isMobile) {
		const pushBox = await push.boundingBox();
		const composeBox = await compose.boundingBox();
		if (!pushBox || !composeBox) { throw new Error('Expected push and compose bounding boxes'); }
		expect(pushBox.y).toBeLessThan(composeBox.y);
	}

	await expect(installButton.locator('svg')).toBeVisible();
	await expect(installButton).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await expect(installButton).toHaveCSS('width', rssWidth);
	await installButton.hover();
	await expect(installButton).toHaveCSS('background-color', hoverColor);
	await expect(installButton).toHaveCSS('transform', 'none');
	if (!isMobile) {
		const installBox = await installButton.boundingBox();
		const composeBox = await compose.boundingBox();
		if (!installBox || !composeBox) { throw new Error('Expected install and compose bounding boxes'); }
		expect(installBox.y).toBeLessThan(composeBox.y);
	}
	if (await instructions.isVisible()) {
		await expect(instructions).toHaveAttribute('href', /\/apps\/notifications\/#chrome$/);
	}
	if (!hasWebInstall) {
		await installButton.click();
		await expect(page.locator('html')).toHaveAttribute('data-install-prompted', 'true');
		await expect(installButton).toBeHidden();
		await expect(installLink).toBeHidden();
		await expect(page.locator('#install')).toHaveCount(0);
	}
	if (await instructions.isVisible()) {
		await instructions.click();
		await expect(page.getByRole('heading', { name: 'Enable Push Notifications', level: 1, exact: true })).toBeVisible();
	}
});

test('the Jessages toolbar keeps the account menu available at every width', async ({ page, identities }) => {
	const identity = identities.create();
	await signIn(page, identity);
	const toolbar = page.getByRole('complementary', { name: 'Jessages toolbar' });
	await expect(page.getByRole('region', { name: 'Account', exact: true })).toHaveCount(0);
	const account = toolbar.getByRole('button', { name: `Account menu for ${identity.name}` });
	const avatar = account.locator('img');
	const hash = createHash('sha256').update(identity.email.toLowerCase()).digest('hex');
	await expect(avatar).toHaveAttribute('src', new RegExp(`^https://www\\.gravatar\\.com/avatar/${hash}\\?`));
	await expect(avatar).toBeInViewport();
	const signOut = toolbar.getByRole('button', { name: 'Sign out' });
	await expect(signOut).toBeHidden();
	await account.press('Enter');
	await expect(signOut).toBeInViewport();
	const home = toolbar.getByRole('link', { name: 'Back to jessehattabaugh.com' });
	await expect(home).toBeInViewport();
	const bottomItem = await home.boundingBox();
	const trigger = await account.boundingBox();
	if (!bottomItem || !trigger) { throw new Error('Expected a visible menu above the account button'); }
	const gap = trigger.y - (bottomItem.y + bottomItem.height);
	expect(gap).toBeGreaterThanOrEqual(0);
	expect(gap).toBeLessThan(48);
	await page.keyboard.press('Escape');
	await expect(signOut).toBeHidden();

	const handle = account.getByText(`@${identity.email.split('@')[0]}`, { exact: true });
	await page.setViewportSize({ width: 1260, height: 800 });
	await expect(account.getByText(identity.name, { exact: true })).toBeVisible();
	await expect(handle).toBeVisible();
	const bounds = await account.boundingBox();
	expect(bounds?.x).toBeLessThan(300);
	expect(bounds?.y).toBeGreaterThan(700);
	await page.setViewportSize({ width: 1259, height: 800 });
	await expect(handle).toBeHidden();
	await expect(avatar).toBeInViewport();
	await signOutOfJessages(page);
	await toolbar.getByRole('button', { name: /signed-out visitor/ }).click();
	await expect(toolbar.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	await expect(signOut).toHaveCount(0);
	await home.click();
	await expect(page).toHaveURL('/');
});

test('the compose button sits in the left toolbar on wide screens, floats bottom-right on phones, and opens a modal', async ({ page, isMobile, identities }) => {
	await page.goto('/apps/messages/');
	const signInTrigger = page.getByRole('link', { name: 'Sign In', exact: true });
	await expect(signInTrigger).toHaveAttribute('href', '/login?returnTo=%2Fapps%2Fmessages%2F');
	await expect(page.locator('#compose-dialog')).toHaveCount(0);
	if (isMobile) {
		const viewport = page.viewportSize();
		if (!viewport) { throw new Error('Expected mobile viewport size'); }
		const phone = /** @type {{ x: number, y: number, width: number, height: number }} */ (await signInTrigger.boundingBox());
		expect(phone.x + phone.width).toBeGreaterThan(viewport.width - 40);
		expect(phone.y + phone.height).toBeGreaterThan(viewport.height - 140);
	} else {
		const heading = page.getByRole('heading', { name: 'Jessages', level: 1, exact: true });
		const wide = /** @type {{ x: number, width: number }} */ (await signInTrigger.boundingBox());
		const timeline = /** @type {{ x: number }} */ (await heading.boundingBox());
		expect(wide.x + wide.width).toBeLessThanOrEqual(timeline.x);
	}

	await signInTrigger.click();
	await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
	await page.goto('/apps/messages/?compose=1');
	await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();

	await signIn(page, identities.create());
	const trigger = page.getByRole('link', { name: 'New message', exact: true });
	await expect(trigger).toHaveAttribute('href', /compose=1/);
	await trigger.click();
	const dialog = page.getByRole('dialog', { name: 'New message', exact: true });
	await expect(dialog).toBeVisible();
	await dialog.getByRole('link', { name: 'Close composer', exact: true }).click();
	await expect(dialog).toBeHidden();
});

test('the Jessages toolbar links are icon-only until wide enough for their labels', { tag: '@once' }, async ({ page }) => {
	await page.goto('/apps/messages/');
	const toolbar = page.getByRole('complementary', { name: 'Jessages toolbar' });
	const rss = toolbar.getByRole('navigation', { name: 'Jessages links' }).getByRole('link', { name: 'RSS feed', exact: true });
	const compose = toolbar.getByRole('link', { name: 'Sign In', exact: true });
	const rssLabel = rss.locator('span');
	const composeLabel = compose.locator('span');
	const install = toolbar.getByRole('button', { name: 'Install app', exact: true }).or(toolbar.getByRole('link', { name: 'Install app', exact: true }));
	const installLabel = install.locator('span');
	const push = toolbar.getByRole('button', { name: 'Enable notifications', exact: true }).or(toolbar.getByRole('link', { name: 'Enable notifications', exact: true }));
	const pushLabel = push.locator('[data-label]');
	await expect(push).toBeVisible({ timeout: 15000 });
	await expect(install).toBeVisible();

	/** @param {import('@playwright/test').Locator} label @param {boolean} labelled */
	async function expectLabel(label, labelled) {
		if (labelled) {
			await expect(label).toBeVisible();
			await expect.poll(async () => { return (await label.boundingBox())?.width ?? 0; }).toBeGreaterThan(20);
		} else {
			await expect.poll(async () => {
				const box = await label.boundingBox();
				return Math.max(box?.width ?? 0, box?.height ?? 0);
			}).toBeLessThanOrEqual(1);
		}
	}

	/** @param {number} width @param {boolean} [matchWidth] */
	async function expectIconOnly(width, matchWidth = false) {
		await page.setViewportSize({ width, height: 800 });
		await expectLabel(rssLabel, false);
		await expectLabel(composeLabel, false);
		await expectLabel(installLabel, false);
		await expectLabel(pushLabel, false);
		await expect(rss.locator('svg')).toBeVisible();
		await expect(compose.locator('svg')).toBeVisible();
		await expect(install.locator('svg')).toBeVisible();
		await expect(push.locator('svg')).toBeVisible();
		if (matchWidth) {
			const rssWidth = await rss.evaluate((el) => { return getComputedStyle(el).width; });
			await expect(install).toHaveCSS('width', rssWidth);
			await expect(push).toHaveCSS('width', rssWidth);
		}
	}

	await expectIconOnly(375);
	await expectIconOnly(768);
	await expectIconOnly(1088, true);
	await expectIconOnly(1259, true);

	await page.setViewportSize({ width: 1260, height: 800 });
	await expectLabel(rssLabel, true);
	await expectLabel(composeLabel, true);
	await expectLabel(installLabel, true);
	await expectLabel(pushLabel, true);
	const wideRssWidth = await rss.evaluate((el) => { return getComputedStyle(el).width; });
	await expect(install).toHaveCSS('width', wideRssWidth);
	await expect(push).toHaveCSS('width', wideRssWidth);
	const pushClipped = await pushLabel.evaluate((el) => { return el.scrollWidth > el.clientWidth; });
	expect(pushClipped).toBe(false);
});

/**
 * Verify an icon `<svg>` renders with contrasting pixels in the expected brightness range.
 * @param {import('@playwright/test').Locator} icon
 * @param {'bright' | 'dark'} expected
 */
async function expectContrastingIcon(icon, expected) {
	await expect.poll(async () => {
		const screenshot = await icon.screenshot({ scale: 'css' });
		const pixels = await sharp(screenshot).removeAlpha().raw().toBuffer();
		let count = 0;
		for (let offset = 0; offset < pixels.length; offset += 3) {
			const red = pixels[offset];
			const green = pixels[offset + 1];
			const blue = pixels[offset + 2];
			const matches = expected === 'bright'
				? Math.max(red, green, blue) >= 150
				: Math.min(red, green, blue) <= 100;
			if (matches) { count++; }
			if (count >= 15) { return true; }
		}
		return false;
	}, { message: `Icon renders with ${expected} contrasting pixels` }).toBe(true);
}

test('the app follows the visitor’s light and dark color scheme preference', { tag: '@once' }, async ({ page }) => {
	const nav = page.getByRole('navigation', { name: 'Jessages links', exact: true });
	const toolbar = page.getByRole('complementary', { name: 'Jessages toolbar' });
	const homeIcon = nav.getByRole('link', { name: 'Home', exact: true }).locator('svg');
	const rssIcon = nav.getByRole('link', { name: 'RSS feed', exact: true }).locator('svg');
	const install = toolbar.getByRole('button', { name: 'Install app', exact: true }).or(toolbar.getByRole('link', { name: 'Install app', exact: true }));
	const installIcon = install.locator('svg');

	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto('/apps/messages/');
	await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
	await expect(install).toBeVisible();
	await expectContrastingIcon(homeIcon, 'bright');
	await expectContrastingIcon(rssIcon, 'bright');
	await expectContrastingIcon(installIcon, 'bright');

	await page.emulateMedia({ colorScheme: 'light' });
	await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
	await expectContrastingIcon(homeIcon, 'dark');
	await expectContrastingIcon(rssIcon, 'dark');
	await expectContrastingIcon(installIcon, 'dark');
});
