import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Web Counter displays its initial count without JavaScript and updates dynamically when enhanced', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.webCounter);
	const sample = page.getByRole('region', { name: 'Sample counter' });
	const output = sample.getByRole('status', { name: 'Page views' });
	await expect(output).toHaveText('1,234');
	await expect(output).toHaveCSS('font-variant-numeric', 'tabular-nums');
	if (!javaScriptEnabled) { return; }

	await page.evaluate(() => { return customElements.whenDefined('web-counter'); });
	const counter = sample.locator('web-counter');
	await counter.evaluate((element) => { element.setAttribute('value', '7'); });
	await expect(output).toHaveText('7');
	await counter.evaluate((element) => { element.setAttribute('value', '0'); });
	await expect(output).toHaveText('0');
	await counter.evaluate((element) => { element.setAttribute('value', '-1'); });
	await expect(output).toHaveText('0');

	await sample.evaluate((region) => {
		const next = document.createElement('web-counter');
		next.setAttribute('value', '12345');
		next.setAttribute('leading-zeros', '3');
		const label = document.createElement('span');
		label.slot = 'label';
		label.textContent = 'Visits';
		next.append(label);
		region.querySelector('web-counter')?.replaceWith(next);
	});
	await expect(output).toHaveText('12,345');
	await expect(output).toHaveCSS('font-variant-numeric', 'tabular-nums');
	await expect(sample.getByText('Visits', { exact: true })).toBeVisible();
});
