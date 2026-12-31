import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Geo Location renders server-provided labels, ocean fallbacks, and upgrades unresolved coordinates with JS', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.geoLocation);
	const region = page.getByRole('region', { name: 'Examples', exact: true });
	const elements = region.locator('geo-location');
	await expect(elements).toHaveCount(3);

	const portland = elements.nth(0).locator('data');
	await expect(portland).toHaveText('Portland, OR');
	await expect(portland).toHaveAttribute('value', '45.5152,-122.6784');
	await expect(portland).toHaveAttribute('title', '45.5152°, -122.6784°');

	const seattle = elements.nth(1).locator('data');
	await expect(seattle).toHaveAttribute('value', '47.6062,-122.3321');
	await expect(seattle).toHaveAttribute('title', '47.6062°, -122.3321°');

	const ocean = elements.nth(2).locator('data');
	await expect(ocean).toHaveText('0°, 0°');
	await expect(ocean).toHaveAttribute('value', '0,0');
	await expect(ocean).toHaveAttribute('title', '0°, 0°');

	if (javaScriptEnabled) {
		await expect(region.locator('geo-location:defined')).toHaveCount(3);
		await expect(seattle).toHaveText(/Seattle/i, { timeout: 15000 });
	} else {
		await expect(seattle).toHaveText('47.6062°, -122.3321°');
	}
});

test('geocode endpoint serves HTML documents, fragments, and 422 validation errors, and element coalesces updates', { tag: '@once' }, async ({ page, request }) => {
	const fullDoc = await request.get(`${paths.geocode}?lat=45.5152&lon=-122.6784`);
	expect(fullDoc.status()).toBe(200);
	expect(fullDoc.headers()['content-type']).toContain('text/html');
	const fullHtml = await fullDoc.text();
	expect(fullHtml).toContain('<geo-location');
	expect(fullHtml).toContain('OpenStreetMap');

	const fragment = await request.get(`${paths.geocode}?lat=45.5152&lon=-122.6784`, {
		headers: { 'X-Fragment': 'true' },
	});
	expect(fragment.status()).toBe(200);
	expect(fragment.headers()['content-type']).toContain('text/html');
	const fragHtml = await fragment.text();
	expect(fragHtml.trim().startsWith('<geo-location')).toBe(true);
	expect(fragHtml).not.toContain('<!DOCTYPE');
	expect(fragHtml).toContain('Portland');

	const invalid = await request.get(`${paths.geocode}?lat=999&lon=0`);
	expect(invalid.status()).toBe(422);
	expect(invalid.headers()['cache-control']).toBe('no-store');

	const invalidFrag = await request.get(`${paths.geocode}?lat=999&lon=0`, {
		headers: { 'X-Fragment': 'true' },
	});
	expect(invalidFrag.status()).toBe(422);
	expect(invalidFrag.headers()['cache-control']).toBe('no-store');
	expect(await invalidFrag.text()).toContain('role="alert"');

	// Verify live client-side attribute/property updates coalesce into a single fetch and fire geo-location-change.
	await page.goto(paths.geoLocation);
	await page.waitForSelector('geo-location:defined');

	/** @type {string[]} */
	const geocodeRequests = [];
	page.on('request', (req) => {
		const url = new URL(req.url());
		if (url.pathname === paths.geocode) {
			geocodeRequests.push(req.url());
		}
	});

	await page.evaluate(() => {
		/** @type {Array<{ latitude: number, longitude: number, label: string | null, resolved: boolean }>} */
		const events = [];
		Object.assign(window, { __geoEvents: events });
		const el = document.createElement('geo-location');
		el.id = 'dynamic-geo';
		el.setAttribute('endpoint', '/geocode');
		el.addEventListener('geo-location-change', (event) => {
			const { detail } = /** @type {CustomEvent<{ latitude: number, longitude: number, label: string | null, resolved: boolean }>} */ (event);
			events.push(detail);
		});
		document.querySelector('main')?.append(el);
	});

	// Mutating both latitude and longitude synchronously must coalesce into one request.
	const countBefore = geocodeRequests.length;
	await page.evaluate(() => {
		const el = /** @type {HTMLElement & { latitude: number, longitude: number }} */ (document.querySelector('#dynamic-geo'));
		el.latitude = 40.7128;
		el.longitude = -74.006;
	});
	const dynamicData = page.locator('#dynamic-geo data');
	await expect(dynamicData).toHaveText(/New York/i, { timeout: 15000 });
	await expect(dynamicData).toHaveAttribute('value', '40.7128,-74.006');
	await expect(dynamicData).toHaveAttribute('title', '40.7128°, -74.006°');
	expect(geocodeRequests.length - countBefore).toBe(1);

	const events = await page.evaluate(() => {
		return /** @type {Window & { __geoEvents?: Array<{ latitude: number, longitude: number, label: string | null, resolved: boolean }> }} */ (window).__geoEvents ?? [];
	});
	expect(events).toHaveLength(1);
	expect(events[0]).toMatchObject({ latitude: 40.7128, longitude: -74.006, resolved: true });
	expect(events[0].label).toMatch(/New York/i);

	// An element without an endpoint formats coordinates locally with zero network requests.
	const offlineCountBefore = geocodeRequests.length;
	await page.evaluate(() => {
		const el = document.createElement('geo-location');
		el.id = 'offline-geo';
		el.setAttribute('latitude', '35.6762');
		el.setAttribute('longitude', '139.6503');
		el.setAttribute('precision', '2');
		document.querySelector('main')?.append(el);
	});
	const offlineData = page.locator('#offline-geo data');
	await expect(offlineData).toHaveText('35.68°, 139.65°');
	await expect(offlineData).toHaveAttribute('title', '35.68°, 139.65°');
	expect(geocodeRequests.length - offlineCountBefore).toBe(0);
});
