import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Site Account displays avatar and menu without JS, collapses when narrow, and enhances keyboard and toggle events', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.siteAccount);
	const signedInRegion = page.getByRole('region', { name: 'Signed-in account', exact: true });
	const signedOutRegion = page.getByRole('region', { name: 'Signed-out visitor', exact: true });
	const compactRegion = page.getByRole('region', { name: 'Compact avatar-only trigger', exact: true });

	const trigger = signedInRegion.getByRole('button', { name: 'Account menu for Jesse Hattabaugh', exact: true });
	const avatar = trigger.locator('[data-avatar] img');
	const name = trigger.getByText('Jesse Hattabaugh', { exact: true });
	const handle = trigger.getByText('@jesse', { exact: true });
	const signOut = signedInRegion.getByRole('button', { name: 'Sign out', exact: true });
	const accountLink = signedInRegion.getByRole('link', { name: 'Your account', exact: true });
	const homeLink = signedInRegion.getByRole('link', { name: 'Back to jessehattabaugh.com', exact: true });

	await expect(avatar).toBeVisible();
	await expect(signedOutRegion.locator('[data-avatar] svg')).toBeVisible();

	const compactTrigger = compactRegion.getByRole('button', { name: 'Account menu for Jesse Hattabaugh', exact: true });
	await expect(compactTrigger.locator('[data-avatar] img')).toBeVisible();
	await expect(compactTrigger.locator('[data-identity]')).toBeHidden();
	await expect(compactTrigger.locator('[data-menu-indicator]')).toBeHidden();

	await page.setViewportSize({ width: 1024, height: 800 });
	await expect(name).toBeVisible();
	await expect(handle).toBeVisible();
	await expect(signOut).toBeHidden();

	await trigger.click();
	await expect(accountLink).toBeVisible();
	await expect(signOut).toBeVisible();
	await expect(homeLink).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(signOut).toBeHidden();

	await page.setViewportSize({ width: 375, height: 800 });
	await expect(avatar).toBeVisible();
	await expect(name).toBeHidden();
	await expect(handle).toBeHidden();
	await expect(trigger.locator('[data-menu-indicator]')).toBeHidden();

	if (!javaScriptEnabled) {
		await trigger.click();
		await expect(signOut).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(signOut).toBeHidden();
		return;
	}

	await page.setViewportSize({ width: 1024, height: 800 });
	await expect(signedInRegion.locator('site-account:defined')).toHaveCount(1);
	await expect(trigger).toHaveAttribute('aria-expanded', 'false');

	await page.evaluate(() => {
		const host = document.querySelector('[aria-labelledby="site-account-signed-in"] site-account');
		/** @type {boolean[]} */
		const events = [];
		Object.assign(window, { __siteAccountEvents: events });
		host?.addEventListener('site-account-toggle', (event) => {
			events.push(/** @type {CustomEvent<{ open: boolean }>} */ (event).detail.open);
		});
	});

	await trigger.focus();
	await trigger.press('ArrowDown');
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');
	await expect(accountLink).toBeFocused();
	const triggerBox = await trigger.boundingBox();
	const menuBox = await signedInRegion.locator('[popover]').boundingBox();
	if (!triggerBox || !menuBox) { throw new Error('Expected trigger and open popover bounding boxes'); }
	expect(Math.abs(menuBox.x - triggerBox.x)).toBeLessThanOrEqual(8);
	const gapAbove = triggerBox.y - (menuBox.y + menuBox.height);
	const gapBelow = menuBox.y - (triggerBox.y + triggerBox.height);
	const edgeGap = Math.max(gapAbove, gapBelow);
	expect(edgeGap).toBeGreaterThanOrEqual(0);
	expect(edgeGap).toBeLessThan(48);
	await page.keyboard.press('Escape');
	await expect(trigger).toHaveAttribute('aria-expanded', 'false');
	await expect.poll(() => {
		return page.evaluate(() => { return /** @type {Window & { __siteAccountEvents?: boolean[] }} */ (window).__siteAccountEvents; });
	}).toEqual([true, false]);

	const signedOutTrigger = signedOutRegion.getByRole('button', { name: 'Account menu for signed-out visitor', exact: true });
	await signedOutTrigger.click();
	await expect(signedOutRegion.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
	await expect(signedOutRegion.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
	await page.keyboard.press('Escape');
});

