import { randomUUID } from 'node:crypto';
import { test, expect, authenticate } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';
import { deleteRainbowSubscription, MAX_RAINBOW_SUBSCRIPTIONS } from '../../../server/apps/rainbow-hour/data.js';
import { openAdvanced, openSkyDetails, expectImagesLoaded } from './fixtures.js';

test('alert threshold slider and quick-select presets update the reactive infographic and persist', async ({ page, javaScriptEnabled }) => {
	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006');
	const output = page.locator('[data-threshold-output]');
	const tier = page.locator('[data-threshold-tier]');
	const diagram = page.locator('[data-threshold-diagram]');
	await expect(output).toHaveText('70%+', { timeout: 20000 });
	await expect(tier).toHaveText('Balanced');
	await expect(diagram.locator('svg[data-sim-overlay]')).toBeVisible();
	await expectImagesLoaded(diagram, 7);
	await expect(page.locator('[data-threshold-bars]')).toContainText('Sun Angle');
	await expect(page.locator('[data-threshold-bars]')).not.toContainText('Sun Low');

	/** @param {string} name */
	const readVar = (name) => {
		return diagram.evaluate((el, prop) => { return Number(getComputedStyle(el).getPropertyValue(prop)); }, name);
	};

	if (javaScriptEnabled) {
		const slider = page.locator('#score-threshold');
		await slider.evaluate((el) => {
			if (!(el instanceof HTMLInputElement)) { return; }
			el.value = '60';
			el.dispatchEvent(new Event('input', { bubbles: true }));
		});
		await expect(output).toHaveText('60%+');
		expect(page.url()).not.toContain('threshold=60');

		await slider.focus();
		await page.keyboard.press('ArrowRight');
		await expect(slider).toHaveValue('61');
		await expect(slider).toHaveAttribute('aria-valuetext', '61% — Balanced');
		await expect(output).toHaveText('61%+');
		await expect(page).toHaveURL(/threshold=61/);
		await expect(page.locator('rainbow-hour')).toHaveAttribute('data-threshold', '61');

		const readOverlayGeometry = () => {
			return diagram.locator('svg[data-sim-overlay]').evaluate((svg) => {
				const num = (/** @type {string} */ sel, /** @type {string} */ attr) => {
					return Number(svg.querySelector(sel)?.getAttribute(attr));
				};
				const arcD = svg.querySelector('[data-sim-angle-arc]')?.getAttribute('d') ?? '';
				const arcMatch = /^M\s+([-\d.]+)\s+([-\d.]+)\s+A\s+([-\d.]+)\s+([-\d.]+)\s+0\s+0\s+1\s+([-\d.]+)\s+([-\d.]+)$/.exec(arcD);
				if (!arcMatch) { throw new Error(`Unexpected angle arc path: ${arcD}`); }
				return {
					ray: { x1: num('[data-sim-ray]', 'x1'), y1: num('[data-sim-ray]', 'y1'), x2: num('[data-sim-ray]', 'x2'), y2: num('[data-sim-ray]', 'y2') },
					ref: { x1: num('[data-sim-ref]', 'x1'), y1: num('[data-sim-ref]', 'y1'), x2: num('[data-sim-ref]', 'x2'), y2: num('[data-sim-ref]', 'y2') },
					reflect: { x1: num('[data-sim-reflect]', 'x1'), y1: num('[data-sim-reflect]', 'y1'), x2: num('[data-sim-reflect]', 'x2'), y2: num('[data-sim-reflect]', 'y2') },
					arc: {
						startX: Number(arcMatch[1]),
						startY: Number(arcMatch[2]),
						endX: Number(arcMatch[5]),
						endY: Number(arcMatch[6]),
					},
				};
			});
		};
		/** @param {Awaited<ReturnType<typeof readOverlayGeometry>>} g @param {number} expectedSunDeg */
		const assertVertexGeometry = (g, expectedSunDeg) => {
			expect(g.ray.x2).toBe(280);
			expect(g.ray.y2).toBe(200);
			expect(g.ray.x2).toBe(g.reflect.x1);
			expect(g.ray.y2).toBe(g.reflect.y1);
			expect(g.ref.y1).toBe(g.ray.y2);
			expect(g.ref.y2).toBe(g.ray.y2);
			expect(g.ref.x1).toBeLessThan(g.ray.x2);
			expect(g.ref.x2).toBeGreaterThanOrEqual(g.reflect.x2);
			expect(Math.abs(g.arc.startY - g.ray.y2)).toBeLessThan(0.5);
			const arcAngleDeg = (Math.atan2(g.ray.y2 - g.arc.endY, g.ray.x2 - g.arc.endX) * 180) / Math.PI;
			expect(Math.abs(arcAngleDeg - expectedSunDeg)).toBeLessThan(1.5);
			expect(g.reflect.y2).toBeLessThan(g.reflect.y1);
		};

		await page.keyboard.press('Home');
		await expect(output).toHaveText('0%+');
		await expect(tier).toHaveText('Any Hint');
		await expect(page).toHaveURL(/threshold=0/);
		await expect(page.locator('rainbow-hour')).toHaveAttribute('data-threshold', '0');
		const lowGeom = await readOverlayGeometry();
		assertVertexGeometry(lowGeom, 40);
		expect(await readVar('--sim-rain-x')).toBeGreaterThanOrEqual(515);
		const lowArcOpacity = await readVar('--sim-arc-opacity');

		await page.keyboard.press('End');
		await expect(output).toHaveText('100%+');
		await expect(tier).toHaveText('Infrequent');
		await expect(page).toHaveURL(/threshold=100/);
		await expect(page.locator('rainbow-hour')).toHaveAttribute('data-threshold', '100');
		const highGeom = await readOverlayGeometry();
		assertVertexGeometry(highGeom, 16);
		const highRainbowLeft = (await readVar('--sim-rainbow-x')) - 100 * (await readVar('--sim-rainbow-scale'));
		expect(highRainbowLeft).toBeGreaterThan(280);
		const highArcOpacity = await readVar('--sim-arc-opacity');
		expect(highArcOpacity).toBeGreaterThan(lowArcOpacity);
		expect(highArcOpacity).toBeLessThan(1);
		const lowRainbowAngle = (Math.atan2(lowGeom.reflect.y1 - lowGeom.reflect.y2, lowGeom.reflect.x2 - lowGeom.reflect.x1) * 180) / Math.PI;
		const highRainbowAngle = (Math.atan2(highGeom.reflect.y1 - highGeom.reflect.y2, highGeom.reflect.x2 - highGeom.reflect.x1) * 180) / Math.PI;
		expect(highRainbowAngle).toBeGreaterThan(lowRainbowAngle);
	}

	await page.getByRole('link', { name: 'Frequent 45%', exact: true }).click();
	await expect(page).toHaveURL(/threshold=45/, { timeout: 20000 });
	await expect(output).toHaveText('45%+');
	await expect(tier).toHaveText('Frequent');
	const freqSunY = await readVar('--sim-sun-y');
	const freqCloudX = await readVar('--sim-cloud-x');
	const freqCloudOpacity = await readVar('--sim-cloud-opacity');
	const freqRainX = await readVar('--sim-rain-x');
	const freqRainbowY = await readVar('--sim-rainbow-y');
	const freqRainbowScale = await readVar('--sim-rainbow-scale');
	await expect(diagram.locator('[data-sim-angle-text]')).toHaveText('29°');

	await page.getByRole('link', { name: 'Infrequent 85%', exact: true }).click();
	await expect(page).toHaveURL(/threshold=85/, { timeout: 20000 });
	await expect(output).toHaveText('85%+');
	await expect(tier).toHaveText('Infrequent');
	// Higher threshold = lower sun (larger sunY), higher rainbow (smaller rainbowY), clearer sky (smaller cloudX/opacity), closer rain (smaller rainX, larger rainbowScale).
	expect(await readVar('--sim-sun-y')).toBeGreaterThan(freqSunY);
	expect(await readVar('--sim-rainbow-y')).toBeLessThan(freqRainbowY);
	expect(await readVar('--sim-cloud-x')).toBeLessThan(freqCloudX);
	expect(await readVar('--sim-cloud-opacity')).toBeLessThan(freqCloudOpacity);
	expect(await readVar('--sim-rain-x')).toBeLessThan(freqRainX);
	expect(await readVar('--sim-rainbow-scale')).toBeGreaterThan(freqRainbowScale);
	await expect(diagram.locator('[data-sim-angle-text]')).toHaveText('20°');

	await page.locator('nav[data-feed-tabs]').getByRole('link', { name: 'Most Recent', exact: true }).click();
	await expect(page).toHaveURL(/feed=recent/, { timeout: 20000 });
	await expect(page).toHaveURL(/threshold=85/);
	await expect(page.locator('[data-threshold-output]')).toHaveText('85%+');
	await expect(page.locator('[data-threshold-tier]')).toHaveText('Infrequent');

	await openAdvanced(page);
	await page.getByRole('button', { name: 'Apply settings', exact: true }).click();
	await expect(page).toHaveURL(/threshold=85/, { timeout: 20000 });
	await expect(page).toHaveURL(/feed=recent/);
	await expect(page.locator('nav[data-feed-tabs]').getByRole('link', { name: 'Most Recent', exact: true })).toHaveAttribute('aria-current', 'page');
	await expect(page.locator('[data-threshold-output]')).toHaveText('85%+');
	await expect(page.locator('[data-threshold-tier]')).toHaveText('Infrequent');

	await page.reload();
	await expect(page.locator('[data-threshold-output]')).toHaveText('85%+');
	await expect(page.locator('[data-threshold-tier]')).toHaveText('Infrequent');

	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/');
		await expect(page.locator('[data-threshold-output]')).toHaveText('85%+', { timeout: 20000 });
	}
});

