import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('apps gallery highlights web features and opens each app directly', async ({ page }) => {
	await page.goto(paths.apps);
	const main = page.getByRole('main');
	const names = ['Jessages', 'Rainbow Hour', 'Crunch Time', 'Lightsfinder'];
	await expect(main.getByRole('heading', { level: 2 })).toHaveText(names);
	const destinations = [paths.messages, paths.rainbow, paths.crunch, paths.lightsfinder];
	const features = ['Passkeys (WebAuthn)', 'Web Storage', 'DeviceMotion', 'Web Share'];
	await Promise.all(names.map(async (name, index) => {
		const link = main.getByRole('link', { name: `Open ${name}`, exact: true });
		await expect(link).toBeVisible();
		await expect(link).toHaveAttribute('href', destinations[index]);
		const row = main.getByRole('listitem').filter({ has: page.getByRole('link', { name: `Open ${name}`, exact: true }) });
		await expect(row.locator('install')).toHaveCount(0);
		await expect(row.getByText(features[index], { exact: true })).toBeVisible();
		const cardBox = await row.boundingBox();
		const tagsBox = await row.getByRole('list', { name: 'Web platform features', exact: true }).boundingBox();
		const linkBox = await link.boundingBox();
		if (!cardBox || !tagsBox || !linkBox) { throw new Error(`Expected bounding boxes for ${name}`); }
		expect(linkBox.y).toBeGreaterThanOrEqual(tagsBox.y + tagsBox.height - 1);
		expect(linkBox.x).toBeGreaterThan(cardBox.x + cardBox.width / 2);
		expect(linkBox.x + linkBox.width).toBeGreaterThanOrEqual(cardBox.x + cardBox.width - 40);
		expect(linkBox.y + linkBox.height).toBeGreaterThanOrEqual(cardBox.y + cardBox.height - 40);
	}));
	await main.getByRole('link', { name: 'Open Jessages', exact: true }).click({ position: { x: 24, y: 48 } });
	await expect(page.getByRole('heading', { name: 'Jessages', level: 1, exact: true })).toBeVisible();
	await page.goBack();
	await main.getByRole('link', { name: 'Open Rainbow Hour', exact: true }).click();
	await page.getByRole('link', { name: 'About Rainbow Hour', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'About Rainbow Hour', level: 1, exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Open Rainbow Hour', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Rainbow Hour', exact: true })).toBeVisible();
});
