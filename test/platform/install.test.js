import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('apps gallery omits install controls and lets each app present its own without instructions', async ({ page }) => {
	await page.goto(paths.apps);
	await expect(page.locator('install')).toHaveCount(0);
	await expect(page.getByRole('link', { name: /Install/ })).toHaveCount(0);
	await page.getByRole('link', { name: 'Open Crunch Time', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Crunch Time', exact: true })).toBeVisible();
	await expect(page.locator('#install')).toHaveCount(0);
});

test('app install button stays hidden unless the browser can install it and triggers the prompt on click', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.crunch);
	await expect(page.locator('#install')).toHaveCount(0);
	const installButton = page.getByRole('button', { name: 'Install app', exact: true });
	if (!javaScriptEnabled) {
		await expect(installButton).toBeHidden();
		await expect(page.locator('footer install')).toBeVisible();
		const fallbackLink = page.locator('footer install > a[data-install-instructions]');
		await expect(fallbackLink).toHaveAttribute('href', paths.install);
		await expect(fallbackLink).toHaveText('Install app');
		// Native <install> hides its light-DOM fallback in supporting browsers, so verify the icon contract directly.
		await expect(fallbackLink.locator('svg use')).toHaveAttribute('href', `${paths.appInstall}icons.svg#install`);
		return;
	}
	const hasNative = await page.evaluate(() => { return 'HTMLInstallElement' in window; });
	const hasWebInstall = await page.evaluate(() => { return typeof /** @type {Navigator & { install?: unknown }} */ (navigator).install === 'function'; });
	if (!hasNative && !hasWebInstall) {
		await expect(installButton).toBeHidden();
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
		await expect(installButton).toBeVisible();
		await installButton.click();
		await expect(page.locator('html')).toHaveAttribute('data-install-prompted', 'true');
		await expect(installButton).toBeHidden();
	}
	if (!hasWebInstall) {
		await page.goto(paths.messages);
		const installLink = page.getByRole('complementary', { name: 'Jessages toolbar' }).getByRole('link', { name: 'Install app', exact: true });
		await expect(installLink).toBeVisible();
		await expect(installLink).toHaveAttribute('href', `${paths.install}#chrome`);
		await installLink.click();
		await expect(page.getByRole('heading', { name: 'Install Web Apps', level: 1, exact: true })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Chrome', level: 2, exact: true })).toBeVisible();
	}
});

/** @param {import('@playwright/test').Locator} control */
async function expectReadableHover(control) {
	await control.hover();
	const colors = await control.evaluate(async (el) => {
		await Promise.allSettled(el.getAnimations().map((animation) => { return animation.finished; }));
		const style = getComputedStyle(el);
		return { color: style.color, backgroundColor: style.backgroundColor };
	});
	expect(colors.color).not.toBe(colors.backgroundColor);
}

/** @param {import('@playwright/test').Locator} control */
async function expectBottomRightAndReadableHover(control) {
	await expect(control).toBeVisible();
	const viewport = control.page().viewportSize();
	if (!viewport) { throw new Error('Expected viewport size'); }
	const box = await control.boundingBox();
	if (!box) { throw new Error('Expected install control bounding box'); }
	expect(box.x + box.width).toBeGreaterThanOrEqual(viewport.width - 40);
	expect(box.y + box.height).toBeGreaterThanOrEqual(viewport.height - 40);
	await expectReadableHover(control);
}

/**
 * Verify Jessages's guest prompt sits at the top of the center feed, and its page counter and install control align horizontally with `site-account`.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} installControl
 */
async function expectMessagesSidebarInline(page, installControl) {
	await expect(page.locator('body > footer')).toHaveCount(0);
	const toolbar = page.getByRole('complementary', { name: 'Jessages toolbar', exact: true });
	const sidebar = page.getByRole('complementary', { name: 'More', exact: true });
	const cta = page.getByRole('region', { name: 'Message Jesse', exact: true });
	const feed = page.getByRole('region', { name: 'Public feed', exact: true });
	const account = page.locator('site-account');
	const footer = sidebar.locator('footer');
	const timeline = page.locator('[data-timeline]');
	const counter = footer.locator('web-counter');
	await expect(cta).toBeVisible();
	await expect(counter).toBeVisible();
	await expect(installControl).toBeVisible();
	await expect(footer).toHaveCSS('border-top-width', '1px');
	await expect(footer).toHaveCSS('border-top-style', 'solid');
	await expect(account).toHaveCSS('border-top-width', '1px');
	await expect(account).toHaveCSS('border-top-style', 'solid');
	await expect(timeline).toHaveCSS('border-left-width', '1px');
	await expect(timeline).toHaveCSS('border-right-width', '1px');
	const toolbarBox = await toolbar.boundingBox();
	const sidebarBox = await sidebar.boundingBox();
	const ctaBox = await cta.boundingBox();
	const feedBox = await feed.boundingBox();
	const accountBox = await account.boundingBox();
	const footerBox = await footer.boundingBox();
	const timelineBox = await timeline.boundingBox();
	const counterBox = await counter.boundingBox();
	const installBox = await installControl.boundingBox();
	if (!toolbarBox || !sidebarBox || !ctaBox || !feedBox || !accountBox || !footerBox || !timelineBox || !counterBox || !installBox) {
		throw new Error('Expected toolbar, sidebar, CTA, feed, account, footer, timeline, counter, and install bounding boxes');
	}
	expect(ctaBox.x).toBeGreaterThanOrEqual(toolbarBox.x + toolbarBox.width - 1);
	expect(ctaBox.y + ctaBox.height).toBeLessThanOrEqual(feedBox.y + 1);
	expect(Math.abs(accountBox.y - footerBox.y)).toBeLessThanOrEqual(1);
	expect(timelineBox.y + timelineBox.height).toBeGreaterThanOrEqual(footerBox.y - 1);
	const accountCenterY = accountBox.y + accountBox.height / 2;
	for (const box of [counterBox, installBox]) {
		expect(box.x).toBeGreaterThanOrEqual(sidebarBox.x - 1);
		expect(box.x + box.width).toBeLessThanOrEqual(sidebarBox.x + sidebarBox.width + 1);
		expect(Math.abs(box.y + box.height / 2 - accountCenterY)).toBeLessThanOrEqual(20);
		expect(box.y + box.height).toBeLessThanOrEqual(accountBox.y + accountBox.height + 10);
	}
	await expectReadableHover(installControl);
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} appPath
 * @param {'light' | 'dark'} colorScheme
 */
async function checkNativeCornerInstall(page, appPath, colorScheme) {
	await page.emulateMedia({ colorScheme });
	await page.goto(appPath);
	if (appPath === paths.messages) {
		const corner = page.getByRole('complementary', { name: 'More', exact: true }).locator('footer install');
		await expectMessagesSidebarInline(page, corner);
		await expect.poll(async () => {
			return corner.evaluate((el) => {
				const installEl = /** @type {HTMLElement & { isValid?: boolean, invalidReason?: string }} */ (el);
				return { isValid: installEl.isValid, invalidReason: installEl.invalidReason };
			});
		}).toEqual({ isValid: true, invalidReason: '' });
		if (colorScheme === 'light') {
			await page.setViewportSize({ width: 900, height: 800 });
			try {
				await expectMessagesSidebarInline(page, corner);
				await expect.poll(async () => {
					return corner.evaluate((el) => {
						const installEl = /** @type {HTMLElement & { isValid?: boolean, invalidReason?: string }} */ (el);
						return { isValid: installEl.isValid, invalidReason: installEl.invalidReason };
					});
				}).toEqual({ isValid: true, invalidReason: '' });
			} finally {
				await page.setViewportSize({ width: 1280, height: 720 });
			}
		}
		return;
	}
	const corner = page.getByRole('contentinfo').locator('install');
	await expectBottomRightAndReadableHover(corner);
	await expect.poll(async () => {
		return corner.evaluate((el) => {
			const installEl = /** @type {HTMLElement & { isValid?: boolean, invalidReason?: string }} */ (el);
			return { isValid: installEl.isValid, invalidReason: installEl.invalidReason };
		});
	}).toEqual({ isValid: true, invalidReason: '' });
}

/**
 * @param {import('@playwright/test').Page} fallbackPage
 * @param {string} appPath
 */
async function checkFallbackCornerInstall(fallbackPage, appPath) {
	await fallbackPage.goto(appPath);
	await fallbackPage.evaluate(() => {
		const event = new Event('beforeinstallprompt', { cancelable: true });
		Object.assign(event, {
			prompt: () => { return Promise.resolve(); },
			userChoice: Promise.resolve({ outcome: 'dismissed' }),
		});
		window.dispatchEvent(event);
	});
	if (appPath === paths.messages) {
		await expect(fallbackPage.locator('footer install')).toBeHidden();
		const sidebarButton = fallbackPage.getByRole('complementary', { name: 'More', exact: true }).getByRole('button', { name: 'Install app', exact: true });
		await expectMessagesSidebarInline(fallbackPage, sidebarButton);
		await expect(sidebarButton.locator('svg')).toBeVisible();
		const toolbarButton = fallbackPage.getByRole('complementary', { name: 'Jessages toolbar' }).getByRole('button', { name: 'Install app', exact: true });
		await expect(toolbarButton).toBeVisible();
		await expect(toolbarButton.locator('svg')).toBeVisible();
		await expectReadableHover(toolbarButton);
		return;
	}
	await expect(fallbackPage.locator('footer install')).toBeHidden();
	const footerButton = fallbackPage.getByRole('contentinfo').getByRole('button', { name: 'Install app', exact: true });
	await expectBottomRightAndReadableHover(footerButton);
	await expect(footerButton.locator('svg')).toBeVisible();
}

test('all apps show a valid bottom-right install button with readable hover text', { tag: '@once' }, async ({ page, browser }, testInfo) => {
	const appPaths = [paths.crunch, paths.rainbow, paths.lightsfinder, paths.messages];
	const hasNative = await page.evaluate(() => { return 'HTMLInstallElement' in window; });

	if (hasNative) {
		/** @type {Array<{ appPath: string, colorScheme: 'light' | 'dark' }>} */
		const nativeCases = [
			{ appPath: paths.crunch, colorScheme: 'light' },
			{ appPath: paths.rainbow, colorScheme: 'light' },
			{ appPath: paths.lightsfinder, colorScheme: 'dark' },
			{ appPath: paths.messages, colorScheme: 'light' },
			{ appPath: paths.messages, colorScheme: 'dark' },
		];
		await nativeCases.reduce((chain, { appPath, colorScheme }) => {
			return chain.then(() => { return checkNativeCornerInstall(page, appPath, colorScheme); });
		}, Promise.resolve());
	}

	const fallbackContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const fallbackPage = await fallbackContext.newPage();
		await fallbackPage.addInitScript(() => {
			delete /** @type {Window & { HTMLInstallElement?: unknown }} */ (window).HTMLInstallElement;
		});
		await appPaths.reduce((chain, appPath) => {
			return chain.then(() => { return checkFallbackCornerInstall(fallbackPage, appPath); });
		}, Promise.resolve());
	} finally {
		await fallbackContext.close();
	}
});