test('score thresholds at 0%, 100%, and non-5% increments are preserved without rounding', { tag: '@desktop' }, async ({ page }) => {
	for (const [value, label] of /** @type {const} */ ([[0, 'Any Hint'], [72, 'Balanced'], [100, 'Infrequent']])) {
		// eslint-disable-next-line no-await-in-loop
		const response = await page.goto(`/apps/rainbow-hour/?lat=40.7128&lon=-74.006&threshold=${value}`);
		expect(response?.status()).toBe(200);
		// eslint-disable-next-line no-await-in-loop
		await expect(page).toHaveURL(new RegExp(`threshold=${value}\\b`));
		// eslint-disable-next-line no-await-in-loop
		await expect(page.locator('#score-threshold')).toHaveValue(String(value), { timeout: 20000 });
		// eslint-disable-next-line no-await-in-loop
		await expect(page.locator('rainbow-hour')).toHaveAttribute('data-threshold', String(value));
		// eslint-disable-next-line no-await-in-loop
		await expect(page.locator('[data-threshold-output]')).toHaveText(`${value}%+`);
		// eslint-disable-next-line no-await-in-loop
		await expect(page.locator('[data-threshold-tier]')).toHaveText(label);
	}
});

test('changing thresholds while notifications are disabled updates local state without syncing push', { tag: '@once' }, async ({ page, baseURL, identities }) => {
	const { origin } = new URL(baseURL ?? '');
	const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-${randomUUID()}`;
	const p256dhBytes = Buffer.alloc(65, 1);
	p256dhBytes[0] = 0x04;
	const p256dh = p256dhBytes.toString('base64url');
	const auth = Buffer.alloc(16, 2).toString('base64url');
	await authenticate(page, identities.create());
	const db = await previewDatabase();
	/** @returns {Promise<{ score_threshold: number } | null>} */
	const readSavedThreshold = () => {
		return db.prepare('SELECT score_threshold FROM rainbow_subscriptions WHERE endpoint = ?').bind(endpoint).first();
	};

	try {
		// Notifications disabled with stale localStorage must never send subscribe/update syncs.
		await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006');
		await expect(page.locator('[data-threshold-output]')).toHaveText('70%+', { timeout: 20000 });
		await page.evaluate(() => {
			localStorage.setItem('rainbow-hour:push-location', JSON.stringify({
				latitude: 40.71,
				longitude: -74.01,
				timezone: 'UTC',
				maxSunAngle: 20,
				altitudeM: null,
				rainRadiusMi: 15,
				maxSunCloudPct: 65,
				minRainProbPct: 30,
				scoreThreshold: 70,
			}));
		});
		await page.reload();
		await expect(page.locator('[data-threshold-output]')).toHaveText('70%+', { timeout: 20000 });

		/** @type {string[]} */
		const mutationOperations = [];
		page.on('request', async (request) => {
			if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/apps/rainbow-hour/push') {
				return;
			}
			const buf = request.postDataBuffer();
			if (!buf) {
				mutationOperations.push('unknown');
				return;
			}
			try {
				const form = await new Response(new Uint8Array(buf), {
					headers: { 'content-type': request.headers()['content-type'] ?? '' },
				}).formData();
				const op = String(form.get('operation') ?? '');
				if (op !== 'status') {
					mutationOperations.push(op);
				}
			} catch {
				mutationOperations.push('unparseable');
			}
		});

		await page.getByRole('link', { name: 'Frequent 45%', exact: true }).click();
		await page.getByRole('link', { name: 'Infrequent 85%', exact: true }).click();
		await expect(page).toHaveURL(/threshold=85/);
		await expect(page.locator('[data-threshold-output]')).toHaveText('85%+');
		expect(await page.evaluate(() => {
			return JSON.parse(localStorage.getItem('rainbow-hour:location') ?? '{}').scoreThreshold;
		})).toBe(85);
		expect(mutationOperations).toEqual([]);
		expect(await readSavedThreshold()).toBeNull();

		const updateMissing = await page.request.post(`${origin}/apps/rainbow-hour/push`, {
			headers: { Origin: origin },
			form: {
				operation: 'update',
				endpoint,
				p256dh,
				auth,
				latitude: '40.71',
				longitude: '-74.01',
				timezone: 'UTC',
				maxAngle: '20',
				rainRadius: '15',
				maxCloud: '65',
				minRainProb: '30',
				threshold: '85',
			},
			maxRedirects: 0,
		});
		expect(updateMissing.status()).toBe(404);
		expect(await readSavedThreshold()).toBeNull();
	} finally {
		await deleteRainbowSubscription(db, endpoint);
	}
});

test('invalid score threshold returns 422 and explains the valid range', { tag: '@once' }, async ({ page }) => {
	const response = await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&threshold=150');
	expect(response?.status()).toBe(422);
	await expect(page.getByRole('alert')).toContainText('between 0% and 100%');
	await expect(page.getByText('Enable Notifications', { exact: true })).toHaveCount(0);
});

test('anonymous push subscriptions are capped at capacity while existing subscribers can still refresh', { tag: '@once' }, async ({ request, baseURL }) => {
	const { origin } = new URL(baseURL ?? '');
	const runId = randomUUID();
	const prefix = `https://fcm.googleapis.com/fcm/send/cap-${runId}-`;
	const existingEndpoint = `${prefix}1`;
	const overflowEndpoint = `https://fcm.googleapis.com/fcm/send/cap-overflow-${runId}`;
	const p256dhBytes = Buffer.alloc(65, 1);
	p256dhBytes[0] = 0x04;
	const p256dh = p256dhBytes.toString('base64url');
	const auth = Buffer.alloc(16, 2).toString('base64url');
	const db = await previewDatabase();
	const baseForm = {
		p256dh,
		auth,
		latitude: '40.71',
		longitude: '-74.01',
		timezone: 'UTC',
		maxAngle: '20',
		rainRadius: '15',
		maxCloud: '65',
		minRainProb: '30',
		threshold: '70',
	};

	try {
		const countRow = /** @type {{ count: number } | null} */ (
			await db.prepare('SELECT COUNT(*) AS count FROM rainbow_subscriptions').first()
		);
		const needed = Math.max(0, MAX_RAINBOW_SUBSCRIPTIONS - Number(countRow?.count ?? 0));
		if (needed > 0) {
			await db.prepare(
				`WITH digits(d) AS (
				   VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9)
				 ),
				 seq(n) AS (
				   SELECT a.d * 100 + b.d * 10 + c.d + 1
				   FROM digits a, digits b, digits c
				 )
				 INSERT INTO rainbow_subscriptions (
				   id, endpoint, p256dh, auth, latitude, longitude, timezone
				 )
				 SELECT ?2 || n, ?3 || n, ?4, ?5, 40.71, -74.01, 'UTC'
				 FROM seq
				 WHERE n <= ?1`,
			).bind(needed, `cap-${runId}-`, prefix, p256dh, auth).run();
		}

		const overflow = await request.post(`${origin}/apps/rainbow-hour/push`, {
			headers: { Origin: origin },
			form: { ...baseForm, operation: 'subscribe', endpoint: overflowEndpoint },
			maxRedirects: 0,
		});
		expect(overflow.status()).toBe(429);
		expect(await db.prepare('SELECT 1 FROM rainbow_subscriptions WHERE endpoint = ?').bind(overflowEndpoint).first()).toBeNull();

		const refresh = await request.post(`${origin}/apps/rainbow-hour/push`, {
			headers: { Origin: origin },
			form: { ...baseForm, operation: 'subscribe', endpoint: existingEndpoint, threshold: '85' },
			maxRedirects: 0,
		});
		expect(refresh.status()).toBe(303);

		const update = await request.post(`${origin}/apps/rainbow-hour/push`, {
			headers: { Origin: origin },
			form: { ...baseForm, operation: 'update', endpoint: existingEndpoint, threshold: '60' },
			maxRedirects: 0,
		});
		expect(update.status()).toBe(303);
	} finally {
		await db.prepare('DELETE FROM rainbow_subscriptions WHERE substr(endpoint, 1, length(?1)) = ?1').bind(prefix).run();
		await deleteRainbowSubscription(db, overflowEndpoint);
	}
});

