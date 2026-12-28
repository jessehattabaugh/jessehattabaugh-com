/** @param {import('@playwright/test').Page} page */
export async function openAdvanced(page) {
	const drawer = page.locator('details[data-advanced-tuning]');
	if (!(await drawer.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; }))) {
		await drawer.locator('summary').click();
	}
}

/** @param {import('@playwright/test').Page} page */
export async function openSkyDetails(page) {
	const details = page.locator('details[data-sky-details]');
	if ((await details.count()) > 0 && !(await details.evaluate((el) => { return el instanceof HTMLDetailsElement && el.open; }))) {
		await details.locator('summary').click();
	}
}
