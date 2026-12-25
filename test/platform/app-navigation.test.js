import { chromium } from '@playwright/test';
import { test, expect, signIn } from '../shared/auth.js';
import { paths, routes } from '../../shared/routes.js';

test('installed Jessages keeps About inside and opens site and app links separately', { tag: '@js' }, async ({ baseURL, isMobile, viewport, hasTouch, userAgent, identities }) => {
	// Chrome's PWA commands require a non-incognito profile and the full browser.
	const context = await chromium.launchPersistentContext('', {
		channel: 'chromium', headless: true, isMobile, viewport, hasTouch, userAgent,
		args: ['--disable-quic'],
	});
	try {
		const [browserTab] = context.pages();
		const cleanup = await context.newCDPSession(browserTab);
		const app = await context.newPage();
		const session = await context.newCDPSession(app);
		const manifestId = new URL(paths.messages, baseURL).href;
		const rainbow = new URL(paths.rainbow, baseURL).href;
		/** @type {string[]} */
		const installed = [];
		/** @param {string} id */
		async function install(id) {
			await app.goto(id);
			await session.send('PWA.install', { manifestId: id });
			installed.push(id);
		}
		try {
			await install(rainbow);
			await install(manifestId);
			await session.send('PWA.changeAppUserSettings', { manifestId: rainbow, displayMode: 'standalone', linkCapturing: true });
			await signIn(app, await identities.owner());
			await session.send('PWA.openCurrentPageInApp', { manifestId });
			await app.getByRole('link', { name: 'About Jessages' }).click();
			await expect(app).toHaveURL(new URL(paths.messagesDocs, baseURL).href);
			const opened = context.waitForEvent('page');
			await app.getByRole('link', { name: 'All apps' }).press('Enter');
			const tab = await opened;
			await expect(tab.getByRole('heading', { level: 1 })).toHaveText(routes.apps.heading);
			expect(await tab.evaluate(() => { return matchMedia('(display-mode: browser)').matches; })).toBe(true);
			await expect(app.getByRole('heading', { level: 1 })).toHaveText(routes.messagesDocs.heading);
			await app.getByRole('link', { name: 'Open Jessages' }).click();
			await expect(app).toHaveURL(manifestId);
			const home = context.waitForEvent('page');
			await app.getByRole('button', { name: /^Account menu for / }).click();
			await app.getByRole('link', { name: 'Back to jessehattabaugh.com' }).click();
			await expect((await home).getByRole('heading', { level: 1 })).toHaveText(routes.home.heading);
			await expect(app).toHaveURL(manifestId);

			const destination = `${rainbow}?source=${crypto.randomUUID()}#main`;
			await app.getByRole('link', { name: 'New post' }).click();
			const dialog = app.getByRole('dialog', { name: 'New post', exact: true });
			await dialog.getByLabel('What’s happening?', { exact: true }).fill(destination);
			await dialog.getByRole('button', { name: 'Post', exact: true }).click();
			const link = app.getByRole('link', { name: destination, exact: true });
			await expect(link).toBeVisible();
			const otherApp = context.waitForEvent('page');
			await link.click();
			const other = await otherApp;
			await expect(other).toHaveURL(destination);
			await expect(other.getByRole('heading', { level: 1 })).toHaveText(routes.rainbow.heading);
			// Chrome can move the new tab into the receiving app after navigation commits.
			await expect.poll(() => {
				return other.evaluate(() => { return matchMedia('(display-mode: standalone)').matches; });
			}).toBe(true);
			await expect(app.getByRole('heading', { level: 1 })).toHaveText(routes.messages.heading);
		} finally {
			await Promise.all(installed.map((id) => { return cleanup.send('PWA.uninstall', { manifestId: id }); }));
		}
	} finally {
		await context.close();
	}
});
