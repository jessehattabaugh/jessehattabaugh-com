import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';

// Authored source is the public download contract: comments, import statements,
// CSS nesting, JSON and SVG reach the browser without a compiler changing them.
const assets = [
	['client/enhance/index.js', '/enhance/index.js'],
	['client/components/game-kit/world.js', '/components/game-kit/world.js'],
	['client/styles/main.css', '/styles/main.css'],
	['client/apps/rainbow-hour/app.js', '/apps/rainbow-hour/app.js'],
	['client/apps/rainbow-hour/sw.js', '/apps/rainbow-hour/sw.js'],
	['shared/rainbow-hour/solar.js', '/shared/rainbow-hour/solar.js'],
	['shared/messages/composer.js', '/shared/messages/composer.js'],
	['client/apps/rainbow-hour/icon.svg', '/apps/rainbow-hour/icon.svg'],
	['client/apps/rainbow-hour/icons.svg', '/apps/rainbow-hour/icons.svg'],
	['client/apps/rainbow-hour/manifest.webmanifest', '/apps/rainbow-hour/manifest.webmanifest'],
	['client/games/aether-wing/tilemaps.json', '/games/aether-wing/tilemaps.json'],
];

test('public browser assets preserve the authored files byte-for-byte', { tag: '@once' }, async ({ request }) => {
	for (const [source, path] of assets) {
		// Keep the preview requests sequential even on a single worker.
		/* eslint-disable no-await-in-loop */
		const expected = await readFile(new URL(`../../${source}`, import.meta.url), 'utf8');
		const response = await request.get(path);
		expect(response.status(), path).toBe(200);
		expect(await response.text(), path).toBe(expected);
		/* eslint-enable no-await-in-loop */
	}
});
