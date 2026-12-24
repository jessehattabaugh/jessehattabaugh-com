import { test, authenticate } from '../shared/auth.js';
import { gameKitReference, paths, routeCatalog } from '../../shared/routes.js';
import { closeLighthouseBrowser, expectLighthouseScores } from './audit.js';

const representativeGameKit = gameKitReference('game-layer');
const representativeAppDocs = paths.messagesDocs;
const auditedRoutes = routeCatalog.filter(({ path, heading }) => {
	if (!heading) { return false; }
	if (path.startsWith(paths.gameKit) && path !== paths.gameKit && path !== representativeGameKit) { return false; }
	if (path.startsWith(paths.apps) && path.endsWith('/about/') && path !== representativeAppDocs) { return false; }
	return true;
});

test.afterAll(closeLighthouseBrowser);

for (const { path } of auditedRoutes) {
	test(`${path} scores at least 90 in every Lighthouse category`, { tag: '@lighthouse' }, async ({ baseURL }) => {
		test.setTimeout(90000);
		await expectLighthouseScores(new URL(path, baseURL).href);
	});
}

test('the owner dashboard scores at least 90 in every Lighthouse category', { tag: '@lighthouse' }, async ({ page, context, identities, baseURL }) => {
	test.setTimeout(90000);
	await authenticate(page, await identities.owner());
	const url = new URL(paths.analytics, baseURL).href;
	await expectLighthouseScores(url, await context.cookies(url));
});
