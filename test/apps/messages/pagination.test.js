import { randomUUID } from 'node:crypto';
import { test, expect, authenticate } from '../../shared/auth.js';
import { paths } from '../../../shared/routes.js';

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} baseURL
 * @param {string} content
 * @returns {Promise<string>}
 */
async function postMessage(page, baseURL, content) {
	const messagesUrl = new URL(paths.messages, baseURL);
	const response = await page.request.post(messagesUrl.href, {
		headers: { Origin: messagesUrl.origin },
		form: { message: content },
		maxRedirects: 0,
	});
	expect(response.status()).toBe(303);
	const conversationId = new URL(response.headers().location, messagesUrl).searchParams.get('conversationId');
	if (!conversationId) { throw new Error('Expected conversationId redirect after sending message'); }
	return conversationId;
}

test('older conversations beyond one page remain accessible via pagination and direct links', { tag: '@desktop' }, async ({ page, baseURL, identities }) => {
	const owner = await identities.owner();
	const runId = randomUUID();
	const origin = baseURL ?? process.env.PREVIEW_URL ?? '';
	/** @type {Array<{ name: string, conversationId: string, message: string }>} */
	const created = [];
	/* eslint-disable no-await-in-loop */
	for (let index = 0; index < 3; index++) {
		const visitor = identities.create();
		const message = `Note ${index + 1} ${runId}`;
		await authenticate(page, visitor);
		const conversationId = await postMessage(page, origin, message);
		created.push({ name: visitor.name, conversationId, message });
	}
	/* eslint-enable no-await-in-loop */

	await authenticate(page, owner);
	await page.goto(`${paths.messages}?view=inbox&pageSize=2`);

	const nav = page.getByRole('navigation', { name: 'Conversations', exact: true });
	await expect(nav.getByRole('link', { name: 'Older conversations', exact: true })).toBeVisible();
	await expect(nav.getByRole('link', { name: 'Newer conversations', exact: true })).toHaveCount(0);
	await expect(nav.getByRole('listitem')).toHaveCount(2);

	const visibleNames = new Set(await nav.getByRole('listitem').getByRole('link').allInnerTexts());
	const archived = created.find((entry) => { return !visibleNames.has(entry.name); });
	if (!archived) { throw new Error('Expected one conversation to overflow onto page 2'); }
	await expect(nav.getByRole('link', { name: archived.name, exact: true })).toHaveCount(0);

	await nav.getByRole('link', { name: 'Older conversations', exact: true }).click();
	await expect(page).toHaveURL(/conversationsPage=2/);
	await expect(page).toHaveURL(/pageSize=2/);
	await expect(nav.getByRole('link', { name: 'Newer conversations', exact: true })).toBeVisible();
	await expect(nav.getByRole('link', { name: archived.name, exact: true })).toBeVisible();

	await nav.getByRole('link', { name: 'Newer conversations', exact: true }).click();
	await expect(page).not.toHaveURL(/conversationsPage=2/);

	const directResponse = await page.goto(`${paths.messages}?conversationId=${encodeURIComponent(archived.conversationId)}`);
	expect(directResponse?.status()).toBe(200);
	await expect(page.getByRole('list', { name: 'Messages', exact: true }).getByText(archived.message, { exact: true })).toBeVisible();

	const reply = `Archive reply ${runId}`;
	await page.getByLabel('Message', { exact: true }).fill(reply);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(page.getByRole('list', { name: 'Messages', exact: true }).getByText(reply, { exact: true })).toBeVisible();
});

test('both participants can browse messages older than one page', { tag: '@desktop' }, async ({ page, browser, baseURL, identities }, testInfo) => {
	const visitor = identities.create();
	const owner = await identities.owner();
	const runId = randomUUID();
	const origin = baseURL ?? process.env.PREVIEW_URL ?? '';
	const oldestMessage = `Msg 1 ${runId}`;
	const secondMessage = `Msg 2 ${runId}`;
	const newestMessage = `Msg 3 ${runId}`;

	await authenticate(page, visitor);
	let conversationId = '';
	/* eslint-disable no-await-in-loop */
	for (const content of [oldestMessage, secondMessage, newestMessage]) {
		conversationId = await postMessage(page, origin, content);
	}
	/* eslint-enable no-await-in-loop */

	await page.goto(`${paths.messages}?view=inbox&pageSize=2`);
	const visitorList = page.getByRole('list', { name: 'Messages', exact: true });
	const items = visitorList.getByRole('listitem');
	await expect(items).toContainText([secondMessage, newestMessage]);
	await expect(visitorList.getByText(oldestMessage, { exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Older messages', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Newer messages', exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Latest messages', exact: true })).toHaveCount(0);

	await page.getByRole('link', { name: 'Older messages', exact: true }).click();
	await expect(page).toHaveURL(/before=/);
	await expect(page).toHaveURL(/pageSize=2/);
	await expect(items).toHaveCount(1);
	await expect(items).toContainText([oldestMessage]);
	await expect(page.getByRole('link', { name: 'Older messages', exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Newer messages', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Latest messages', exact: true })).toBeVisible();

	await page.getByRole('link', { name: 'Newer messages', exact: true }).click();
	await expect(items).toContainText([secondMessage, newestMessage]);
	await expect(visitorList.getByText(oldestMessage, { exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Older messages', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Newer messages', exact: true })).toHaveCount(0);

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await authenticate(ownerPage, owner);
		await ownerPage.goto(`${paths.messages}?conversationId=${encodeURIComponent(conversationId)}&pageSize=2`);
		const ownerList = ownerPage.getByRole('list', { name: 'Messages', exact: true });
		await expect(ownerList.getByText(newestMessage, { exact: true })).toBeVisible();
		await ownerPage.getByRole('link', { name: 'Older messages', exact: true }).click();
		await expect(ownerList.getByText(oldestMessage, { exact: true })).toBeVisible();
		await ownerPage.getByRole('link', { name: 'Latest messages', exact: true }).click();
		await expect(ownerList.getByText(newestMessage, { exact: true })).toBeVisible();
	} finally {
		await ownerContext.close();
	}
});
