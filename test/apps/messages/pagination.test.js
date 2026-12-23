import { randomUUID } from 'node:crypto';
import { test, expect, authenticate } from '../../shared/auth.js';
import { previewDatabase } from '../../shared/database.js';

test('older conversations past the first 100 remain accessible via pagination and direct links', { tag: '@desktop' }, async ({ page, identities }) => {
	const owner = await identities.owner();
	const runId = randomUUID();
	const total = 101;
	const oldestIndex = total - 1;
	const oldestName = `Archive Visitor ${runId}`;
	const oldestConversationId = randomUUID();
	const oldestMessage = `Archived note ${runId}`;
	const emailPrefix = `e2e-inbox-${runId}-`;
	const db = await previewDatabase();

	const rows = Array.from({ length: total }, (_, index) => {
		const isOldest = index === oldestIndex;
		return {
			userId: randomUUID(),
			conversationId: isOldest ? oldestConversationId : randomUUID(),
			messageId: randomUUID(),
			displayName: isOldest ? oldestName : `Filler ${runId} ${index}`,
			email: `${emailPrefix}${index}@example.invalid`,
			content: isOldest ? oldestMessage : `Filler message ${index}`,
			timestamp: isOldest ? '2000-01-01 00:00:01' : '2000-01-02 00:00:00',
		};
	});

	/** @type {Array<ReturnType<typeof db.prepare>>} */
	const statements = [];
	const chunkSize = 15;
	for (let offset = 0; offset < rows.length; offset += chunkSize) {
		const chunk = rows.slice(offset, offset + chunkSize);
		const userPlaceholders = chunk.map(() => { return '(?, ?, 0, ?, 1, ?)'; }).join(', ');
		const convPlaceholders = chunk.map(() => { return '(?, ?, ?)'; }).join(', ');
		const msgPlaceholders = chunk.map(() => { return '(?, ?, ?, ?, datetime(?), 0, ?)'; }).join(', ');
		statements.push(
			db.prepare(`INSERT INTO users (id, display_name, is_owner, email, email_verified, created_at) VALUES ${userPlaceholders}`)
				.bind(...chunk.flatMap((row) => { return [row.userId, row.displayName, row.email, row.timestamp]; })),
			db.prepare(`INSERT INTO conversations (id, visitor_user_id, created_at) VALUES ${convPlaceholders}`)
				.bind(...chunk.flatMap((row) => { return [row.conversationId, row.userId, row.timestamp]; })),
			db.prepare(`INSERT INTO messages (id, conversation_id, sender_user_id, content, verified_at, is_public, created_at) VALUES ${msgPlaceholders}`)
				.bind(...chunk.flatMap((row) => { return [row.messageId, row.conversationId, row.userId, row.content, row.timestamp, row.timestamp]; })),
		);
	}

	try {
		await db.batch(statements);
		await authenticate(page, owner);
		await page.goto('/apps/messages/?view=inbox');

		const nav = page.getByRole('navigation', { name: 'Conversations', exact: true });
		await expect(nav.getByRole('link', { name: 'Older conversations', exact: true })).toBeVisible();
		await expect(nav.getByRole('link', { name: 'Newer conversations', exact: true })).toHaveCount(0);
		await expect(nav.getByRole('link', { name: oldestName, exact: true })).toHaveCount(0);

		await nav.getByRole('link', { name: 'Older conversations', exact: true }).click();
		await expect(page).toHaveURL(/conversationsPage=2/);
		await expect(nav.getByRole('link', { name: 'Newer conversations', exact: true })).toBeVisible();
		await expect(nav.getByRole('link', { name: oldestName, exact: true })).toBeVisible();

		await nav.getByRole('link', { name: 'Newer conversations', exact: true }).click();
		await expect(page).not.toHaveURL(/conversationsPage=2/);

		const directResponse = await page.goto(`/apps/messages/?conversationId=${encodeURIComponent(oldestConversationId)}`);
		expect(directResponse?.status()).toBe(200);
		await expect(page.getByRole('list', { name: 'Messages', exact: true }).getByText(oldestMessage, { exact: true })).toBeVisible();

		const reply = `Archive reply ${runId}`;
		await page.getByLabel('Message', { exact: true }).fill(reply);
		await page.getByRole('button', { name: 'Send', exact: true }).click();
		await expect(page.getByRole('list', { name: 'Messages', exact: true }).getByText(reply, { exact: true })).toBeVisible();
	} finally {
		await db.prepare('DELETE FROM users WHERE email LIKE ?').bind(`${emailPrefix}%`).run();
	}
});

