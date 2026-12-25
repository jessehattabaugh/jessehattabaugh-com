import { test, expect } from '@playwright/test';
import { expectImageLoaded } from '../../shared/fixtures.js';

test('the Jessages feed opens with Jesse’s profile header and overlapping avatar', async ({ page }) => {
	await page.goto('/apps/messages/');
	const profile = page.getByRole('region', { name: 'Jesse Hattabaugh', exact: true });
	await expect(profile).toBeVisible();

	const banner = profile.locator('[data-profile-banner] img');
	const avatar = profile.locator('[data-profile-avatar] img');
	await expect(banner).toHaveAttribute('src', '/apps/messages/banner.webp');
	await expect(avatar).toHaveAttribute('src', '/branding/avatar-256.webp');
	await expectImageLoaded(banner);
	await expectImageLoaded(avatar);

	const timelineBox = await page.locator('[data-timeline]').boundingBox();
	const profileBox = await profile.boundingBox();
	const bannerBox = await profile.locator('[data-profile-banner]').boundingBox();
	const avatarBox = await profile.locator('[data-profile-avatar]').boundingBox();
	const feedBox = await page.getByRole('region', { name: 'Public feed', exact: true }).boundingBox();
	if (!timelineBox || !profileBox || !bannerBox || !avatarBox || !feedBox) {
		throw new Error('Expected timeline, profile, banner, avatar, and feed bounding boxes');
	}
	expect(Math.abs(bannerBox.x - timelineBox.x)).toBeLessThanOrEqual(2);
	expect(Math.abs(bannerBox.width - timelineBox.width)).toBeLessThanOrEqual(2);
	expect(await page.evaluate(() => { return document.documentElement.scrollWidth <= window.innerWidth; })).toBe(true);
	expect(avatarBox.y).toBeLessThan(bannerBox.y + bannerBox.height);
	expect(avatarBox.y + avatarBox.height).toBeGreaterThan(bannerBox.y + bannerBox.height);
	expect(profileBox.y + profileBox.height).toBeLessThanOrEqual(feedBox.y + 1);

	await expect(profile.getByRole('heading', { name: 'Jesse Hattabaugh', level: 2, exact: true })).toBeVisible();
	await expect(profile.getByText('@jessehattabaugh', { exact: true })).toBeVisible();
	await expect(profile.getByText('Raised by a pack of feral barn cats', { exact: true })).toBeVisible();
	await expect(profile.getByText('Retro video games, generative AI, Bitcoin, photographs of flowers, mushrooms, weird old cars, country music', { exact: true })).toBeVisible();
	await expect(profile.getByText('(dude/y’all)', { exact: true })).toBeVisible();
	await expect(profile.getByText('Portland, OR', { exact: true })).toBeVisible();

	const website = profile.getByRole('link', { name: 'jessehattabaugh.com', exact: true });
	await expect(website).toBeVisible();
	await expect(website).toHaveAttribute('href', '/');
	const websiteBox = await website.boundingBox();
	if (!websiteBox) { throw new Error('Expected website link bounding box'); }
	expect(websiteBox.height).toBeGreaterThanOrEqual(44);

	await expect(profile.getByText('Joined November 2006', { exact: true })).toBeVisible();
	await expect(profile.getByText('Edit profile')).toHaveCount(0);
	await expect(profile.getByText('Get verified')).toHaveCount(0);
	await expect(profile.getByText('Following')).toHaveCount(0);
	await expect(profile.getByText('Followers')).toHaveCount(0);
});
