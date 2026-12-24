import { test, expect, authenticate } from '../../shared/auth.js';
import { paths } from '../../../shared/routes.js';
import { publish, sighting } from './fixtures.js';

test('Lightsfinder renders its map, heading, and an honest empty area', async ({ page }) => {
	await page.goto(`${paths.lightsfinder}?lat=-84&lon=10&radius=1&holiday=custom:${crypto.randomUUID()}`);
	await expect(page.getByRole('heading', { name: 'Lightsfinder', exact: true, level: 1 })).toBeVisible();
	await expect(page.getByRole('region', { name: 'Lights map' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'No sightings here yet' })).toBeVisible();
});

test('location is the first discovery action and coordinates are never editable', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.lightsfinder);
	await expect(page.getByRole('heading', { name: 'Find holiday decorations near you.' })).toBeVisible();
	await expect(page.getByLabel(/latitude|longitude/i)).toHaveCount(0);
	const location = page.getByRole('form', { name: 'Find decorations near you' });
	if (!javaScriptEnabled) {
		await expect(location.getByText(/Browser location needs JavaScript/)).toBeVisible();
	} else { await expect(location.getByRole('button', { name: 'Use my location' })).toBeVisible(); }
	await page.getByRole('link', { name: 'Pan east', exact: true }).click();
	await expect(page).toHaveURL(/lon=153\.6/);
	await page.getByRole('link', { name: 'Zoom in', exact: true }).click();
	await expect(page).toHaveURL(/zoom=4/);
});

test('denied location permission leaves map navigation available and allows retry', { tag: '@js' }, async ({ page, context }) => {
	const session = await context.newCDPSession(page);
	await page.goto(paths.lightsfinder);
	await session.send('Browser.setPermission', { permission: { name: 'geolocation' }, setting: 'denied', origin: new URL(page.url()).origin });
	const location = page.getByRole('form', { name: 'Find decorations near you' });
	await location.getByRole('button', { name: 'Use my location' }).click();
	await expect(location.getByRole('status')).toContainText('Location permission denied');
	await expect(location.getByRole('button', { name: 'Use my location' })).toBeEnabled();
	await page.getByRole('link', { name: 'Pan east', exact: true }).click();
	await expect(page.getByRole('region', { name: 'Lights map' })).toBeVisible();
});

test('dragging the map searches its new center, wheel zooms, and back restores the area', { tag: '@once' }, async ({ page }) => {
	await page.goto(`${paths.lightsfinder}?lat=51.5&lon=0&zoom=12`);
	const map = page.getByRole('group', { name: 'Street map with holiday light sightings' });
	await expect(map).toHaveAttribute('data-slippy', 'true');
	await map.scrollIntoViewIfNeeded();
	const bounds = await map.boundingBox();
	if (!bounds) { throw new Error('Map missing'); }
	await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
	await page.mouse.down();
	await page.mouse.move(bounds.x + bounds.width / 2 + 90, bounds.y + bounds.height / 2 + 30, { steps: 8 });
	await page.mouse.up();
	await expect(page).not.toHaveURL(/lon=0&/);
	const dragged = page.url();
	await map.hover(); await page.mouse.wheel(0, -100);
	await expect(page).toHaveURL(/zoom=13/);
	await page.goBack(); await expect(page).toHaveURL(dragged);
	await expect(map).toBeVisible();
});

test('touch dragging and pinch zoom search the selected area', { tag: '@touch' }, async ({ page, context }) => {
	await page.goto(`${paths.lightsfinder}?lat=51.5&lon=0&zoom=12`);
	const map = page.getByRole('group', { name: 'Street map with holiday light sightings' });
	await expect(map).toHaveAttribute('data-slippy', 'true');
	await map.scrollIntoViewIfNeeded();
	const bounds = await map.boundingBox(); if (!bounds) { throw new Error('Map missing'); }
	const session = await context.newCDPSession(page), x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
	await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - 25, y, id: 1 }, { x: x + 25, y, id: 2 }] });
	await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 65, y: y + 25, id: 1 }, { x: x + 65, y: y + 25, id: 2 }] });
	await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await expect(page).toHaveURL(/zoom=13/);
	await expect(page).not.toHaveURL(/lat=51.5&/);
	await expect(map).toBeVisible();
});

test('keyboard navigation pans and zooms the map while keeping focus', { tag: '@once' }, async ({ page }) => {
	await page.goto(`${paths.lightsfinder}?lat=51.5&lon=0&zoom=12`);
	const map = page.getByRole('group', { name: 'Street map with holiday light sightings' });
	await expect(map).toHaveAttribute('data-slippy', 'true');
	await map.scrollIntoViewIfNeeded();
	await map.focus();
	await page.keyboard.press('ArrowRight');
	await expect(map).toBeFocused();
	await expect.poll(() => { return Number(new URL(page.url()).searchParams.get('lon')); }).toBeGreaterThan(.04);
	await expect(map).toBeFocused();
	await page.keyboard.press('+');
	await expect(page).toHaveURL(/zoom=13/);
});

test('locating the browser preserves filters and reveals nearby published decorations on the map', { tag: '@js' }, async ({ page, context, identities }) => {
	await authenticate(page, identities.create());
	const fixture = sighting(); await publish(page, fixture);
	const holidayKey = `custom:${fixture.holiday.toLowerCase()}`;
	const holiday = encodeURIComponent(holidayKey);
	await page.goto(`${paths.lightsfinder}?holiday=${holiday}&lat=0&lon=0&zoom=3`);
	await expect(page.getByRole('article', { name: fixture.title, exact: true })).toHaveCount(0);
	await context.setGeolocation({ latitude: 47.6062, longitude: -122.3321 });
	await context.grantPermissions(['geolocation']);
	await page.getByRole('form', { name: 'Find decorations near you' }).getByRole('button', { name: 'Use my location' }).click();
	await expect(page).toHaveURL(/lat=47\.606200/);
	await expect(page).toHaveURL(/lon=-122\.332100/);
	await expect(page).toHaveURL(/zoom=12/);
	await expect(page.getByRole('form', { name: 'Find lights', exact: true }).getByLabel('Holiday', { exact: true })).toHaveValue(holidayKey);
	await expect(page.getByRole('article', { name: fixture.title, exact: true })).toBeVisible();
	await page.getByRole('region', { name: 'Lights map' }).getByRole('link', { name: `View ${fixture.title}`, exact: true }).click();
	await expect(page).toHaveURL(/post=/);
	await expect(page.getByRole('article', { name: fixture.title, exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Share this sighting', exact: true })).toBeVisible();
});
