import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Geo Location renders server-provided labels, ocean fallbacks, and upgrades unresolved coordinates with JS', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.geoLocation);
	const region = page.getByRole('region', { name: 'Examples', exact: true });
	const elements = region.locator('geo-location');
	await expect(elements).toHaveCount(3);
	for (let i = 0; i < 3; i += 1) {
		// eslint-disable-next-line no-await-in-loop
		await expect(elements.nth(i).locator('svg')).toBeVisible();
		// eslint-disable-next-line no-await-in-loop
		await expect(elements.nth(i).locator('svg use')).toHaveAttribute('href', `${paths.geoLocation}icons.svg#pin`);
	}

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
	expect(fullDoc.headers().vary).toContain('X-Fragment');
	const fullHtml = await fullDoc.text();
	expect(fullHtml).toContain('<geo-location');
	expect(fullHtml).toContain('OpenStreetMap');

	const fragment = await request.get(`${paths.geocode}?lat=45.5152&lon=-122.6784`, {
		headers: { 'X-Fragment': 'true' },
	});
	expect(fragment.status()).toBe(200);
	expect(fragment.headers()['content-type']).toContain('text/html');
	expect(fragment.headers().vary).toContain('X-Fragment');
	const fragHtml = await fragment.text();
	expect(fragHtml.trim().startsWith('<geo-location')).toBe(true);
	expect(fragHtml).not.toContain('<!DOCTYPE');
	expect(fragHtml).toContain(`${paths.geoLocation}icons.svg#pin`);
	expect(fragHtml).toContain('Portland');

	const invalid = await request.get(`${paths.geocode}?lat=999&lon=0`);
	expect(invalid.status()).toBe(422);
	expect(invalid.headers()['cache-control']).toBe('no-store');
	expect(invalid.headers().vary).toContain('X-Fragment');

	const invalidFrag = await request.get(`${paths.geocode}?lat=999&lon=0`, {
		headers: { 'X-Fragment': 'true' },
	});
	expect(invalidFrag.status()).toBe(422);
	expect(invalidFrag.headers()['cache-control']).toBe('no-store');
	expect(invalidFrag.headers().vary).toContain('X-Fragment');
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
	await expect(page.locator('#dynamic-geo svg')).toBeVisible();
	await expect(page.locator('#dynamic-geo svg use')).toHaveAttribute('href', new RegExp(`${paths.geoLocation}icons\\.svg#pin$`));
	await expect(dynamicData).toHaveAttribute('value', '40.7128,-74.006');
	await expect(dynamicData).toHaveAttribute('title', '40.7128°, -74.006°');
	expect(geocodeRequests.length - countBefore).toBe(1);

	const events = await page.evaluate(() => {
		return /** @type {Window & { __geoEvents?: Array<{ latitude: number, longitude: number, label: string | null, resolved: boolean }> }} */ (window).__geoEvents ?? [];
	});
	expect(events).toHaveLength(1);
	expect(events[0]).toMatchObject({ latitude: 40.7128, longitude: -74.006, resolved: true });
	expect(events[0].label).toMatch(/New York/i);

	// Changing endpoint after a resolved lookup invalidates state and queries the new provider.
	const provider2Before = geocodeRequests.length;
	await page.evaluate(() => {
		document.querySelector('#dynamic-geo')?.setAttribute('endpoint', '/geocode?provider=2');
	});
	await expect.poll(() => {
		return geocodeRequests.slice(provider2Before).some((url) => { return url.includes('provider=2'); });
	}).toBe(true);
	await expect.poll(async () => {
		return page.evaluate(() => {
			return (/** @type {Window & { __geoEvents?: unknown[] }} */ (window).__geoEvents ?? []).length;
		});
	}).toBe(2);
	await expect(dynamicData).toHaveText(/New York/i, { timeout: 15000 });

	// Removing endpoint during an in-flight lookup prevents the stale response from applying.
	/** @type {() => void} */
	let markStarted = () => {};
	const started = new Promise((resolve) => {
		markStarted = () => { resolve(undefined); };
	});
	/** @type {() => void} */
	let release = () => {};
	const gate = new Promise((resolve) => {
		release = () => { resolve(undefined); };
	});
	await page.route('**/geocode?*provider=3*', async (route) => {
		markStarted();
		await gate;
		await route.continue();
	});
	try {
		await page.evaluate(() => {
			document.querySelector('#dynamic-geo')?.setAttribute('endpoint', '/geocode?provider=3');
		});
		await started;
		await page.evaluate(() => {
			document.querySelector('#dynamic-geo')?.removeAttribute('endpoint');
		});
		release();
		// Allow any leaked promise resolution to settle.
		await page.evaluate(async () => {
			await new Promise((resolve) => { setTimeout(resolve, 200); });
		});
		await expect(dynamicData).toHaveText('40.7128°, -74.006°');
		expect(await page.locator('#dynamic-geo').getAttribute('resolved')).toBeNull();
		const eventCountAfterRemoval = await page.evaluate(() => {
			return (/** @type {Window & { __geoEvents?: unknown[] }} */ (window).__geoEvents ?? []).length;
		});
		expect(eventCountAfterRemoval).toBe(2);
	} finally {
		release();
		await page.unroute('**/geocode?*provider=3*');
	}

	// Changing precision while a lookup is pending applies the current precision when it settles.
	/** @type {() => void} */
	let markPrecisionStarted = () => {};
	const precisionStarted = new Promise((resolve) => {
		markPrecisionStarted = () => { resolve(undefined); };
	});
	/** @type {() => void} */
	let releasePrecision = () => {};
	const precisionGate = new Promise((resolve) => {
		releasePrecision = () => { resolve(undefined); };
	});
	await page.route('**/geocode?*provider=4*', async (route) => {
		markPrecisionStarted();
		await precisionGate;
		await route.continue();
	});
	try {
		await page.evaluate(() => {
			document.querySelector('#dynamic-geo')?.setAttribute('endpoint', '/geocode?provider=4');
		});
		await precisionStarted;
		await page.evaluate(() => {
			document.querySelector('#dynamic-geo')?.setAttribute('precision', '2');
		});
		releasePrecision();
		await expect.poll(async () => {
			return page.evaluate(() => {
				return (/** @type {Window & { __geoEvents?: unknown[] }} */ (window).__geoEvents ?? []).length;
			});
		}).toBe(3);
		await expect(dynamicData).toHaveAttribute('title', '40.71°, -74.01°');
		const latestEvent = await page.evaluate(() => {
			const list = /** @type {Window & { __geoEvents?: Array<{ coordinates: string }> }} */ (window).__geoEvents ?? [];
			return list[list.length - 1];
		});
		expect(latestEvent?.coordinates).toBe('40.71°, -74.01°');
	} finally {
		releasePrecision();
		await page.unroute('**/geocode?*provider=4*');
	}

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
	await expect(page.locator('#offline-geo svg')).toBeVisible();
	await expect(page.locator('#offline-geo svg use')).toHaveAttribute('href', new RegExp(`${paths.geoLocation}icons\\.svg#pin$`));
	expect(geocodeRequests.length - offlineCountBefore).toBe(0);
});

