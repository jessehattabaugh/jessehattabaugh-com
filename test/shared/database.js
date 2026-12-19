/** A real D1 REST driver, used for fixture setup/cleanup and email-link retrieval. */
import { readConfig } from '../../build/shared/preview.js';

/** @type {Promise<import('@cloudflare/workers-types').D1Database> | undefined} */
let connection;

/** @param {string | undefined} name */
function assertPreviewConfig(name) {
	const token = process.env.E2E_CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN;
	const account = process.env.CLOUDFLARE_ACCOUNT_ID;
	const config = readConfig();
	if (!token || !account || !name?.startsWith(`${config.name}-preview-`)) {
		throw new Error('Stateful E2E tests require E2E_CLOUDFLARE_API_TOKEN (or CLOUDFLARE_API_TOKEN), CLOUDFLARE_ACCOUNT_ID, and PREVIEW_DB_NAME for an isolated preview database.');
	}
	return { token, account, config };
}

/** @param {ReturnType<typeof readConfig>} config @param {string | undefined} uuid */
function assertNotProductionDatabase(config, uuid) {
	if (!uuid || config.d1_databases.some((item) => { return item.database_id === uuid; })) {
		throw new Error('Refusing to use an unverified or production database for test fixtures.');
	}
}

/** @param {string} sql */
function isReadOnlySql(sql) {
	const trimmed = sql.trim().replace(/;\s*$/, '');
	return /^SELECT\b/i.test(trimmed) && !trimmed.includes(';');
}

/** @param {string} account @param {string} token @param {string} path @param {unknown} [body] @param {{ retryable?: boolean, attempt?: number }} [options] @returns {Promise<any>} */
async function d1Api(account, token, path, body, options = {}) {
	const { retryable = body === undefined, attempt = 1 } = options;
	/** @type {Response} */
	let response;
	try {
		response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database${path}`, {
			method: body === undefined ? 'GET' : 'POST',
			headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	} catch (error) {
		if (!retryable || attempt >= 3) { throw error; }
		await new Promise((resolve) => { setTimeout(resolve, attempt * 500); });
		return d1Api(account, token, path, body, { retryable, attempt: attempt + 1 });
	}
	if (retryable && response.status >= 500 && attempt < 3) {
		await new Promise((resolve) => { setTimeout(resolve, attempt * 500); });
		return d1Api(account, token, path, body, { retryable, attempt: attempt + 1 });
	}
	const data = await response.json();
	if (!response.ok || !data.success) { throw new Error('Cloudflare D1 fixture request failed. Check account and token permissions.'); }
	return data.result;
}

/** Resolve and verify the preview D1 database UUID once for the test run.
 * @param {string} name
 * @returns {Promise<string>} */
export async function resolvePreviewDatabaseUuid(name) {
	const { token, account, config } = assertPreviewConfig(name);
	/** @param {number} [pageNumber] @returns {Promise<{ name: string, uuid?: string } | undefined>} */
	async function findDatabase(pageNumber = 1) {
		const databases = await d1Api(account, token, `?per_page=100&page=${pageNumber}`);
		const database = databases.find((/** @type {{ name: string }} */ item) => {
			return item.name === name;
		});
		if (database || databases.length < 100) {
			return database;
		}
		return findDatabase(pageNumber + 1);
	}
	const database = await findDatabase();
	assertNotProductionDatabase(config, database?.uuid);
	return /** @type {string} */ (database?.uuid);
}

async function connect() {
	const name = process.env.PREVIEW_DB_NAME;
	const { token, account, config } = assertPreviewConfig(name);
	const cachedUuid = process.env.PREVIEW_DB_UUID;
	let uuid = '';
	if (cachedUuid) {
		assertNotProductionDatabase(config, cachedUuid);
		uuid = cachedUuid;
	} else {
		uuid = await resolvePreviewDatabaseUuid(/** @type {string} */ (name));
		const response = await fetch(new URL('/apps/messages/', process.env.PREVIEW_URL));
		if (response.headers.get('X-Preview-Database') !== name) {
			throw new Error('The deployed preview and fixture database do not match. Deploy this branch before testing.');
		}
	}
	// Each prepare/bind issues a parameterized query to the actual remote database.
	const driver = {
		prepare(/** @type {string} */ sql) {
			/** @type {Array<string | null>} */
			let params = [];
			async function execute() {
				const [result] = await d1Api(/** @type {string} */ (account), /** @type {string} */ (token), `/${uuid}/query`, { sql, params }, { retryable: isReadOnlySql(sql) });
				if (!result.success) { throw new Error('D1 fixture query failed.'); }
				return result;
			}
			return {
				bind(/** @type {unknown[]} */ ...values) {
					params = values.map((value) => {
						return value === null ? null : String(value);
					});
					return this;
				},
				run: execute,
				all: execute,
				async first() {
					return (await execute()).results[0] ?? null;
				},
			};
		},
		async batch(/** @type {Array<{ all: () => Promise<any> }>} */ statements) {
			/** @type {any[]} */
			const results = [];
			await statements.reduce(async (previous, statement) => {
				await previous;
				results.push(await statement.all());
			}, Promise.resolve());
			return results;
		},
	};
	return /** @type {import('@cloudflare/workers-types').D1Database} */ (/** @type {unknown} */ (driver));
}

export function previewDatabase() {
	connection ??= connect();
	return connection;
}
