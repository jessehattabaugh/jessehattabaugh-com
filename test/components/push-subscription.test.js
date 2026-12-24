import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Push Subscription stays hidden without JavaScript and links to browser setup instructions when unconfigured', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.pushSubscription);
	const sample = page.getByRole('region', { name: 'Sample control', exact: true });
	const button = sample.getByRole('button', { name: 'Enable notifications', exact: true });
	const fallbackLink = sample.getByRole('link', { name: 'Enable notifications', exact: true });

	if (!javaScriptEnabled) {
		await expect(button).toBeHidden();
		await expect(sample.locator('a[data-push-instructions]')).toBeHidden();
		return;
	}

	await expect(sample.locator('push-subscription:defined')).toHaveCount(1);
	await expect(button).toBeHidden();
	await expect(fallbackLink).toBeVisible();
	await expect(fallbackLink).toHaveCSS('min-height', '44px');
	await expect(fallbackLink).toHaveAttribute('href', `${paths.notifications}#chrome`);
	await fallbackLink.click();
	await expect(page.getByRole('heading', { name: 'Enable Push Notifications', level: 1, exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Chrome', level: 2, exact: true })).toBeVisible();
});