test('advanced radar tuning settings live in a collapsed drawer, persist across reloads, and auto-open on 422', async ({ page, javaScriptEnabled }) => {
	await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006');
	const drawer = page.locator('details[data-advanced-tuning]');
	await expect(drawer).toBeVisible({ timeout: 20000 });
	expect(await drawer.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; })).toBe(false);
	await openAdvanced(page);

	const angleInput = page.getByLabel('Maximum sun angle (°)', { exact: true });
	const radiusInput = page.getByLabel('Rain search radius (miles)', { exact: true });
	const cloudInput = page.getByLabel('Max sun-side clouds (%)', { exact: true });
	const rainProbInput = page.getByLabel('Minimum rain chance (%)', { exact: true });
	const altInput = page.getByLabel('Your altitude (m, optional)', { exact: true });

	await expect(angleInput).toHaveValue('20');
	await expect(radiusInput).toHaveValue('15');
	await expect(cloudInput).toHaveValue('65');
	await expect(rainProbInput).toHaveValue('30');
	await expect(page.locator('[data-angle-hint]')).toContainText('At 20°, arcs reach at least 22° high.');

	await angleInput.fill('42');
	await radiusInput.fill('22');
	await cloudInput.fill('45');
	await rainProbInput.fill('50');
	await altInput.fill('350');
	await page.getByRole('button', { name: 'Apply settings', exact: true }).click();

	await expect(page).toHaveURL(/maxAngle=42/, { timeout: 20000 });
	await expect(page).toHaveURL(/rainRadius=22/);
	await expect(page).toHaveURL(/maxCloud=45/);
	await expect(page).toHaveURL(/minRainProb=50/);
	await expect(page).toHaveURL(/alt=350/);
	await openAdvanced(page);
	await expect(angleInput).toHaveValue('42');
	await expect(radiusInput).toHaveValue('22');
	await expect(cloudInput).toHaveValue('45');
	await expect(rainProbInput).toHaveValue('50');
	await expect(altInput).toHaveValue('350');
	await openSkyDetails(page);
	await expect(page.locator('[data-solar-note]')).toContainText('42°');
	await expect(page.locator('[data-angle-hint]')).toContainText('At 42°, arcs reach at least 0° high.');

	await page.reload();
	await openAdvanced(page);
	await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42');
	await expect(page.getByLabel('Rain search radius (miles)', { exact: true })).toHaveValue('22');
	await expect(page.getByLabel('Max sun-side clouds (%)', { exact: true })).toHaveValue('45');
	await expect(page.getByLabel('Minimum rain chance (%)', { exact: true })).toHaveValue('50');
	await expect(page.getByLabel('Your altitude (m, optional)', { exact: true })).toHaveValue('350');

	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/');
		await openAdvanced(page);
		await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42', { timeout: 20000 });
		await expect(page.getByLabel('Rain search radius (miles)', { exact: true })).toHaveValue('22');
		await expect(page.getByLabel('Max sun-side clouds (%)', { exact: true })).toHaveValue('45');
		await expect(page.getByLabel('Minimum rain chance (%)', { exact: true })).toHaveValue('50');
		await expect(page.getByLabel('Your altitude (m, optional)', { exact: true })).toHaveValue('350');
	}
});