test('both participants can browse messages older than the latest 100', { tag: '@desktop' }, async ({ page, browser, identities }, testInfo) => {
	const visitor = identities.create();
	const owner = await identities.owner();
	const runId = randomUUID();
	const visitorId = randomUUID();
	const conversationId = randomUUID();
	const total = 105;
	const oldestMessage = `Msg 1 ${runId}`;
	const fifthMessage = `Msg 5 ${runId}`;
	const newestMessage = `Msg 105 ${runId}`;
	const db = await previewDatabase();

	const messageRows = Array.from({ length: total }, (_, index) => {
		const number = index + 1;
		const totalSeconds = number;
		const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
		const seconds = String(totalSeconds % 60).padStart(2, '0');
		return {
			id: randomUUID(),
			content: `Msg ${number} ${runId}`,
			createdAt: `2000-01-01 00:${minutes}:${seconds}`,
		};
	});

	/** @type {Array<ReturnType<typeof db.prepare>>} */
	const statements = [
		db.prepare('INSERT INTO users (id, display_name, is_owner, email, email_verified, created_at) VALUES (?, ?, 0, ?, 1, ?)')
			.bind(visitorId, visitor.name, visitor.email, '2000-01-01 00:00:00'),
		db.prepare('INSERT INTO conversations (id, visitor_user_id, created_at) VALUES (?, ?, ?)')
			.bind(conversationId, visitorId, '2000-01-01 00:00:00'),
	];
	const chunkSize = 15;
	for (let offset = 0; offset < messageRows.length; offset += chunkSize) {
		const chunk = messageRows.slice(offset, offset + chunkSize);
		const placeholders = chunk.map(() => { return '(?, ?, ?, ?, datetime(?), 0, ?)'; }).join(', ');
		statements.push(
			db.prepare(`INSERT INTO messages (id, conversation_id, sender_user_id, content, verified_at, is_public, created_at) VALUES ${placeholders}`)
				.bind(...chunk.flatMap((row) => { return [row.id, conversationId, visitorId, row.content, row.createdAt, row.createdAt]; })),
		);
	}
	await db.batch(statements);

	await authenticate(page, visitor);
	await page.goto('/apps/messages/?view=inbox');
	const visitorList = page.getByRole('list', { name: 'Messages', exact: true });
	await expect(visitorList.getByText(newestMessage, { exact: true })).toBeVisible();
	await expect(visitorList.getByText(oldestMessage, { exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Older messages', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Newer messages', exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Latest messages', exact: true })).toHaveCount(0);

	await page.getByRole('link', { name: 'Older messages', exact: true }).click();
	await expect(page).toHaveURL(/before=/);
	await expect(visitorList.getByText(oldestMessage, { exact: true })).toBeVisible();
	await expect(visitorList.getByText(fifthMessage, { exact: true })).toBeVisible();
	await expect(visitorList.getByText(newestMessage, { exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Older messages', exact: true })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Newer messages', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Latest messages', exact: true })).toBeVisible();

	await page.getByRole('link', { name: 'Newer messages', exact: true }).click();
	await expect(visitorList.getByText(newestMessage, { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Older messages', exact: true })).toBeVisible();

	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const ownerPage = await ownerContext.newPage();
		await authenticate(ownerPage, owner);
		await ownerPage.goto(`/apps/messages/?conversationId=${encodeURIComponent(conversationId)}`);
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