test('Site Account adapts to host theme tokens without per-app overrides', { tag: '@once' }, async ({ page }) => {
	await page.goto(paths.siteAccount);
	const styles = await page.evaluate(async () => {
		await customElements.whenDefined('site-account');
		/** @param {Record<string, string>} tokens */
		const measureTheme = async (tokens) => {
			const host = document.createElement('div');
			for (const [key, value] of Object.entries(tokens)) {
				host.style.setProperty(key, value);
			}
			const widget = document.createElement('site-account');
			const nav = document.createElement('nav');
			const trigger = document.createElement('button');
			trigger.type = 'button';
			const avatar = document.createElement('span');
			avatar.setAttribute('data-avatar', '');
			const identity = document.createElement('span');
			identity.setAttribute('data-identity', '');
			const name = document.createElement('strong');
			name.textContent = 'Test User';
			const handle = document.createElement('span');
			handle.textContent = '@test';
			identity.append(name, handle);
			trigger.append(avatar, identity);
			const menu = document.createElement('div');
			menu.setAttribute('popover', '');
			const link = document.createElement('a');
			link.href = '#';
			link.textContent = 'Your account';
			menu.append(link);
			nav.append(trigger, menu);
			widget.append(nav);
			host.append(widget);
			document.body.append(host);

			const restingBg = getComputedStyle(trigger).backgroundColor;
			const restingColor = getComputedStyle(trigger).color;
			const handleColor = getComputedStyle(handle).color;
			const avatarBg = getComputedStyle(avatar).backgroundColor;
			const avatarColor = getComputedStyle(avatar).color;
			const menuBg = getComputedStyle(menu).backgroundColor;
			const menuBorder = getComputedStyle(menu).borderTopColor;
			const itemColor = getComputedStyle(link).color;
			const itemRadius = Number.parseFloat(getComputedStyle(link).borderTopLeftRadius);

			menu.showPopover();
			await new Promise((resolve) => { requestAnimationFrame(() => { requestAnimationFrame(resolve); }); });
			await Promise.all(trigger.getAnimations().map((animation) => { return animation.finished; }));
			const openBg = getComputedStyle(trigger).backgroundColor;
			menu.hidePopover();

			host.remove();
			return {
				restingBg,
				openBg,
				restingColor,
				handleColor,
				avatarBg,
				avatarColor,
				menuBg,
				menuBorder,
				itemColor,
				itemRadius,
			};
		};
		return {
			warm: await measureTheme({
				'color-scheme': 'light',
				'--color-surface': 'rgb(255, 249, 238)',
				'--color-text': 'rgb(61, 57, 48)',
				'--color-accent': 'rgb(56, 95, 73)',
				'--radius': '12px',
			}),
			dark: await measureTheme({
				'color-scheme': 'dark',
				'--color-surface': 'rgb(40, 34, 48)',
				'--color-text': 'rgb(245, 237, 248)',
				'--color-accent': 'rgb(213, 175, 245)',
				'--radius': '100px',
			}),
		};
	});

	expect(styles.warm.restingBg).toBe('rgb(255, 249, 238)');
	expect(styles.warm.restingColor).toBe('rgb(61, 57, 48)');
	expect(styles.warm.avatarColor).toBe('rgb(56, 95, 73)');
	expect(styles.warm.menuBg).toBe('rgb(255, 249, 238)');
	expect(styles.warm.itemColor).toBe('rgb(61, 57, 48)');
	expect(styles.warm.handleColor).not.toBe(styles.warm.restingColor);
	expect(styles.warm.openBg).not.toBe(styles.warm.restingBg);

	expect(styles.dark.restingBg).toBe('rgb(40, 34, 48)');
	expect(styles.dark.restingColor).toBe('rgb(245, 237, 248)');
	expect(styles.dark.avatarColor).toBe('rgb(213, 175, 245)');
	expect(styles.dark.menuBg).toBe('rgb(40, 34, 48)');
	expect(styles.dark.itemColor).toBe('rgb(245, 237, 248)');
	expect(styles.dark.handleColor).not.toBe(styles.dark.restingColor);
	expect(styles.dark.openBg).not.toBe(styles.dark.restingBg);

	expect(styles.warm.handleColor).not.toBe(styles.dark.handleColor);
	expect(styles.warm.avatarBg).not.toBe(styles.dark.avatarBg);
	expect(styles.warm.menuBorder).not.toBe(styles.dark.menuBorder);
	expect(styles.dark.itemRadius).toBeLessThanOrEqual(12);
});
