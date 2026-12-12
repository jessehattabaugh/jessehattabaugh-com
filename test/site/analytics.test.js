import { expect, signIn, test } from '../shared/messages.js';
import { paths } from '../../shared/routes.js';
import { closeLighthouseBrowser, expectLighthouseScores } from '../shared/lighthouse.js';

test('branch previews display a blank counter', async ({ page }) => {
	await page.goto(paths.colophon);
	const footer = page.getByRole('contentinfo');
	const output = footer.getByRole('status', { name: 'Page views' });
	await expect(output).toBeVisible();
	await expect(output).toHaveText('');
	await expect(footer.getByText('Page views · last 30 days')).toBeVisible();
});

test('signed-out visitors are sent to sign in to view analytics', async ({ page }) => {
	await page.goto(paths.analytics);
	await expect(page).toHaveURL(/\/login\?returnTo=%2Fadmin%2Fanalytics%2F$/);
	await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
});

test('a signed-in visitor cannot open analytics', async ({ page, identities }) => {
	await signIn(page, identities.create());
	await expect(page.getByRole('link', { name: 'Visitor analytics' })).toHaveCount(0);
	const response = await page.goto(paths.analytics);
	expect(response?.status()).toBe(403);
	await expect(page.getByText('Only the site owner can view visitor analytics.')).toBeVisible();
});

test('the site owner can open analytics and switch date ranges on a preview', async ({ page, identities }) => {
	await signIn(page, await identities.owner());
	await page.getByRole('link', { name: 'Visitor analytics' }).click();
	await expect(page.getByRole('heading', { name: 'Visitor analytics', level: 1 })).toBeVisible();
	await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
	await expect(page.getByRole('status').filter({ hasText: 'Cloudflare Web Analytics is unavailable in this environment.' })).toBeVisible();
	const range = page.getByLabel('Date range');
	await expect(range).toHaveValue('30');
	await range.selectOption('7');
	await page.getByRole('button', { name: 'Apply', exact: true }).click();
	await expect(page).toHaveURL(/\/admin\/analytics\/\?days=7$/);
	await expect(range).toHaveValue('7');
	await page.goto(`${paths.analytics}?days=invalid`);
	await expect(range).toHaveValue('30');
});

test.afterAll(closeLighthouseBrowser);

test('the owner dashboard scores at least 90 in every Lighthouse category', async ({ page, context, identities, baseURL }, testInfo) => {
	test.skip(testInfo.project.name !== 'Lighthouse', 'Lighthouse runs in the dedicated Lighthouse project.');
	test.setTimeout(90000);
	await signIn(page, await identities.owner());
	const url = new URL(paths.analytics, baseURL).href;
	await expectLighthouseScores(url, await context.cookies(url));
});
