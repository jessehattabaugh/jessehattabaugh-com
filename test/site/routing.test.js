import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

test('HEAD returns page headers without a body', async ({ request }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP contract checks do not depend on browser viewport or JS.');
	const response = await request.head(paths.messages);
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toContain('text/html');
	const csp = response.headers()['content-security-policy'] ?? '';
	expect(csp).toContain("'inline-speculation-rules'");
	expect(csp).toContain('blob:');
	expect(csp).toContain("base-uri 'none'");
	expect(csp.split(';').find((d) => { return d.trim().startsWith('frame-src'); }) ?? '').toContain('https://www.youtube-nocookie.com');
	expect(csp.split(';').find((d) => { return d.trim().startsWith('script-src'); }) ?? '').not.toContain("'unsafe-inline'");
	expect(response.headers()['content-security-policy-report-only']).toContain("require-trusted-types-for 'script'");
	expect(response.headers()['strict-transport-security']).toContain('max-age=');
	expect(response.headers()['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
	expect(response.headers()['cross-origin-resource-policy']).toBe('same-origin');
	expect(response.headers()['permissions-policy']).toBe('camera=(), microphone=(self), geolocation=(self)');
	expect(response.headers()['cache-control']).toBe('no-cache');
	expect(await response.body()).toHaveLength(0);
	const crunch = await request.head(paths.crunch);
	expect(crunch.headers()['permissions-policy']).toBe('camera=(), microphone=(self), geolocation=(self)');
});

test('app root redirects retain query parameters', async ({ request }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP contract checks do not depend on browser viewport or JS.');
	const response = await request.get(`${paths.rainbow.slice(0, -1)}?lat=47&lon=-122`, { maxRedirects: 0 });
	expect(response.status()).toBe(308);
	const destination = new URL(response.headers().location);
	expect(destination.pathname).toBe(paths.rainbow);
	expect(destination.search).toBe('?lat=47&lon=-122');
});

test('unsupported methods return the allowed methods without performing an action', async ({ request }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP contract checks do not depend on browser viewport or JS.');
	const response = await request.get(paths.logout, { maxRedirects: 0 });
	expect(response.status()).toBe(405);
	expect(response.headers().allow).toBe('POST');
	expect(response.headers()['content-type']).toContain('text/html');
});

test('cross-origin or unverified form submissions are rejected before a mutation', async ({ request }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP contract checks do not depend on browser viewport or JS.');
	const crossOrigin = await request.post(paths.messages, {
		headers: { Origin: 'https://example.org', 'Sec-Fetch-Site': 'cross-site' },
		form: { message: 'This request must not reach persistence.' }, maxRedirects: 0,
	});
	expect(crossOrigin.status()).toBe(403);
	expect(crossOrigin.headers()['content-type']).toContain('text/html');

	const missing = await request.post(paths.messages, {
		form: { message: 'Missing origin proof.' }, maxRedirects: 0,
	});
	expect(missing.status()).toBe(403);

	const badReferer = await request.post(paths.messages, {
		headers: { Referer: 'https://example.org/form' },
		form: { message: 'Cross-origin referer.' }, maxRedirects: 0,
	});
	expect(badReferer.status()).toBe(403);
});

test('oversized form submissions are rejected with 413 and unauthenticated mutations redirect to login', async ({ request, baseURL }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP contract checks do not depend on browser viewport or JS.');
	const { origin } = new URL(baseURL ?? '');
	const unauth = await request.post(paths.messages, {
		headers: { Origin: origin },
		form: { message: 'a'.repeat(140_000) }, maxRedirects: 0,
	});
	expect(unauth.status()).toBe(302);
	expect(unauth.headers().location).toContain(paths.login);

	const oversized = await request.post(paths.login, {
		headers: { Origin: origin },
		form: { email: 'a'.repeat(140_000) }, maxRedirects: 0,
	});
	expect(oversized.status()).toBe(413);
	expect(oversized.headers()['content-type']).toContain('text/html');
});

test('logout clears cookies, storage, and cache via Clear-Site-Data', async ({ request, baseURL }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP contract checks do not depend on browser viewport or JS.');
	const { origin } = new URL(baseURL ?? '');
	const response = await request.post(paths.logout, {
		headers: { Origin: origin },
		form: { returnTo: paths.messages },
		maxRedirects: 0,
	});
	expect(response.status()).toBe(303);
	expect(response.headers()['clear-site-data']).toBe('"cookies", "storage", "cache"');
	expect(response.headers()['cache-control']).toContain('no-store');
});
