import { chromium, expect } from '@playwright/test';
import net from 'node:net';

const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];

/** @type {Promise<{ browser: import('@playwright/test').Browser, port: number }> | null} */
let sharedBrowser = null;
/** @type {Promise<typeof import('lighthouse')> | null} */
let lighthouseModule = null;

/** @returns {Promise<number>} */
function freePort() {
	return new Promise((resolve) => {
		const server = net.createServer();
		server.listen(0, () => {
			const { port } = /** @type {import('net').AddressInfo} */ (server.address());
			server.close(() => {
				resolve(port);
			});
		});
	});
}

// Reuse one Chromium debugging instance per worker across Lighthouse audits.
function ensureBrowser() {
	sharedBrowser ??= (async () => {
		const port = await freePort();
		const browser = await chromium.launch({ args: [`--remote-debugging-port=${port}`, '--disable-quic'] });
		return { browser, port };
	})();
	return sharedBrowser;
}

export async function closeLighthouseBrowser() {
	if (!sharedBrowser) { return; }
	const pending = sharedBrowser;
	sharedBrowser = null;
	const { browser } = await pending;
	await browser.close();
}

/**
 * Category scores are 0–1 (multiply by 100 for the familiar scale).
 * @param {string} url
 * @param {import('@playwright/test').Cookie[]} [cookies] Host-scoped cookies for a protected page.
 * @returns {Promise<Record<string, { score: number | null }>>}
 */
export async function lighthouseAudit(url, cookies) {
	lighthouseModule ??= import('lighthouse');
	const [{ default: lighthouse }, { port }] = await Promise.all([lighthouseModule, ensureBrowser()]);
	/** @type {import('@playwright/test').Browser | null} */
	let connection = null;
	try {
		if (cookies?.length) {
			connection = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
			await connection.contexts()[0].addCookies(cookies);
		}
		const result = await lighthouse(url, {
			port,
			disableStorageReset: Boolean(cookies?.length),
			output: 'json',
			logLevel: 'error',
			onlyCategories: CATEGORIES,
			// Cloudflare appends `X-Robots-Tag: noindex` to every *.workers.dev
			// subdomain (preview URLs) at the edge, which is unoverridable by the
			// Worker. Production (custom domain) is unaffected, so skip this
			// environment-specific audit rather than asserting on a platform artifact.
			skipAudits: ['is-crawlable'],
		});
		if (!result) { throw new Error(`Lighthouse produced no result for ${url}`); }
		if (cookies?.length && result.lhr.finalDisplayedUrl !== url) { throw new Error(`Lighthouse did not reach ${url}`); }
		return result.lhr.categories;
	} finally {
		if (connection) {
			await connection.contexts()[0]?.clearCookies().catch(() => { return undefined; });
			await connection.close().catch(() => { return undefined; });
		}
	}
}

/**
 * @param {string} url
 * @param {import('@playwright/test').Cookie[]} [cookies]
 * @param {number} [minimum]
 */
export async function expectLighthouseScores(url, cookies, minimum = 0.9) {
	const categories = await lighthouseAudit(url, cookies);
	for (const name of CATEGORIES) {
		expect(categories[name]?.score ?? 0, name).toBeGreaterThanOrEqual(minimum);
	}
}
