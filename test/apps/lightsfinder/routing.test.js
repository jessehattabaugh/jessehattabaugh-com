import { test, expect, authenticate } from '../../shared/auth.js';
import { paths } from '../../../shared/routes.js';
import { publish, sighting } from './fixtures.js';

test('a road-based circuit respects its budget, or explicitly reports service unavailability', { tag: '@desktop' }, async ({ page, identities }) => {
	await authenticate(page, identities.create());
	const fixture = sighting();
	await publish(page, fixture);
	await page.getByRole('link', { name: 'Plan a drive', exact: true }).click();
	const form = page.getByRole('form', { name: 'Plan a lights loop' });
	await form.getByLabel('Maximum distance').fill('10');
	await form.getByLabel('Maximum driving time').fill('30');
	await form.getByRole('button', { name: 'Make my lights loop' }).click();
	const unavailable = page.getByRole('alert').filter({ hasText: 'Driving directions are temporarily unavailable' });
	await expect(page.getByRole('heading', { name: 'Your lights loop', exact: true }).or(unavailable)).toBeVisible({ timeout: 45000 });
	if (await unavailable.isVisible()) {
		await expect(page.getByLabel('Maximum distance')).toHaveValue('10'); return;
	}
	await expect(page.getByRole('region', { name: 'Your lights loop' }).getByRole('link', { name: fixture.title })).toBeVisible();
	const metrics = await page.getByRole('region', { name: 'Your lights loop' }).innerText();
	expect(Number(metrics.match(/([\d.]+) km/)?.[1])).toBeLessThanOrEqual(10);
	expect(Number(metrics.match(/(\d+) min/)?.[1])).toBeLessThanOrEqual(30);
	await expect(page.getByText('Return to your starting point', { exact: true })).toBeVisible();
	await page.getByText('Turn-by-turn road directions', { exact: true }).click();
	await expect(page.getByRole('link', { name: 'Open driving directions' })).toBeVisible();
});

test('an empty area offers an honest route result and past seasons stay opt-in', async ({ page }) => {
	const holiday = `custom:${crypto.randomUUID()}`;
	await page.goto(`${paths.lightsfinder}?holiday=${holiday}&view=route&plan=1&lat=-84&lon=20&km=1&minutes=5`);
	await expect(page.getByRole('status').filter({ hasText: 'No current lights fit this driving budget' })).toBeVisible();
	await page.getByRole('link', { name: 'Explore', exact: true }).click();
	await expect(page.getByRole('checkbox', { name: /Include likely spots/ })).not.toBeChecked();
	await page.getByRole('checkbox', { name: /Include likely spots/ }).check();
	await page.getByRole('button', { name: 'Find lights' }).click();
	await expect(page.getByRole('checkbox', { name: /Include likely spots/ })).toBeChecked();
});
