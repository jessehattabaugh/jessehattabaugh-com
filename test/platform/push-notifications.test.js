import { chromium } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect, authenticate, signOutOfJessages, signIn } from '../shared/auth.js';
import { previewDatabase } from '../shared/database.js';
import { deleteRainbowSubscription } from '../../server/apps/rainbow-hour/data.js';
import { deleteFeedPushSubscription } from '../../server/apps/messages/data.js';

// Real PushManager and real push service. No forged subscriptions or API mocks.
// Chromium rejects PushManager.subscribe() in incognito contexts and headless
// shell lacks push support, so this suite uses an isolated persistent profile.
// Subscribe assertions wait up to 60s to accommodate Chromium's ~25s GCM retry
// backoff on transient PHONE_REGISTRATION_ERROR responses.
const test = /** @type {typeof base} */ (/** @type {any} */ (base).extend({
	context: async (
		/** @type {{ baseURL?: string, viewport?: { width: number, height: number } | null, userAgent?: string, deviceScaleFactor?: number, isMobile?: boolean, hasTouch?: boolean }} */
		{ baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch },
		/** @type {(value: import('@playwright/test').BrowserContext) => Promise<void>} */
		use,
	) => {
		const userDataDir = await mkdtemp(join(tmpdir(), 'pw-push-'));
		const context = await chromium.launchPersistentContext(userDataDir, {
			channel: 'chromium',
			headless: true,
			baseURL,
			viewport,
			userAgent,
			deviceScaleFactor,
			isMobile,
			hasTouch,
			permissions: ['notifications'],
			args: ['--disable-quic'],
		});
		try {
			await use(context);
		} finally {
			await context.close();
			await rm(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
		}
	},
	page: async (
		/** @type {{ context: import('@playwright/test').BrowserContext }} */
		{ context },
		/** @type {(value: import('@playwright/test').Page) => Promise<void>} */
		use,
	) => {
		const page = context.pages()[0] ?? await context.newPage();
		await use(page);
	},
}));

test.skip(process.env.E2E_PUSH_FLOW !== '1', 'Opt in with E2E_PUSH_FLOW=1; this suite exercises persistent Chromium profiles and live push-service delivery.');

test('sending a verified message notifies the admin once', { tag: '@js' }, async ({ page, context, browser, identities }, testInfo) => {
	test.setTimeout(120000);
	const owner = await identities.owner();
	const visitor = identities.create();
	const message = `Verified sender ${randomUUID()}`;
	await context.grantPermissions(['notifications']);
	await signIn(page, owner);
	await page.getByRole('button', { name: 'Enable message notifications', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Disable notifications', exact: true })).toBeVisible({ timeout: 60000 });
	const visitorContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const notifications = () => { return page.evaluate(async (marker) => {
			const registration = await navigator.serviceWorker.getRegistration();
			return (await registration?.getNotifications() ?? []).filter((notification) => {
				return notification.title === 'Jessages' && notification.body.includes(marker);
			}).map((notification) => { return notification.body; });
		}, message); };
		expect(await notifications()).toEqual([]);
		const visitorPage = await visitorContext.newPage();
		await signIn(visitorPage, visitor);
		await visitorPage.getByRole('link', { name: 'New message', exact: true }).click();
		const visitorDialog = visitorPage.getByRole('dialog', { name: 'New message', exact: true });
		await visitorDialog.getByLabel('Send a message to Jesse', { exact: true }).fill(message);
		await visitorDialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		await expect(visitorPage.getByText(message, { exact: true })).toBeVisible();
		await expect.poll(notifications, { timeout: 30000 }).toEqual([expect.stringContaining(message)]);
		expect(await notifications()).toHaveLength(1);
	} finally {
		await visitorContext.close();
		await page.evaluate(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			for (const notification of await registration?.getNotifications() ?? []) { notification.close(); }
			await (await registration?.pushManager.getSubscription())?.unsubscribe();
		});
	}
});

test('a long Unicode reply delivers a notification preview and preserves the full message', { tag: '@js' }, async ({ page, context, browser, identities }, testInfo) => {
	test.setTimeout(120000);
	const visitor = identities.create();
	const owner = await identities.owner();
	const marker = `Long reply ${randomUUID()}`;
	const message = `${marker} ${'🌈'.repeat(4900)}`;
	await context.grantPermissions(['notifications']);
	await signIn(page, visitor);
	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		await page.getByRole('button', { name: 'Enable message notifications', exact: true }).click();
		await expect(page.getByRole('button', { name: 'Disable notifications', exact: true })).toBeVisible({ timeout: 60000 });
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		await ownerPage.getByRole('navigation', { name: 'Conversations', exact: true }).getByRole('link', { name: visitor.name, exact: true }).click();
		await ownerPage.getByLabel('Message', { exact: true }).fill(message);
		await ownerPage.getByRole('button', { name: 'Send', exact: true }).click();
		// Read the real browser's visible notifications, not a synthetic push event
		// or intercepted API response. Oversized ciphertext never reaches this UI.
		await expect.poll(() => { return page.evaluate(async (prefix) => {
			const registration = await navigator.serviceWorker.getRegistration();
			const notifications = await registration?.getNotifications() ?? [];
			return notifications.some((notification) => { return notification.title === 'Jessages' && notification.body.includes(prefix); });
		}, marker);}, { timeout: 30000 }).toBe(true);
		await page.getByRole('navigation', { name: 'Feed views', exact: true }).getByRole('link', { name: 'My messages', exact: true }).click();
		await page.getByRole('link', { name: 'Refresh messages', exact: true }).click();
		await expect(page.getByRole('list', { name: 'Messages', exact: true }).getByText(message, { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Disable notifications', exact: true }).click();
		await expect(page.getByRole('button', { name: 'Enable message notifications', exact: true })).toBeVisible();
	} finally {
		await ownerContext.close();
		await page.evaluate(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			for (const notification of await registration?.getNotifications() ?? []) { notification.close(); }
			await (await registration?.pushManager.getSubscription())?.unsubscribe();
		});
	}
});

test('message notifications can be enabled, disabled, and enabled again', { tag: '@js' }, async ({ page, context, identities }) => {
	test.setTimeout(150000);
	await context.grantPermissions(['notifications']);
	await signIn(page, identities.create());
	const enable = page.getByRole('button', { name: 'Enable message notifications', exact: true });
	await expect(enable).toBeVisible();
	const disable = page.getByRole('button', { name: 'Disable notifications', exact: true });
	try {
		await enable.click();
		await expect(disable).toBeVisible({ timeout: 60000 });
		// The same browser endpoint must not masquerade as enabled for a new
		// account. Explicit enable transfers it; reloading confirms server state.
		await signOutOfJessages(page);
		await signIn(page, identities.create());
		await expect(enable).toBeEnabled();
		await enable.click();
		await expect(disable).toBeVisible({ timeout: 60000 });
		await page.reload();
		await expect(disable).toBeEnabled();
		await disable.click();
		await expect(enable).toBeVisible();
		await enable.click();
		await expect(disable).toBeVisible({ timeout: 60000 });
		await disable.click();
		await expect(enable).toBeVisible();
	} finally {
		await page.evaluate(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			const subscription = await registration?.pushManager.getSubscription();
			if (subscription) { await subscription.unsubscribe(); }
		});
	}
});

test('rainbow alerts work anonymously, persist across sign-in and sign-out, and unsubscribe cleanly', { tag: '@js' }, async ({ page, context, identities }) => {
	test.setTimeout(120000);
	await context.grantPermissions(['notifications']);
	await page.goto('/apps/rainbow-hour/');
	await expect(page.getByText('Enable Notifications', { exact: true })).toHaveCount(0);
	await page.getByRole('link', { name: 'Manually input latitude/longitude', exact: true }).click();
	await page.getByLabel('Latitude', { exact: true }).fill('40.7128');
	await page.getByLabel('Longitude', { exact: true }).fill('-74.006');
	await page.getByRole('button', { name: 'Check this location', exact: true }).click();
	const enable = page.getByRole('button', { name: 'Enable Notifications', exact: true });
	await expect(enable).toBeVisible({ timeout: 20000 });
	await expect(page.locator('[data-notifications-header] push-subscription form button svg')).toHaveCount(1);
	try {
		await enable.click();
		const disable = page.getByRole('button', { name: 'Disable notifications', exact: true });
		await expect(disable).toBeVisible({ timeout: 60000 });
		const activeEndpoint = await page.evaluate(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			return (await registration?.pushManager.getSubscription())?.endpoint ?? '';
		});
		expect(activeEndpoint).not.toBe('');
		const db = await previewDatabase();
		const anonRow = await db.prepare('SELECT user_id FROM rainbow_subscriptions WHERE endpoint = ?').bind(activeEndpoint).first();
		expect(anonRow?.user_id).toBeNull();

		// Signing in keeps the active anonymous endpoint enabled and updatable without a 404.
		await authenticate(page, identities.create());
		await page.goto('/apps/rainbow-hour/');
		await expect(disable).toBeVisible({ timeout: 20000 });

		// Observe and gate the real <push-subscription>.syncFields() network request without mocking responses.
		/** @param {import('@playwright/test').Request} request */
		const parsePushForm = async (request) => {
			const buf = request.postDataBuffer();
			if (!buf) { return null; }
			try {
				return await new Response(new Uint8Array(buf), {
					headers: { 'content-type': request.headers()['content-type'] ?? '' },
				}).formData();
			} catch {
				return null;
			}
		};
		/** @type {() => void} */
		let releaseFirst = () => { /* noop */ };
		const firstUpdateGate = new Promise((resolve) => {
			releaseFirst = () => { resolve(undefined); };
		});
		/** @type {string[]} */
		const sentThresholds = [];
		/** @type {Set<import('@playwright/test').Request>} */
		const inFlight = new Set();
		let maxConcurrent = 0;
		let completed = 0;
		/** @param {import('@playwright/test').Request} request */
		const onTrackedEnd = (request) => {
			if (!inFlight.delete(request)) { return; }
			completed += 1;
		};
		page.on('requestfinished', onTrackedEnd);
		page.on('requestfailed', onTrackedEnd);
		await page.route('**/apps/rainbow-hour/push', async (route) => {
			const request = route.request();
			if (request.method() !== 'POST') {
				await route.continue();
				return;
			}
			const form = await parsePushForm(request);
			if (String(form?.get('operation') ?? '') !== 'update') {
				await route.continue();
				return;
			}
			const isFirst = sentThresholds.length === 0;
			sentThresholds.push(String(form?.get('threshold') ?? ''));
			inFlight.add(request);
			maxConcurrent = Math.max(maxConcurrent, inFlight.size);
			if (isFirst) {
				await firstUpdateGate;
			}
			await route.continue();
		});
		try {
			await page.getByRole('link', { name: 'Frequent 45%', exact: true }).click();
			await expect.poll(() => { return sentThresholds; }, { timeout: 10000 }).toEqual(['45']);
			await page.getByRole('link', { name: 'Balanced 70%', exact: true }).click();
			await page.getByRole('link', { name: 'Infrequent 85%', exact: true }).click();
			releaseFirst();
			await expect.poll(() => { return { completed, inFlight: inFlight.size }; }, { timeout: 20000 }).toEqual({ completed: 2, inFlight: 0 });
		} finally {
			releaseFirst();
			await page.unroute('**/apps/rainbow-hour/push');
			page.off('requestfinished', onTrackedEnd);
			page.off('requestfailed', onTrackedEnd);
		}
		expect(maxConcurrent).toBe(1);
		expect(sentThresholds).toEqual(['45', '85']);
		expect(await page.evaluate(() => {
			return JSON.parse(localStorage.getItem('rainbow-hour:push-location') ?? '{}').scoreThreshold;
		})).toBe(85);
		await expect.poll(async () => {
			const row = await db.prepare('SELECT score_threshold FROM rainbow_subscriptions WHERE endpoint = ?').bind(activeEndpoint).first();
			return row ? Number(row.score_threshold) : null;
		}, { timeout: 20000 }).toBe(85);

		// Signing out also preserves the active endpoint toggle state.
		await context.clearCookies();
		await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006');
		await expect(disable).toBeVisible({ timeout: 20000 });
		await disable.click();
		await expect(enable).toBeVisible();

		/** @type {string[]} */
		const postDisableMutations = [];
		page.on('request', async (request) => {
			if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/apps/rainbow-hour/push') {
				return;
			}
			const form = await parsePushForm(request);
			const op = String(form?.get('operation') ?? 'unknown');
			if (op !== 'status') {
				postDisableMutations.push(op);
			}
		});
		await page.getByRole('link', { name: 'Frequent 45%', exact: true }).click();
		await expect(page).toHaveURL(/threshold=45/);
		expect(postDisableMutations).toEqual([]);
		expect(await db.prepare('SELECT score_threshold FROM rainbow_subscriptions WHERE endpoint = ?').bind(activeEndpoint).first()).toBeNull();
	} finally {
		// Real browser subscription cleanup even if an assertion above failed.
		const endpoint = await page.evaluate(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			const subscription = await registration?.pushManager.getSubscription();
			if (subscription) { await subscription.unsubscribe(); }
			return subscription?.endpoint;
		});
		if (endpoint) { await deleteRainbowSubscription(await previewDatabase(), endpoint); }
	}
});

