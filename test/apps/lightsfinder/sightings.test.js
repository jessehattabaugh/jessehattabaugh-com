import { test, expect, authenticate } from '../../shared/auth.js';
import { paths } from '../../../shared/routes.js';
import { compose, publish, sighting } from './fixtures.js';

test('all Lightsfinder screens have an accessible heading and controls', async ({ page }) => {
	await page.goto(paths.apps);
	await page.getByRole('link', { name: 'Open Lightsfinder', exact: true }).click();
	// Each navigation and assertion must finish before the next screen opens.
	/* eslint-disable no-await-in-loop */
	for (const [link, heading] of [['Plan a drive', 'How far do you want to drive?'], ['Season awards', 'Who has the best lights?'], ['Share lights', 'Where did you see the lights?']]) {
		await page.getByRole('navigation', { name: 'Lightsfinder', exact: true }).getByRole('link', { name: new RegExp(link) }).click();
		await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
	}
	/* eslint-enable no-await-in-loop */
	await expect(page.getByRole('link', { name: 'Sign in to share lights' })).toBeVisible();
	await expect(page.getByRole('form', { name: 'Share a sighting' })).toHaveCount(0);
});

test('photo publication survives field validation, preserves its draft, and never repeats on reload', async ({ page, identities }) => {
	await authenticate(page, identities.create());
	const fixture = sighting(), form = await compose(page, fixture);
	// Browser accepts this date, server rejects it because it predates the sighting.
	await form.getByLabel('Expected last night').fill('2000-01-01');
	await form.getByRole('button', { name: 'Publish sighting' }).click();
	await expect(page.getByRole('alert')).toContainText('Complete every required field');
	await expect(page.getByLabel('Display title')).toHaveValue(fixture.title);
	await expect(page.getByLabel('Street address')).toHaveValue(fixture.address);
	await expect(page.getByRole('img', { name: 'Your saved photo, ready to publish' })).toBeVisible();
	await page.getByLabel('Expected last night').fill(fixture.ends);
	await page.getByRole('button', { name: 'Publish sighting' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Your sighting is on the map' })).toBeVisible();
	const detail = page.url();
	await page.reload();
	await expect(page.getByRole('article', { name: fixture.title, exact: true })).toBeVisible();
	expect(page.url()).toBe(detail);
	// Owners cannot rate their own posts; removal works as an ordinary form POST.
	await expect(page.getByRole('form', { name: `Rate ${fixture.title}` })).toHaveCount(0);
	await page.getByRole('form', { name: `Report ${fixture.title}` }).getByRole('button', { name: 'Send report' }).click();
	await expect(page.getByText('○ Lights taken down / season ended', { exact: true })).toBeVisible();
	await page.goto(`${paths.lightsfinder}?holiday=${encodeURIComponent(`custom:${fixture.holiday.toLowerCase()}`)}`);
	await expect(page.getByRole('article', { name: fixture.title, exact: true })).toHaveCount(0);
});

test('verified accounts can update ratings, qualify for scoped standings, and flag spam', async ({ page, identities }) => {
	const fixture = sighting();
	await authenticate(page, identities.create());
	const detail = await publish(page, fixture);
	await authenticate(page, identities.create());
	await page.goto(detail);
	const rating = page.getByRole('form', { name: `Rate ${fixture.title}` });
	await rating.getByLabel('Your rating').selectOption('5');
	await rating.getByRole('button', { name: 'Save rating' }).click();
	await expect(page.getByRole('article', { name: fixture.title }).getByText(/★ 5.0/)).toBeVisible();
	await page.getByRole('form', { name: `Rate ${fixture.title}` }).getByLabel('Your rating').selectOption('4');
	await page.getByRole('button', { name: 'Save rating' }).click();
	await expect(page.getByRole('article', { name: fixture.title }).getByText(/★ 4.0.*1 ratings/)).toBeVisible();
	await page.getByRole('form', { name: `Report ${fixture.title}` }).getByLabel('Report reason').selectOption('spam');
	await page.getByRole('button', { name: 'Send report' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Report received' })).toBeVisible();
	await page.getByRole('link', { name: 'Season awards', exact: true }).click();
	const awards = page.getByRole('form', { name: 'Award region' });
	await awards.getByLabel('Region name').fill(`County ${fixture.holiday}`);
	await awards.getByLabel('Country of region').fill('United States');
	await awards.getByLabel('State of county').fill('Washington');
	await awards.getByRole('button', { name: 'Show standings' }).click();
	await expect(page.getByRole('list', { name: 'Award standings' }).getByRole('link', { name: fixture.address })).toBeVisible();
	await expect(page.getByText('No award yet. An address needs at least 3 distinct voters to qualify.')).toBeVisible();

	await authenticate(page, identities.create());
	await page.goto(detail);
	const secondRating = page.getByRole('form', { name: `Rate ${fixture.title}` });
	await secondRating.getByLabel('Your rating').selectOption('5');
	await secondRating.getByRole('button', { name: 'Save rating' }).click();
	await expect(page.getByRole('article', { name: fixture.title }).getByText(/★ 4\.5.*2 ratings/)).toBeVisible();

	await authenticate(page, identities.create());
	await page.goto(detail);
	const thirdRating = page.getByRole('form', { name: `Rate ${fixture.title}` });
	await thirdRating.getByLabel('Your rating').selectOption('5');
	await thirdRating.getByRole('button', { name: 'Save rating' }).click();
	await expect(page.getByRole('article', { name: fixture.title }).getByText(/★ 4\.7.*3 ratings/)).toBeVisible();

	await page.getByRole('link', { name: 'Season awards', exact: true }).click();
	const qualified = page.getByRole('form', { name: 'Award region' });
	await qualified.getByLabel('Region name').fill(`County ${fixture.holiday}`);
	await qualified.getByLabel('Country of region').fill('United States');
	await qualified.getByLabel('State of county').fill('Washington');
	await qualified.getByRole('button', { name: 'Show standings' }).click();
	await expect(page.getByText(/Current frontrunner/)).toBeVisible();
	await expect(page.getByRole('heading', { name: fixture.address, exact: true })).toBeVisible();
	await expect(page.getByText(/3 distinct voters/)).toBeVisible();
});

test('the owner can resolve spam reports; ordinary viewers cannot see moderation controls', async ({ page, identities }) => {
	const fixture = sighting();
	await authenticate(page, identities.create());
	const detail = await publish(page, fixture);
	await page.getByRole('form', { name: `Report ${fixture.title}` }).getByLabel('Report reason').selectOption('spam');
	await page.getByRole('button', { name: 'Send report' }).click();
	await page.goto(`${paths.lightsfinder}?view=moderation`);
	await expect(page.getByRole('alert')).toContainText('Only the site owner');
	await authenticate(page, await identities.owner());
	await page.goto(`${paths.lightsfinder}?view=moderation`);
	const review = page.getByRole('article', { name: `Review ${fixture.title}`, exact: true });
	await review.getByLabel(`Decision for ${fixture.title}`).selectOption('hidden');
	await review.getByRole('button', { name: 'Resolve report' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Report resolved' })).toBeVisible();
	await authenticate(page, identities.create());
	const response = await page.goto(detail);
	expect(response?.status()).toBe(404);
	await expect(page.getByRole('alert')).toContainText('no longer available');
});

test('Lightsfinder is installable and offers a truthful offline shell', { tag: '@js' }, async ({ page, context }) => {
	await page.goto(paths.lightsfinder);
	await page.evaluate(async () => { await navigator.serviceWorker.ready; });
	await page.reload();
	await context.setOffline(true);
	await page.goto(`${paths.lightsfinder}?offline=1`);
	await expect(page.getByRole('heading', { name: 'The glow will be back.' })).toBeVisible();
	await expect(page.getByText(/Fresh sightings, photos, maps, and driving directions need an internet connection/)).toBeVisible();
	await context.setOffline(false);
	await page.getByRole('link', { name: 'Try Lightsfinder again' }).click();
	await expect(page.getByRole('heading', { name: 'Lightsfinder', exact: true })).toBeVisible();
});