test('invalid maximum sun angle returns 422, auto-opens Advanced drawer, preserves value, and keeps saved preferences', { tag: '@desktop' }, async ({ page, javaScriptEnabled }) => {
	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/?lat=40.7128&lon=-74.006&maxAngle=42');
		await openAdvanced(page);
		await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42', { timeout: 20000 });
	}
	/** @param {string} badAngle */
	async function assertInvalidAngle(badAngle) {
		const response = await page.goto(`/apps/rainbow-hour/?lat=40.7128&lon=-74.006&maxAngle=${badAngle}`);
		expect(response?.status()).toBe(422);
		await expect(page.getByRole('alert')).toContainText('between 10° and 42°');
		const angleInput = page.getByLabel('Maximum sun angle (°)', { exact: true });
		await expect(angleInput).toBeVisible();
		await expect(angleInput).toHaveValue(badAngle);
		await expect(page.getByText('Enable Notifications', { exact: true })).toHaveCount(0);
	}
	await assertInvalidAngle('60');
	await assertInvalidAngle('5');
	if (javaScriptEnabled) {
		await page.goto('/apps/rainbow-hour/');
		await openAdvanced(page);
		await expect(page.getByLabel('Maximum sun angle (°)', { exact: true })).toHaveValue('42', { timeout: 20000 });
	}
});

test('invalid tuning parameters return 422, auto-open Advanced drawer, preserve submitted values, and hide notifications', { tag: '@once' }, async ({ page }) => {
	/** @param {string} param @param {string} label @param {string} value @param {string} text */
	async function assertInvalidParam(param, label, value, text) {
		const response = await page.goto(`/apps/rainbow-hour/?lat=40.7128&lon=-74.006&${param}`);
		expect(response?.status()).toBe(422);
		await expect(page.getByRole('alert')).toContainText(text);
		await expect(page.getByLabel(label, { exact: true })).toBeVisible();
		await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
		await expect(page.getByText('Enable Notifications', { exact: true })).toHaveCount(0);
	}
	await assertInvalidParam('rainRadius=99', 'Rain search radius (miles)', '99', 'between 5 and 25 miles');
	await assertInvalidParam('maxCloud=10', 'Max sun-side clouds (%)', '10', 'between 20% and 95%');
	await assertInvalidParam('minRainProb=95', 'Minimum rain chance (%)', '95', 'between 10% and 80%');
	await assertInvalidParam('alt=99999', 'Your altitude (m, optional)', '99999', 'between -500 and 9000 meters');
});
