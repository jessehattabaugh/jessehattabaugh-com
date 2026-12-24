import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { test, expect, signOutOfJessages, signIn } from '../../shared/auth.js';

test('installation and post notifications are available from the Jessages toolbar', async ({ page, isMobile, javaScriptEnabled }) => {
	await page.goto('/apps/messages/');
	const toolbar = page.getByRole('complementary', { name: 'Jessages toolbar' });
	if (isMobile) {
		await toolbar.getByRole('button', { name: 'Installation and notifications' }).click();
	}
	// Native install controls do not yet have a Playwright role.
	const native = await page.evaluate(() => { return 'HTMLInstallElement' in window; });
	await expect(toolbar).not.toContainText('<a href="#install">', { useInnerText: true });
	if (native || javaScriptEnabled) {
		await expect(toolbar.getByRole('link', { name: 'Install app' })).toBeHidden();
	}
	const install = native ? toolbar.locator('install') : toolbar.getByRole(javaScriptEnabled ? 'button' : 'link', { name: 'Install app' });
	if (native || !javaScriptEnabled || await install.isVisible()) {
		await expect(install).toBeInViewport();
		if (isMobile) {
			await expect(install).toHaveCSS('border-width', '0px');
			await expect(install).toHaveCSS('border-radius', '12px');
			if (native) { await expect(install).toHaveCSS('justify-self', 'start'); }
		} else {
			const compose = toolbar.getByRole('link', { name: 'New message' });
			await expect(install).toHaveCSS('width', await compose.evaluate((el) => { return getComputedStyle(el).width; }));
			await compose.hover();
			const hoverColor = await compose.evaluate(async (el) => {
				await Promise.all(el.getAnimations().map((animation) => { return animation.finished; }));
				return getComputedStyle(el).backgroundColor;
			});
			await install.hover();
			await expect(install).toHaveCSS('color', 'rgb(255, 255, 255)');
			await expect(install).toHaveCSS('background-color', hoverColor);
		}
	}
	if (javaScriptEnabled) {
		const enable = toolbar.getByRole('button', { name: 'Enable post notifications' });
		const instructions = toolbar.getByRole('link', { name: /How to enable push notifications/ });
		await expect(enable.or(instructions)).toBeInViewport({ timeout: 15000 });
		if (isMobile && await enable.isVisible()) { await expect(enable).toHaveCSS('justify-content', 'flex-start'); }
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

test('the compose button sits in the left toolbar on wide screens, floats bottom-right on phones, and opens a modal', async ({ page, isMobile }) => {
	await page.goto('/apps/messages/');
	const trigger = page.getByRole('link', { name: 'New message', exact: true });
	await expect(trigger).toHaveAttribute('href', /compose=1/);
	if (isMobile) {
		const viewport = page.viewportSize();
		if (!viewport) { throw new Error('Expected mobile viewport size'); }
		const phone = /** @type {{ x: number, y: number, width: number, height: number }} */ (await trigger.boundingBox());
		expect(phone.x + phone.width).toBeGreaterThan(viewport.width - 40);
		expect(phone.y + phone.height).toBeGreaterThan(viewport.height - 140);
	} else {
		const heading = page.getByRole('heading', { name: 'Jessages', level: 1, exact: true });
		const wide = /** @type {{ x: number, width: number }} */ (await trigger.boundingBox());
		const timeline = /** @type {{ x: number }} */ (await heading.boundingBox());
		expect(wide.x + wide.width).toBeLessThanOrEqual(timeline.x);
	}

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
	const compose = toolbar.getByRole('link', { name: 'New message', exact: true });
	const rssLabel = rss.locator('span');
	const composeLabel = compose.locator('span');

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

	/** @param {number} width */
	async function expectIconOnly(width) {
		await page.setViewportSize({ width, height: 800 });
		await expectLabel(rssLabel, false);
		await expectLabel(composeLabel, false);
		await expect(rss.locator('svg')).toBeVisible();
		await expect(compose.locator('svg')).toBeVisible();
	}

	await expectIconOnly(375);
	await expectIconOnly(768);
	await expectIconOnly(1088);
	await expectIconOnly(1259);

	await page.setViewportSize({ width: 1260, height: 800 });
	await expectLabel(rssLabel, true);
	await expectLabel(composeLabel, true);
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
	const homeIcon = nav.getByRole('link', { name: 'Home', exact: true }).locator('svg');
	const rssIcon = nav.getByRole('link', { name: 'RSS feed', exact: true }).locator('svg');

	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto('/apps/messages/');
	await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
	await expectContrastingIcon(homeIcon, 'bright');
	await expectContrastingIcon(rssIcon, 'bright');

	await page.emulateMedia({ colorScheme: 'light' });
	await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
	await expectContrastingIcon(homeIcon, 'dark');
	await expectContrastingIcon(rssIcon, 'dark');
});
