import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';
import { expectHighlightedCode } from '../shared/code-highlighting.js';

test('the catalog links to Code Block and its examples have visible syntax colors', async ({ page }) => {
	await page.goto(paths.components);
	const entry = page.getByRole('region', { name: 'code-block', exact: true });
	await entry.getByRole('link', { name: 'Code Block', exact: true }).click();
	await expect(page).toHaveURL(paths.codeBlock);
	const examples = page.getByRole('region', { name: 'Examples', exact: true });
	await Promise.all([
		['HTML source', '<button type="button" class="save">Save</button>'],
		['CSS source', 'button.save { color: #173760; }'],
		['JavaScript source', "const label = 'Save';"],
		['Shell source', "printf '%s' Ready"],
	].map(async ([label, source]) => {
		const sample = examples.getByLabel(label, { exact: true });
		await expect(sample).toBeVisible();
		await expect(sample).toHaveText(source);
	}));
	await expectHighlightedCode(examples.getByLabel('HTML source'));
	await expectHighlightedCode(examples.getByLabel('CSS source'));
	await expectHighlightedCode(examples.getByLabel('JavaScript source'));
	await expectHighlightedCode(examples.getByLabel('Shell source'));
});

test('dynamically created code blocks highlight, recolor on language change, and fall back to plain text', async ({ page, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Dynamic custom element highlighting requires JavaScript.');
	await page.goto(paths.codeBlock);
	await page.evaluate(async () => {
		// @ts-expect-error -- runtime browser import resolved from deployed origin
		await import('/components/code-block/index.js');
		const block = document.createElement('code-block');
		block.setAttribute('language', 'javascript');
		const pre = document.createElement('pre');
		pre.tabIndex = 0;
		pre.setAttribute('aria-label', 'Dynamic example');
		const code = document.createElement('code');
		code.textContent = 'const answer = 42;';
		pre.append(code);
		block.append(pre);
		document.querySelector('main')?.append(block);
	});
	const sample = page.getByLabel('Dynamic example', { exact: true });
	await expect(sample).toHaveText('const answer = 42;');
	await expectHighlightedCode(sample);

	await sample.evaluate((pre) => {
		const code = pre.querySelector('code');
		if (code) { code.textContent = 'button.save { color: #173760; }'; }
		pre.closest('code-block')?.setAttribute('language', 'css');
	});
	await expect(sample).toHaveText('button.save { color: #173760; }');
	await expectHighlightedCode(sample);

	await sample.evaluate((pre) => {
		pre.closest('code-block')?.setAttribute('language', 'unknown-lang');
	});
	await expect(sample).toBeVisible();
	await expect(sample).toHaveText('button.save { color: #173760; }');
});
