import { expect } from '@playwright/test';
import { paths } from '../../../shared/routes.js';

/** Each fixture has its own real account, holiday, and address; cleanup cascades
 * from the identities fixture's users to posts, drafts, votes, and reports. */
export function sighting() {
	const id = crypto.randomUUID(), now = new Date();
	return { title: `Glow ${id}`, holiday: `Festival ${id}`, address: `${id} Light Lane`, today: now.toISOString().slice(0,10), ends: new Date(now.getTime() + 86400000).toISOString().slice(0,10), season: String(now.getUTCFullYear()) };
}
/** @param {import('@playwright/test').Page} page @param {ReturnType<typeof sighting>} fixture */
export async function compose(page, fixture) {
	await page.goto(`${paths.lightsfinder}?view=share&lat=47.6062&lon=-122.3321`);
	const form = page.getByRole('form', { name: 'Share a sighting' });
	await form.getByLabel('Photo', { exact: true }).setInputFiles('client/apps/lightsfinder/icon-192.png');
	await form.getByLabel('Display title').fill(fixture.title);
	await form.getByLabel('What makes it special?').fill('A joyful display visible from the public street.');
	await form.getByLabel('Street address').fill(fixture.address);
	await form.getByLabel('County / district').fill(`County ${fixture.holiday}`);
	await form.getByLabel('State / province').fill('Washington');
	await form.getByLabel('Country', { exact: true }).fill('United States');
	await form.getByLabel('Holiday', { exact: true }).selectOption('other');
	await form.getByLabel('Other holiday name (required for Other)').fill(fixture.holiday);
	await form.getByLabel('Season', { exact: true }).fill(fixture.season);
	await form.getByLabel('Date seen').fill(fixture.today);
	await form.getByLabel('Expected last night').fill(fixture.ends);
	await form.getByRole('checkbox', { name: /I took this photo/ }).check();
	return form;
}
/** @param {import('@playwright/test').Page} page @param {ReturnType<typeof sighting>} fixture */
export async function publish(page, fixture) {
	const form = await compose(page, fixture);
	await form.getByRole('button', { name: 'Publish sighting' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Your sighting is on the map' })).toBeVisible();
	await expect(page.getByRole('article', { name: fixture.title, exact: true })).toBeVisible();
	return page.url();
}