test('publishing an owner post pushes a notification to anonymous Jessages subscribers', { tag: '@js' }, async ({ page, context, browser, identities }, testInfo) => {
	test.setTimeout(120000);
	const owner = await identities.owner();
	const marker = `Broadcast ${randomUUID()}`;
	await context.grantPermissions(['notifications']);
	await page.goto('/apps/messages/');
	const enable = page.getByRole('button', { name: 'Enable notifications', exact: true });
	await expect(enable).toBeVisible();
	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		await enable.click();
		await expect(page.getByRole('button', { name: 'Disable notifications', exact: true })).toBeVisible({ timeout: 60000 });
		const ownerPage = await ownerContext.newPage();
		await signIn(ownerPage, owner);
		await ownerPage.getByRole('link', { name: 'New post', exact: true }).click();
		const ownerDialog = ownerPage.getByRole('dialog', { name: 'New post', exact: true });
		await ownerDialog.getByLabel('What’s happening?', { exact: true }).fill(marker);
		await ownerDialog.getByRole('button', { name: 'Post', exact: true }).click();
		await expect.poll(() => { return page.evaluate(async (prefix) => {
			const registration = await navigator.serviceWorker.getRegistration();
			const notifications = await registration?.getNotifications() ?? [];
			return notifications.some((notification) => { return notification.title === 'Jessages' && notification.body.includes(prefix); });
		}, marker); }, { timeout: 30000 }).toBe(true);
	} finally {
		await ownerContext.close();
		const endpoint = await page.evaluate(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			for (const notification of await registration?.getNotifications() ?? []) { notification.close(); }
			const subscription = await registration?.pushManager.getSubscription();
			if (subscription) { await subscription.unsubscribe(); }
			return subscription?.endpoint;
		});
		if (endpoint) { await deleteFeedPushSubscription(await previewDatabase(), endpoint); }
	}
});

