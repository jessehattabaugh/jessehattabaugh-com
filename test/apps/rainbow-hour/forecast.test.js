import { test, expect } from '@playwright/test';
import { openSkyDetails, expectImagesLoaded } from './fixtures.js';

// No weather fixtures or intercepted requests: use the deployed Worker and live
// Open-Meteo. Both a forecast verdict and the documented service-unavailable
// alert are legitimate outcomes alongside Rainbow Hour timing.
test('initial page hides coordinate inputs and notifications until a location is provided', async ({ page, javaScriptEnabled }) => {
	await page.goto('/apps/rainbow-hour/');
	await expect(page.getByRole('heading', { name: 'Never miss a rainbow.', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Sign in for alerts & photos', exact: true })).toBeVisible();
	await expect(page.getByLabel('Latitude', { exact: true })).toBeHidden();
	await expect(page.getByLabel('Longitude', { exact: true })).toBeHidden();
	await expect(page.getByText('Enable Notifications', { exact: true })).toHaveCount(0);
	await expect(page.locator('[data-rainbow-guide]')).toHaveCount(0);
	if (javaScriptEnabled) {
		await expect(page.getByRole('button', { name: 'Check My Sky', exact: true })).toBeVisible();
	} else {
		await expect(page.getByRole('button', { name: 'Check My Sky', exact: true })).toBeHidden();
	}
	await expect(page.getByRole('navigation', { name: 'Rainbow Hour sections', exact: true })).toHaveCount(0);

	const counter = page.locator('body > footer web-counter');
	const viewport = page.viewportSize();
	if (viewport && viewport.width >= 896) {
		await expect(counter).toBeVisible();
		const counterBox = await counter.boundingBox();
		const accountBox = await page.locator('body > footer site-account').boundingBox();
		if (!counterBox || !accountBox) { throw new Error('Expected counter and account bounding boxes'); }
		expect(Math.abs((counterBox.x + counterBox.width / 2) - viewport.width / 2)).toBeLessThanOrEqual(2);
		expect(counterBox.y + counterBox.height).toBeGreaterThanOrEqual(viewport.height - 40);
		expect(counterBox.x).toBeGreaterThan(accountBox.x + accountBox.width);
	} else {
		await expect(counter).toBeHidden();
	}
});

test('manual coordinates reveal hidden inputs and render a forecast with or without JavaScript', async ({ page, javaScriptEnabled }) => {
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('link', { name: 'Manually input latitude/longitude', exact: true }).click();
	await expect(page.getByLabel('Latitude', { exact: true })).toBeVisible();
	await page.getByLabel('Latitude', { exact: true }).fill('40.7128');
	await page.getByLabel('Longitude', { exact: true }).fill('-74.006');
	await page.getByRole('button', { name: 'Check this location', exact: true }).click();
	const verdict = page.locator('[data-verdict]');
	await expect(verdict).toBeVisible({ timeout: 20000 });
	await expect(verdict).toContainText(/Rainbow Hour/);
	await expect(page.getByRole('heading', { name: 'Live Sky Forecast', exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Check My Sky', exact: true })).toHaveCount(0);
	await expect(page.locator('[data-score-value]')).toHaveText(/^\d{1,3}%$/);

	const sectionNav = page.getByRole('navigation', { name: 'Rainbow Hour sections', exact: true });
	await expect(sectionNav.getByRole('link', { name: 'Forecast', exact: true })).toBeVisible();
	await expect(sectionNav.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible();
	await expect(sectionNav.getByRole('link', { name: 'Sightings', exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();

	await expect(page.locator('#forecast #location-controls')).toHaveCount(0);
	const locationSection = page.getByRole('region', { name: 'Location', exact: true });
	await expect(locationSection).toHaveAttribute('id', 'location-controls');
	await expect(locationSection.getByRole('heading', { name: 'Location', level: 2, exact: true })).toBeVisible();
	await expect(locationSection.locator('[data-location-summary] > geo-location svg use')).toHaveAttribute('href', '/components/geo-location/icons.svg#pin');

	const coordsLink = page.locator('header[data-app-header] a[data-coords]');
	await expect(coordsLink).toHaveAttribute('href', '#location-controls');
	await expect(coordsLink.locator('> span')).toHaveCount(0);
	await expect(coordsLink.locator('> svg')).toHaveCount(0);
	await expect(coordsLink.locator('> geo-location svg')).toBeVisible();
	await expect(coordsLink.locator('> geo-location svg use')).toHaveAttribute('href', '/components/geo-location/icons.svg#pin');

	// Off-hours compact mode tucks the diagram, factor breakdown, and solar note inside a disclosure.
	await openSkyDetails(page);
	await expect(page.locator('[data-calculated-at]')).toContainText('sun height shifts daily with your latitude and the seasons');
	await expect(page.locator('[data-solar-note]')).toContainText('Today’s sun peaks at');
	await expect(page.locator('[data-solar-note]')).toContainText('20°');

	const isUnavailable = (await page.locator('#rainbow-error[role="alert"]').count()) > 0;
	if (!isUnavailable) {
		await expectImagesLoaded(page.locator('[data-sky-diagram]'), 7);
		await expect(page.locator('[data-sky-diagram] svg')).toBeVisible();
		const skyChecks = page.locator('[data-sky-checks]');
		await expect(skyChecks).toBeVisible();
		await expect(skyChecks.locator('meter')).toHaveCount(4);
		await expect(skyChecks).toContainText('Sun Angle');
		await expect(skyChecks).toContainText('Sun-Side Sky');
		await expect(skyChecks).toContainText('Rain Curtain');
		await expect(skyChecks).toContainText('Horizon View');
	}
	const notificationsControl = page.locator('[data-notifications-header] push-subscription');
	const enableButton = notificationsControl.getByRole('button', { name: 'Enable Notifications', exact: true });
	const enableFallback = notificationsControl.getByRole('link', { name: 'Enable Notifications', exact: true });
	const enableNotifications = enableButton.or(enableFallback);
	await expect(notificationsControl).toHaveCount(1);
	if (javaScriptEnabled) {
		await expect(enableNotifications).toBeVisible();
		await expect(enableNotifications.locator('svg')).toHaveCount(1);
	} else {
		await expect(notificationsControl.locator('form button')).toBeHidden();
		await expect(notificationsControl.locator('a[data-push-instructions]')).toBeHidden();
	}

	const forecastLink = sectionNav.getByRole('link', { name: 'Forecast', exact: true });
	const notificationsLink = sectionNav.getByRole('link', { name: 'Notifications', exact: true });
	const sightingsLink = sectionNav.getByRole('link', { name: 'Sightings', exact: true });
	/** @param {string} selector */
	const measureSectionGap = async (selector) => {
		return page.evaluate((sel) => {
			const headerEl = document.querySelector('header[data-app-header]');
			const sectionEl = document.querySelector(sel);
			if (!headerEl || !sectionEl) { return null; }
			const headerRect = headerEl.getBoundingClientRect();
			const sectionRect = sectionEl.getBoundingClientRect();
			const headerBottom = headerRect.y + headerRect.height;
			return {
				headerHeight: headerRect.height,
				headerBottom,
				sectionTop: sectionRect.y,
				gap: sectionRect.y - headerBottom,
				scrollY: window.scrollY,
				atBottom: window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2,
			};
		}, selector);
	};

	await page.evaluate(() => { window.scrollTo(0, 0); });
	const baseline = await measureSectionGap('#forecast');
	if (!baseline) { throw new Error('Expected header and forecast bounds'); }
	const viewport = page.viewportSize();
	if (viewport && viewport.width >= 768) {
		expect(baseline.headerHeight).toBeLessThanOrEqual(80);
	} else {
		expect(baseline.headerHeight).toBeLessThanOrEqual(135);
	}
	expect(baseline.gap).toBeGreaterThanOrEqual(16);
	expect(baseline.gap).toBeLessThanOrEqual(24);
	const forecastGap = baseline.gap;

	await coordsLink.click();
	await expect.poll(async () => {
		const m = await measureSectionGap('#location-controls');
		if (!m) { return null; }
		const aligned = m.atBottom
			? m.sectionTop >= m.headerBottom
			: Math.abs(m.gap - forecastGap) <= 4 && m.sectionTop > m.headerBottom;
		return { aligned, gap: m.gap, atBottom: m.atBottom };
	}).toMatchObject({ aligned: true });

	await notificationsLink.click();
	await expect.poll(async () => {
		const m = await measureSectionGap('#notifications');
		return m ? { aligned: Math.abs(m.gap - forecastGap) <= 4 && m.sectionTop > m.headerBottom, gap: m.gap } : null;
	}).toMatchObject({ aligned: true });
	if (javaScriptEnabled) {
		await expect(notificationsLink).toHaveAttribute('aria-current', 'true');
		await expect(forecastLink).toHaveAttribute('aria-current', 'false');

		// Scrolling away while location.hash stays #notifications must update aria-current immediately.
		const scrollAndCheckActive = async (/** @type {number} */ y, /** @type {string} */ expectedHref) => {
			return page.evaluate(async ({ targetY, href }) => {
				window.scrollTo(0, targetY);
				await new Promise((resolve) => { requestAnimationFrame(() => { requestAnimationFrame(() => { setTimeout(resolve, 0); }); }); });
				const active = document.querySelector('nav[data-section-nav] a[aria-current="true"]');
				const target = document.querySelector(`nav[data-section-nav] a[href="${href}"]`);
				return {
					activeHref: active?.getAttribute('href') ?? null,
					targetCurrent: target?.matches(':target-current') ?? false,
				};
			}, { targetY: y, href: expectedHref });
		};

		const maxScroll = await page.evaluate(() => { return document.documentElement.scrollHeight; });
		expect(await scrollAndCheckActive(maxScroll, '#photos')).toMatchObject({ activeHref: '#photos' });

		// Same-hash re-click must update aria-current on the very first click.
		await notificationsLink.click();
		await expect(notificationsLink).toHaveAttribute('aria-current', 'true');
		await expect(sightingsLink).toHaveAttribute('aria-current', 'false');

		// Rapid stepped scroll across sections updates aria-current without waiting for a pause.
		await page.evaluate(async () => {
			const max = document.documentElement.scrollHeight;
			window.scrollTo(0, max);
			await new Promise((resolve) => { requestAnimationFrame(resolve); });
			window.scrollTo(0, Math.round(max / 2));
			await new Promise((resolve) => { requestAnimationFrame(resolve); });
			window.scrollTo(0, 0);
			await new Promise((resolve) => { requestAnimationFrame(() => { requestAnimationFrame(() => { setTimeout(resolve, 0); }); }); });
		});
		const afterRapidScroll = await page.evaluate(() => {
			return document.querySelector('nav[data-section-nav] a[aria-current="true"]')?.getAttribute('href') ?? null;
		});
		expect(afterRapidScroll).toBe('#forecast');
	}

	await sightingsLink.click();
	await expect.poll(async () => {
		const m = await measureSectionGap('#photos');
		if (!m) { return null; }
		const unobscured = m.sectionTop >= m.headerBottom;
		const aligned = m.atBottom ? m.scrollY > 0 : Math.abs(m.gap - forecastGap) <= 4;
		return { ok: unobscured && aligned, gap: m.gap, atBottom: m.atBottom, scrollY: m.scrollY };
	}).toMatchObject({ ok: true });

	await forecastLink.click();
	await expect.poll(async () => {
		const m = await measureSectionGap('#forecast');
		return m ? { ok: Math.abs(m.gap - forecastGap) <= 4 && m.scrollY <= 4, gap: m.gap, scrollY: m.scrollY } : null;
	}).toMatchObject({ ok: true });
	if (javaScriptEnabled) {
		await expect(forecastLink).toHaveAttribute('aria-current', 'true');
	}

	// Fragment content appears before the View Transition finishes updating history.
	await expect(page).toHaveURL(/lat=40\.7128&lon=-74\.006/);
	await page.reload();
	await expect(page.locator('[data-verdict]')).toBeVisible();
});

test('invalid coordinates keep submitted values, reveal manual inputs, and explain the error', async ({ page }) => {
	const response = await page.goto('/apps/rainbow-hour/?lat=100&lon=-74.006');
	expect(response?.status()).toBe(422);
	await expect(page.getByRole('alert')).toContainText('latitude within ±90');
	await expect(page.getByLabel('Latitude', { exact: true })).toBeVisible();
	await expect(page.getByLabel('Latitude', { exact: true })).toHaveValue('100');
	await expect(page.getByLabel('Longitude', { exact: true })).toHaveValue('-74.006');
});

test('Check My Sky CTA uses geolocation, hides itself, persists in localStorage, and updates location', { tag: '@js' }, async ({ page, context }) => {
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation({ latitude: 40.7128, longitude: -74.006 });
	await page.goto('/apps/rainbow-hour/');
	const cta = page.getByRole('button', { name: 'Check My Sky', exact: true });
	await cta.click();
	await expect(cta).toHaveCount(0, { timeout: 20000 });
	await expect(page.locator('[data-verdict]')).toBeVisible({ timeout: 20000 });
	await expect(page.locator('[data-coords] geo-location data')).toHaveAttribute('title', '40.71°, -74.01°');
	await expect(page.locator('[data-coords] geo-location data')).toHaveText(/New York/i, { timeout: 15000 });
	await expect(page.locator('[data-rainbow]')).toHaveAttribute('data-sky', /^(rainbow|too-cloudy|rain-soon|clear-sky)$/);
	await expect(page.getByRole('status', { name: 'Sun position' })).toHaveText(/Sun -?\d+° above the horizon\./);
	await expect(page.locator('[data-notifications-header] push-subscription').getByRole('button', { name: 'Enable Notifications', exact: true })
		.or(page.locator('[data-notifications-header] push-subscription').getByRole('link', { name: 'Enable Notifications', exact: true }))).toBeVisible();

	// Revisit the clean URL and confirm localStorage restores the location automatically.
	await page.goto('/apps/rainbow-hour/');
	await expect(page.locator('[data-coords] geo-location data')).toHaveAttribute('title', '40.71°, -74.01°', { timeout: 20000 });
	await expect(page.locator('[data-coords] geo-location data')).toHaveText(/New York/i, { timeout: 15000 });
	await expect(page.getByRole('button', { name: 'Check My Sky', exact: true })).toHaveCount(0);

	// Update location from current geolocation.
	await context.setGeolocation({ latitude: 47.6062, longitude: -122.3321 });
	await page.getByRole('button', { name: 'Update from my location', exact: true }).click();
	await expect(page.locator('[data-coords] geo-location data')).toHaveAttribute('title', '47.61°, -122.33°', { timeout: 20000 });
	await expect(page.locator('[data-coords] geo-location data')).toHaveText(/Seattle/i, { timeout: 15000 });

	// Update location manually from the result view.
	await page.getByRole('link', { name: 'Manually input latitude/longitude', exact: true }).click();
	await page.getByLabel('Latitude', { exact: true }).fill('35.6762');
	await page.getByLabel('Longitude', { exact: true }).fill('139.6503');
	await page.getByRole('button', { name: 'Update location', exact: true }).click();
	await expect(page.locator('[data-coords] geo-location data')).toHaveAttribute('title', '35.6762°, 139.6503°', { timeout: 20000 });
	await expect(page.locator('[data-coords] geo-location data')).toHaveText(/Japan/i, { timeout: 15000 });
});

test('geolocation denial reveals the manual coordinate form', { tag: '@js' }, async ({ page, context }) => {
	await context.clearPermissions();
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('button', { name: 'Check My Sky', exact: true }).click();
	await expect(page.getByRole('status', { name: 'Location' })).toContainText('Location unavailable', { timeout: 15000 });
	await expect(page.getByLabel('Latitude', { exact: true })).toBeVisible();
	await expect(page.getByLabel('Latitude', { exact: true })).toBeEditable();
});

test('enhanced requests fall back to native navigation when offline', { tag: '@js' }, async ({ page, context }) => {
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('link', { name: 'Manually input latitude/longitude', exact: true }).click();
	await page.getByLabel('Latitude', { exact: true }).fill('0');
	await page.getByLabel('Longitude', { exact: true }).fill('0');
	await context.setOffline(true);
	const navigation = page.waitForEvent('framenavigated', { predicate: (frame) => { return frame === page.mainFrame(); } });
	try {
		await page.getByRole('button', { name: 'Check this location', exact: true }).click();
		await navigation;
	} finally { await context.setOffline(false); }
	await page.reload();
	await expect(page.locator('[data-verdict]')).toBeVisible({ timeout: 20000 });
});
