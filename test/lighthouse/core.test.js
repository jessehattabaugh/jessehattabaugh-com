import { test, authenticate } from '../shared/auth.js';
import { paths, routeCatalog } from '../../shared/routes.js';
import { closeLighthouseBrowser, expectLighthouseScores } from './audit.js';

test.afterAll(closeLighthouseBrowser);

for (const { path } of routeCatalog.filter((route) => { return route.heading; })) {
	test(`${path} scores at least 90 in every Lighthouse category`, { tag: '@lighthouse' }, async ({ baseURL }) => {
		test.setTimeout(90000);
		await expectLighthouseScores(new URL(path, baseURL).href);
	});
}

for (const view of ['share', 'route', 'awards']) {
	test(`Lightsfinder ${view} scores at least 90 in Lighthouse`, { tag: '@lighthouse' }, async ({ baseURL }) => {
		test.setTimeout(90000);
		await expectLighthouseScores(new URL(`${paths.lightsfinder}?view=${view}`, baseURL).href);
	});
}

test('the owner dashboard scores at least 90 in every Lighthouse category', { tag: '@lighthouse' }, async ({ page, context, identities, baseURL }) => {
	test.setTimeout(90000);
	await authenticate(page, await identities.owner());
	const url = new URL(paths.analytics, baseURL).href;
	await expectLighthouseScores(url, await context.cookies(url));
});