test('browsers that deny notifications hide the enable button and link to setup instructions', { tag: '@js' }, async ({ page, context, identities, baseURL }) => {
	test.setTimeout(120000);
	const cdp = await context.newCDPSession(page);
	await cdp.send('Browser.setPermission', {
		origin: new URL(baseURL ?? '').origin,
		permission: { name: 'notifications' },
		setting: 'denied',
	});

	await page.goto('/apps/messages/');
	await expect(page.getByRole('button', { name: 'Enable notifications', exact: true })).toBeHidden();
	const instructions = page.getByRole('link', { name: 'Enable notifications', exact: true });
	await expect(instructions).toBeVisible({ timeout: 20000 });
	await expect(instructions).toHaveAttribute('href', '/apps/notifications/#chrome');
	await instructions.click();
	await expect(page.getByRole('heading', { name: 'Enable Push Notifications', level: 1, exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Chrome', level: 2, exact: true })).toBeVisible();

	await authenticate(page, identities.create());
	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006');
	const rainbowInstructions = page.getByRole('link', { name: 'Enable Notifications', exact: true });
	const enable = page.getByRole('button', { name: 'Enable Notifications', exact: true });
	await expect(rainbowInstructions).toBeVisible({ timeout: 20000 });
	await expect(rainbowInstructions).toHaveAttribute('href', '/apps/notifications/#chrome');
	await expect(enable).toBeHidden();

	try {
		await cdp.send('Browser.setPermission', {
			origin: new URL(baseURL ?? '').origin,
			permission: { name: 'notifications' },
			setting: 'granted',
		});
		await expect(rainbowInstructions).toBeHidden({ timeout: 20000 });
		await expect(enable).toBeVisible();
		await expect(enable).toBeEnabled();
		await enable.click();
		await expect(page.getByRole('button', { name: 'Disable notifications', exact: true })).toBeVisible({ timeout: 60000 });
	} finally {
		const endpoint = await page.evaluate(async () => {
			const registration = await navigator.serviceWorker.getRegistration();
			const subscription = await registration?.pushManager.getSubscription();
			if (subscription) { await subscription.unsubscribe(); }
			return subscription?.endpoint;
		});
		if (endpoint) { await deleteRainbowSubscription(await previewDatabase(), endpoint); }
	}
});

test('incognito push service rejection hides the enable button and links to setup instructions', { tag: '@js' }, async ({ browser, identities }, testInfo) => {
	test.setTimeout(120000);
	const incognito = await browser.newContext({ ...testInfo.project.use, permissions: ['notifications'] });
	try {
		const incognitoPage = await incognito.newPage();
		await signIn(incognitoPage, identities.create());

		const msgEnable = incognitoPage.getByRole('button', { name: 'Enable message notifications', exact: true });
		const msgLink = incognitoPage.getByRole('link', { name: 'Enable message notifications', exact: true });
		await expect(msgEnable.or(msgLink)).toBeVisible({ timeout: 20000 });
		if (await msgLink.isVisible()) {
			await expect(msgLink).toHaveAttribute('href', '/apps/notifications/#chrome');
			await msgLink.click();
		} else {
			await msgEnable.click();
		}
		await expect(incognitoPage).toHaveURL(/\/apps\/notifications\/#chrome$/, { timeout: 30000 });
		await expect(incognitoPage.getByRole('heading', { name: 'Enable Push Notifications', level: 1, exact: true })).toBeVisible();
		await expect(incognitoPage.getByText(/Registration failed/)).toHaveCount(0);
	} finally {
		await incognito.close();
	}
});
