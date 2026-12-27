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
