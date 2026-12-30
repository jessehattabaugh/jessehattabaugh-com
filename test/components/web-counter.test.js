import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Web Counter displays its initial count without JavaScript and updates dynamically when enhanced', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.webCounter);
	const sample = page.getByRole('region', { name: 'Sample counter' });
	const output = sample.getByRole('status', { name: 'Page views' });
	await expect(output).toHaveText('1,234');
	await expect(output).toHaveCSS('font-variant-numeric', 'tabular-nums');
	if (!javaScriptEnabled) { return; }

	const counter = sample.locator('web-counter:defined');
	await expect(counter).toHaveCount(1);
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

test('Web Counter adapts to host theme tokens without per-app overrides', { tag: '@js' }, async ({ page }) => {
	await page.goto(paths.webCounter);
	const styles = await page.evaluate(async () => {
		await customElements.whenDefined('web-counter');
		const makeHost = (/** @type {Record<string, string>} */ tokens) => {
			const host = document.createElement('div');
			for (const [key, value] of Object.entries(tokens)) {
				host.style.setProperty(key, value);
			}
			const counter = document.createElement('web-counter');
			counter.setAttribute('value', '42');
			host.append(counter);
			document.body.append(host);
			const root = counter.shadowRoot;
			const output = root?.querySelector('output');
			const reels = root?.querySelector('[data-reels]');
			const wheels = root?.querySelectorAll('[data-reels] > span');
			const regularWheel = wheels?.[1];
			const onesWheel = wheels?.[wheels.length - 1];
			const result = {
				outputColor: output ? getComputedStyle(output).color : '',
				regularBg: regularWheel ? getComputedStyle(regularWheel).backgroundColor : '',
				onesBg: onesWheel ? getComputedStyle(onesWheel).backgroundColor : '',
				radius: reels ? Number.parseFloat(getComputedStyle(reels).borderTopLeftRadius) : -1,
			};
			host.remove();
			return result;
		};
		return {
			warm: makeHost({
				'--color-surface': 'rgb(255, 249, 238)',
				'--color-text': 'rgb(61, 57, 48)',
				'--color-accent': 'rgb(56, 95, 73)',
				'--radius': '12px',
			}),
			dark: makeHost({
				'--color-surface': 'rgb(23, 18, 30)',
				'--color-text': 'rgb(245, 237, 248)',
				'--color-accent': 'rgb(213, 175, 245)',
				'--radius': '100px',
			}),
		};
	});
	expect(styles.warm.outputColor).toBe('rgb(61, 57, 48)');
	expect(styles.dark.outputColor).toBe('rgb(245, 237, 248)');
	expect(styles.warm.regularBg).not.toBe(styles.dark.regularBg);
	expect(styles.warm.onesBg).not.toBe(styles.dark.onesBg);
	expect(styles.warm.onesBg).not.toBe(styles.warm.regularBg);
	expect(styles.dark.onesBg).not.toBe(styles.dark.regularBg);
	expect(styles.dark.radius).toBeLessThanOrEqual(8);
});
