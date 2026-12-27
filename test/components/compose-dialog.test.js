import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('Compose Dialog opens for compose and reply with context preview and closes cleanly', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.composeDialog);
	const region = page.getByRole('region', { name: 'Interactive modal with reply context', exact: true });
	const newPost = region.getByRole('link', { name: 'New post', exact: true });
	const reply = region.getByRole('link', { name: /^Reply\b/ });
	await expect(newPost).toBeVisible();
	await expect(reply).toBeVisible();
	await expect(region.locator('dialog')).toBeHidden();

	if (!javaScriptEnabled) { return; }

	await expect(region.locator('compose-dialog:defined')).toHaveCount(1);
	await page.evaluate(() => {
		/** @type {Array<string>} */
		const events = [];
		Object.assign(window, { __dialogEvents: events });
		document.addEventListener('compose-open', (event) => {
			events.push(`open:${/** @type {CustomEvent<{ mode: string }>} */ (event).detail.mode}`);
		});
		document.addEventListener('compose-close', () => { events.push('close'); });
	});

	await reply.click();
	const replyDialog = page.getByRole('dialog', { name: 'Reply', exact: true });
	await expect(replyDialog).toBeVisible();
	await expect(replyDialog.locator('[data-reply-context]')).toContainText('Spotted a faint double rainbow over the river this evening.');
	await expect(replyDialog.locator('input[name="replyTo"]')).toHaveValue('demo-1');
	await expect(replyDialog.getByRole('button', { name: 'Reply', exact: true })).toBeVisible();
	await replyDialog.getByRole('link', { name: 'Close composer', exact: true }).click();
	await expect(replyDialog).toBeHidden();

	await newPost.click();
	const composeDialog = page.getByRole('dialog', { name: 'New post', exact: true });
	await expect(composeDialog).toBeVisible();
	await expect(composeDialog.locator('[data-reply-context]')).toBeHidden();
	await expect(composeDialog.locator('input[name="replyTo"]')).toHaveValue('');
	await expect(composeDialog.getByRole('button', { name: 'Post', exact: true })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(composeDialog).toBeHidden();

	await expect.poll(() => {
		return page.evaluate(() => { return /** @type {Window & { __dialogEvents?: string[] }} */ (window).__dialogEvents; });
	}).toEqual(['open:reply', 'close', 'open:compose', 'close']);
});

test('an initially open dialog keeps its compose URL while upgrading to modal', { tag: '@once' }, async ({ page }) => {
	await page.goto(paths.composeDialog);
	const result = await page.evaluate(async () => {
		const element = document.querySelector('compose-dialog');
		if (!(element instanceof HTMLElement)) { throw new Error('Compose dialog example is missing.'); }
		const clone = element.cloneNode(true);
		if (!(clone instanceof HTMLElement)) { throw new Error('Compose dialog example could not be cloned.'); }
		const dialog = clone.querySelector('dialog');
		if (!(dialog instanceof HTMLDialogElement)) { throw new Error('Compose dialog example has no dialog.'); }
		dialog.setAttribute('open', '');
		const upgraded = new Promise((resolve) => {
			dialog.addEventListener('close', () => {
				setTimeout(() => { resolve({ search: location.search, modal: dialog.matches(':modal') }); }, 0);
			}, { once: true });
		});
		history.replaceState(null, '', '?compose=1');
		element.replaceWith(clone);
		const afterUpgrade = await upgraded;
		const closed = new Promise((resolve) => {
			dialog.addEventListener('close', () => {
				setTimeout(() => { resolve({ search: location.search, open: dialog.open }); }, 0);
			}, { once: true });
		});
		dialog.close();
		return { afterUpgrade, afterClose: await closed };
	});

	expect(result.afterUpgrade).toEqual({ search: '?compose=1', modal: true });
	expect(result.afterClose).toEqual({ search: '', open: false });
});