test('concurrent uncached /geocode requests are globally paced and bursts shed safely', { tag: '@once' }, async ({ request }) => {
	// Generate distinct South Pacific open-ocean coordinates (0.5° spacing so each lands in a fresh 2-decimal bucket).
	const latBase = -35 + Math.random() * 4;
	const lonBase = -145 + Math.random() * 10;
	/** @param {number} index */
	const oceanCoord = (index) => {
		return {
			lat: (latBase + index * 0.5).toFixed(2),
			lon: (lonBase + index * 0.5).toFixed(2),
		};
	};
	/** @param {{ lat: string, lon: string }} coord */
	const fetchFragment = async (coord) => {
		const response = await request.get(`${paths.geocode}?lat=${coord.lat}&lon=${coord.lon}`, {
			headers: { 'X-Fragment': 'true' },
		});
		return {
			status: response.status(),
			cacheControl: response.headers()['cache-control'] ?? '',
			body: await response.text(),
		};
	};

	// 1. Two concurrent uncached requests must be spaced by the global >=1s lease.
	const pair = [oceanCoord(0), oceanCoord(1)];
	const pairStart = Date.now();
	const pairResults = await Promise.all(pair.map(fetchFragment));
	const pairElapsedMs = Date.now() - pairStart;
	for (const result of pairResults) {
		expect(result.status).toBe(200);
		expect(result.body).toContain('<geo-location');
		expect(result.body).toContain('resolved');
	}
	expect(pairElapsedMs).toBeGreaterThanOrEqual(1000);

	// 2. Immediately re-requesting the cached pair succeeds without failing or stalling.
	const cachedResults = await Promise.all(pair.map(fetchFragment));
	for (const result of cachedResults) {
		expect(result.status).toBe(200);
		expect(result.body).toContain('<geo-location');
		expect(result.body).toContain('resolved');
	}

	// 3. A burst of 5 distinct uncached coordinates returns 200 for all and sheds overflow instead of flooding upstream.
	const burst = [2, 3, 4, 5, 6].map(oceanCoord);
	const burstResults = await Promise.all(burst.map(fetchFragment));
	for (const result of burstResults) {
		expect(result.status).toBe(200);
		expect(result.body).toContain('<geo-location');
	}
	const shed = burstResults.filter((result) => {
		return result.cacheControl.includes('no-store') && !result.body.includes('resolved');
	});
	expect(shed.length).toBeGreaterThanOrEqual(1);
});
