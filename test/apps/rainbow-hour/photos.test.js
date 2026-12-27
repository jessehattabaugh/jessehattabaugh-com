import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { test, expect, authenticate } from '../../shared/auth.js';

// Generate a real valid 1x1 JPEG so server magic-byte and EOI checks pass.
const BASE_JPEG_BODY = await sharp({
	create: { width: 1, height: 1, channels: 3, background: '#38bdf8' },
}).jpeg().toBuffer();

/**
 * Convert decimal degrees into unsigned integer `[deg, min, sec]` rationals (×1000 precision on seconds).
 * @param {number} degrees
 */
function toDmsRationals(degrees) {
	const abs = Math.abs(degrees);
	const d = Math.floor(abs);
	const minFull = (abs - d) * 60;
	const m = Math.floor(minFull);
	const s = Math.round((minFull - m) * 60 * 1000);
	return [
		[d, 1],
		[m, 1],
		[s, 1000],
	];
}

/**
 * Write a 12-byte little-endian TIFF IFD entry.
 * @param {Buffer} buf
 * @param {number} offset
 * @param {number} tag
 * @param {number} type
 * @param {number} count
 * @param {number} valueOrOffset
 */
function writeIfdEntry(buf, offset, tag, type, count, valueOrOffset) {
	buf.writeUInt16LE(tag, offset);
	buf.writeUInt16LE(type, offset + 2);
	buf.writeUInt32LE(count, offset + 4);
	buf.writeUInt32LE(valueOrOffset, offset + 8);
}

/**
 * Build a minimal valid JPEG containing an APP1 EXIF segment with `DateTimeOriginal`, optional `OffsetTimeOriginal`, and GPS coordinates.
 * @param {{ latitude: number, longitude: number, dateTimeOriginal: string, offsetTimeOriginal?: string }} meta
 * @returns {Buffer}
 */
function buildExifJpeg({ latitude, longitude, dateTimeOriginal, offsetTimeOriginal }) {
	const dateBytes = Buffer.from(`${dateTimeOriginal}\0`, 'ascii'); // 20 bytes
	const offsetBytes = offsetTimeOriginal ? Buffer.from(`${offsetTimeOriginal}\0`, 'ascii') : null;
	const latRef = latitude >= 0 ? 'N\0\0\0' : 'S\0\0\0';
	const lonRef = longitude >= 0 ? 'E\0\0\0' : 'W\0\0\0';

	const exifEntryCount = offsetBytes ? 2 : 1;
	const gpsOffset = 38 + 2 + exifEntryCount * 12 + 4;
	const dateOffset = gpsOffset + 54;
	const latOffset = dateOffset + dateBytes.length;
	const lonOffset = latOffset + 24;
	const offsetTimeOffset = lonOffset + 24;
	const tiffLength = offsetTimeOffset + (offsetBytes ? offsetBytes.length : 0);

	const tiff = Buffer.alloc(tiffLength);
	tiff.write('II', 0, 'ascii');
	tiff.writeUInt16LE(42, 2);
	tiff.writeUInt32LE(8, 4);

	// IFD0
	tiff.writeUInt16LE(2, 8);
	writeIfdEntry(tiff, 10, 0x8769, 4, 1, 38);
	writeIfdEntry(tiff, 22, 0x8825, 4, 1, gpsOffset);
	tiff.writeUInt32LE(0, 34);

	// ExifIFD
	tiff.writeUInt16LE(exifEntryCount, 38);
	writeIfdEntry(tiff, 40, 0x9003, 2, dateBytes.length, dateOffset);
	if (offsetBytes) {
		writeIfdEntry(tiff, 52, 0x9011, 2, offsetBytes.length, offsetTimeOffset);
	}
	tiff.writeUInt32LE(0, 40 + exifEntryCount * 12);

	// GPSIFD
	tiff.writeUInt16LE(4, gpsOffset);
	writeIfdEntry(tiff, gpsOffset + 2, 0x0001, 2, 2, Buffer.from(latRef, 'ascii').readUInt32LE(0));
	writeIfdEntry(tiff, gpsOffset + 14, 0x0002, 5, 3, latOffset);
	writeIfdEntry(tiff, gpsOffset + 26, 0x0003, 2, 2, Buffer.from(lonRef, 'ascii').readUInt32LE(0));
	writeIfdEntry(tiff, gpsOffset + 38, 0x0004, 5, 3, lonOffset);
	tiff.writeUInt32LE(0, gpsOffset + 50);

	dateBytes.copy(tiff, dateOffset);
	const latDms = toDmsRationals(latitude);
	const lonDms = toDmsRationals(longitude);
	for (let i = 0; i < 3; i += 1) {
		tiff.writeUInt32LE(latDms[i][0], latOffset + i * 8);
		tiff.writeUInt32LE(latDms[i][1], latOffset + i * 8 + 4);
		tiff.writeUInt32LE(lonDms[i][0], lonOffset + i * 8);
		tiff.writeUInt32LE(lonDms[i][1], lonOffset + i * 8 + 4);
	}
	if (offsetBytes) {
		offsetBytes.copy(tiff, offsetTimeOffset);
	}

	const exifHeader = Buffer.from('Exif\0\0', 'ascii');
	const app1Payload = Buffer.concat([exifHeader, tiff]);
	const app1 = Buffer.alloc(4 + app1Payload.length);
	app1[0] = 0xff;
	app1[1] = 0xe1;
	app1.writeUInt16BE(app1Payload.length + 2, 2);
	app1Payload.copy(app1, 4);

	// Insert APP1 right after JPEG SOI (0xFF 0xD8).
	return Buffer.concat([BASE_JPEG_BODY.subarray(0, 2), app1, BASE_JPEG_BODY.subarray(2)]);
}

/** @param {import('@playwright/test').Page} page @param {import('@playwright/test').Locator} button @param {boolean} javaScriptEnabled */
async function clickLike(page, button, javaScriptEnabled) {
	if (!javaScriptEnabled) {
		await button.click();
		return;
	}
	await Promise.all([
		page.waitForResponse((response) => {
			return new URL(response.url()).pathname === '/apps/rainbow-hour/like' && response.request().method() === 'POST';
		}),
		button.click(),
	]);
}

/** @param {import('@playwright/test').Page} page @param {string} postId */
function rainbowThread(page, postId) {
	return page.locator('ol[data-feed-list] > li').filter({ has: page.locator(`article[data-post="${postId}"]`) });
}

const SAMPLE_EXIF_JPEG = buildExifJpeg({
	latitude: 45.5152,
	longitude: -122.6784,
	dateTimeOriginal: '2026:07:14 18:45:12',
	offsetTimeOriginal: '-07:00',
});

test('signed-in users can post a rainbow photo with EXIF metadata while signed-out visitors see no CTA or like button', async ({ page, browser, request, identities, javaScriptEnabled }, testInfo) => {
	const author = identities.create();
	const marker = `Rainbow sighting ${randomUUID()}`;
	const altText = `Double arc ${randomUUID()}`;

	const anonContext = await browser.newContext({ ...testInfo.project.use });
	try {
		// Signed-out visitor sees no compose CTA and no like controls.
		const anonPage = await anonContext.newPage();
		await anonPage.goto('/apps/rainbow-hour/');
		await expect(anonPage.getByRole('link', { name: 'Post a Rainbow Photo', exact: true })).toHaveCount(0);

		// Signed-in user opens modal, attaches geotagged JPEG, writes a short message, and posts.
		await authenticate(page, author);
		await page.goto('/apps/rainbow-hour/');
		const cta = page.getByRole('link', { name: 'Post a Rainbow Photo', exact: true });
		await expect(cta).toBeVisible();
		await cta.click();

		const dialog = page.getByRole('dialog', { name: 'Post a Rainbow Photo', exact: true });
		await expect(dialog).toBeVisible();
		await dialog.getByLabel('Rainbow photo', { exact: true }).setInputFiles({
			name: 'rainbow.jpg',
			mimeType: 'image/jpeg',
			buffer: SAMPLE_EXIF_JPEG,
		});

		const attachLocationCheckbox = dialog.getByLabel('Attach location from photo metadata', { exact: true });
		if (javaScriptEnabled) {
			await expect(attachLocationCheckbox).toBeHidden();
			await expect(dialog.getByRole('img', { name: 'Selected media preview', exact: true })).toBeVisible();
			await expect(dialog.getByLabel('Photo latitude', { exact: true })).toHaveValue('45.5152');
			await expect(dialog.getByLabel('Photo longitude', { exact: true })).toHaveValue('-122.6784');
			await expect(dialog.getByLabel('Date and time taken (optional)', { exact: true })).toHaveValue('2026-07-14T18:45');
		} else {
			await expect(attachLocationCheckbox).toBeVisible();
			await expect(attachLocationCheckbox).not.toBeChecked();
			await attachLocationCheckbox.check();
		}

		await dialog.getByLabel('Alt text', { exact: true }).fill(altText);
		await dialog.getByLabel('Short message', { exact: true }).fill(marker);
		await dialog.getByRole('button', { name: 'Post rainbow photo', exact: true }).click();

		const postCard = page.locator('article[data-post]').filter({ hasText: marker });
		await expect(postCard).toBeVisible();
		await expect(postCard.locator('form[data-like-form] input[name^="forecast"]')).toHaveCount(0);
		await expect(postCard.locator('form[data-like-form] input[name="returnTo"]')).toHaveValue('/apps/rainbow-hour/');
		await expect(postCard.getByRole('img', { name: altText, exact: true })).toBeVisible();
		await expect(postCard.locator('[data-photo-meta]')).toContainText('45.5152°, -122.6784°');
		await expect(postCard.locator('[data-photo-meta] time')).toHaveAttribute('datetime', '2026-07-14T18:45-07:00');
		await expect(postCard.locator('[data-photo-meta] time')).toHaveAttribute('data-local-time', 'datetime');
		await expect(postCard.locator('[data-rainbow-badge]')).toContainText('Taken during Rainbow Hour');
		await expect(postCard.locator('[data-rainbow-badge]')).toContainText('Sun 21° — rainbow conditions');

		const imgSrc = await postCard.locator('figure[data-media="image"] img').getAttribute('src');
		expect(imgSrc).toContain('/apps/rainbow-hour/media?id=');

		// Confirm EXIF metadata was stripped and published photos are immutably cached with ETag revalidation.
		const imageResponse = await request.get(imgSrc ?? '');
		expect(imageResponse.status()).toBe(200);
		expect(imageResponse.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
		const { etag } = imageResponse.headers();
		expect(etag).toBeTruthy();
		const publishedBytes = await imageResponse.body();
		expect(publishedBytes.includes(Buffer.from('Exif\0\0', 'ascii'))).toBe(false);

		const notModified = await request.get(imgSrc ?? '', { headers: { 'If-None-Match': etag } });
		expect(notModified.status()).toBe(304);
		expect(await notModified.body()).toHaveLength(0);

		// Confirm persistence across reload and visibility to signed-out visitors (without like button).
		await page.reload();
		await expect(page.locator('article[data-post]').filter({ hasText: marker })).toBeVisible();

		await anonPage.reload();
		const anonCard = anonPage.locator('article[data-post]').filter({ hasText: marker });
		await expect(anonCard).toBeVisible();
		await expect(anonCard.getByRole('button', { name: /Like/ })).toHaveCount(0);
	} finally {
		await anonContext.close();
	}
});

test('users can override or remove geolocation and capture date/time from photo metadata', { tag: '@desktop' }, async ({ page, request, identities, javaScriptEnabled }) => {
	const author = identities.create();
	const editedMarker = `Edited meta ${randomUUID()}`;
	const removedMarker = `No location ${randomUUID()}`;

	await authenticate(page, author);
	await page.goto('/apps/rainbow-hour/');

	// 1. Override both geolocation and capture date/time.
	await page.getByRole('link', { name: 'Post a Rainbow Photo', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Post a Rainbow Photo', exact: true });
	await dialog.getByLabel('Rainbow photo', { exact: true }).setInputFiles({
		name: 'edited.jpg',
		mimeType: 'image/jpeg',
		buffer: SAMPLE_EXIF_JPEG,
	});
	if (javaScriptEnabled) {
		await expect(dialog.getByLabel('Photo latitude', { exact: true })).toHaveValue('45.5152');
	}
	await dialog.getByLabel('Photo latitude', { exact: true }).fill('47.6062');
	await dialog.getByLabel('Photo longitude', { exact: true }).fill('-122.3321');
	await dialog.getByLabel('Date and time taken (optional)', { exact: true }).fill('2026-08-01T19:15');
	await dialog.getByLabel('Short message', { exact: true }).fill(editedMarker);
	await dialog.getByRole('button', { name: 'Post rainbow photo', exact: true }).click();

	const editedCard = page.locator('article[data-post]').filter({ hasText: editedMarker });
	await expect(editedCard).toBeVisible();
	await expect(editedCard.locator('[data-photo-meta]')).toContainText('47.6062°, -122.3321°');
	await expect(editedCard.locator('[data-photo-meta]')).not.toContainText('45.5152');
	await expect(editedCard.locator('[data-photo-meta] time')).toHaveAttribute(
		'datetime',
		javaScriptEnabled ? '2026-08-01T19:15-07:00' : '2026-08-01T19:15',
	);

	// 2. Remove geolocation completely while still stripping EXIF from published bytes.
	await page.getByRole('link', { name: 'Post a Rainbow Photo', exact: true }).click();
	await expect(dialog).toBeVisible();
	await dialog.getByLabel('Rainbow photo', { exact: true }).setInputFiles({
		name: 'removed.jpg',
		mimeType: 'image/jpeg',
		buffer: SAMPLE_EXIF_JPEG,
	});
	if (javaScriptEnabled) {
		await expect(dialog.getByLabel('Photo latitude', { exact: true })).toHaveValue('45.5152');
		await dialog.getByRole('button', { name: 'Remove location', exact: true }).click();
		await expect(dialog.getByLabel('Photo latitude', { exact: true })).toHaveValue('');
		await expect(dialog.getByLabel('Photo longitude', { exact: true })).toHaveValue('');
	} else {
		await expect(dialog.getByLabel('Attach location from photo metadata', { exact: true })).not.toBeChecked();
	}
	await dialog.getByLabel('Short message', { exact: true }).fill(removedMarker);
	await dialog.getByRole('button', { name: 'Post rainbow photo', exact: true }).click();

	const removedCard = page.locator('article[data-post]').filter({ hasText: removedMarker });
	await expect(removedCard).toBeVisible();
	await expect(removedCard.locator('[data-photo-meta]')).not.toContainText('Location:');
	await expect(removedCard.locator('[data-photo-meta] time')).toHaveAttribute('datetime', '2026-07-14T18:45-07:00');
	await expect(removedCard.locator('[data-rainbow-badge]')).toHaveCount(0);

	const imgSrc = await removedCard.locator('figure[data-media="image"] img').getAttribute('src');
	const bytes = await (await request.get(imgSrc ?? '')).body();
	expect(bytes.includes(Buffer.from('Exif\0\0', 'ascii'))).toBe(false);
});

test('signed-in users can like and reply to each other’s rainbow photo posts', async ({ page, browser, identities, javaScriptEnabled }, testInfo) => {
	const userA = identities.create();
	const userB = identities.create();
	const postMarker = `Community rainbow ${randomUUID()}`;
	const replyMarker = `Awesome shot ${randomUUID()}`;
	const nestedReplyMarker = `Thanks neighbor ${randomUUID()}`;

	const userBContext = await browser.newContext({ ...testInfo.project.use });
	try {
		await authenticate(page, userA);
		await page.goto('/apps/rainbow-hour/');
		await page.getByRole('link', { name: 'Post a Rainbow Photo', exact: true }).click();
		const dialogA = page.getByRole('dialog', { name: 'Post a Rainbow Photo', exact: true });
		await dialogA.getByLabel('Rainbow photo', { exact: true }).setInputFiles({
			name: 'shared.jpg',
			mimeType: 'image/jpeg',
			buffer: SAMPLE_EXIF_JPEG,
		});
		await dialogA.getByLabel('Short message', { exact: true }).fill(postMarker);
		await dialogA.getByRole('button', { name: 'Post rainbow photo', exact: true }).click();

		const cardA = page.locator('article[data-post]').filter({ hasText: postMarker });
		await expect(cardA).toBeVisible();
		const postId = await cardA.getAttribute('data-post');
		if (!postId) { throw new Error('Expected rainbow post ID'); }

		// User B likes the photo and posts a reply.
		const pageB = await userBContext.newPage();
		await authenticate(pageB, userB);
		await pageB.goto('/apps/rainbow-hour/');
		const cardB = pageB.locator(`article[data-post="${postId}"]`);
		const likeButtonB = cardB.getByRole('button', { name: /^Like\b/ });
		await expect(likeButtonB).toHaveAttribute('aria-pressed', 'false');
		await clickLike(pageB, likeButtonB, javaScriptEnabled);
		await expect(cardB.getByRole('button', { name: /^Like\b/ })).toHaveAttribute('aria-pressed', 'true');
		await expect(cardB.locator('[data-like-count]')).toHaveText('1');

		await cardB.getByRole('link', { name: /^Reply\b/ }).click();
		const replyDialogB = pageB.getByRole('dialog', { name: 'Reply', exact: true });
		await expect(replyDialogB.locator('[data-reply-context]')).toContainText(postMarker);
		await replyDialogB.getByLabel('Write your reply', { exact: true }).fill(replyMarker);
		await replyDialogB.getByRole('button', { name: 'Reply', exact: true }).click();

		const threadB = rainbowThread(pageB, postId);
		await expect(threadB.locator('article[data-post]').filter({ hasText: replyMarker })).toBeVisible();
		await expect(pageB.locator(`article[data-post="${postId}"]`).locator('[data-reply-count]')).toHaveText('1');

		// User A sees the like and reply, and replies back creating a connected thread.
		await page.reload();
		await expect(page.locator(`article[data-post="${postId}"]`).locator('[data-like-count]')).toHaveText('1');
		const replyCardA = rainbowThread(page, postId).locator('article[data-post]').filter({ hasText: replyMarker });
		await expect(replyCardA).toBeVisible();
		await replyCardA.getByRole('link', { name: /^Reply\b/ }).click();
		const replyDialogA = page.getByRole('dialog', { name: 'Reply', exact: true });
		await replyDialogA.getByLabel('Write your reply', { exact: true }).fill(nestedReplyMarker);
		await replyDialogA.getByRole('button', { name: 'Reply', exact: true }).click();

		const nestedCard = rainbowThread(page, postId).locator('article[data-post]').filter({ hasText: nestedReplyMarker });
		await expect(nestedCard).toBeVisible();
		await expect(page.locator(`article[data-post="${postId}"] [data-thread-line]`)).toBeVisible();

		// Unliking persists across reload.
		await pageB.reload();
		const reloadedLikeB = pageB.locator(`article[data-post="${postId}"]`).getByRole('button', { name: /^Like\b/ });
		await expect(reloadedLikeB).toHaveAttribute('aria-pressed', 'true');
		await clickLike(pageB, reloadedLikeB, javaScriptEnabled);
		await expect(pageB.locator(`article[data-post="${postId}"]`).locator('[data-like-count]')).toHaveText('0');
	} finally {
		await userBContext.close();
	}
});

test('rainbow photo endpoints enforce authentication and validation', { tag: '@once' }, async ({ page, request, baseURL, identities }) => {
	const { origin } = new URL(baseURL ?? '');
	const unauthPost = await request.post('/apps/rainbow-hour/', {
		headers: { Origin: origin },
		form: { content: 'Should redirect' },
		maxRedirects: 0,
	});
	expect(unauthPost.status()).toBe(302);
	expect(unauthPost.headers().location).toContain('/login');

	const unauthLike = await request.post('/apps/rainbow-hour/like', {
		headers: { Origin: origin },
		form: { postId: randomUUID(), liked: '1' },
		maxRedirects: 0,
	});
	expect(unauthLike.status()).toBe(302);
	expect(unauthLike.headers().location).toContain('/login');

	const unauthDelete = await request.post('/apps/rainbow-hour/delete', {
		headers: { Origin: origin },
		form: { postId: randomUUID() },
		maxRedirects: 0,
	});
	expect(unauthDelete.status()).toBe(302);
	expect(unauthDelete.headers().location).toContain('/login');

	const author = identities.create();
	await authenticate(page, author);

	const missingDelete = await page.request.post(`${origin}/apps/rainbow-hour/delete`, {
		headers: { Origin: origin },
		form: { postId: randomUUID() },
	});
	expect(missingDelete.status()).toBe(404);

	// Missing photo on top-level post returns 422 and preserves draft message.
	const missingPhoto = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		form: { content: 'No photo draft', latitude: '45.5', longitude: '-122.6' },
	});
	expect(missingPhoto.status()).toBe(422);
	const missingText = await missingPhoto.text();
	expect(missingText).toContain('Choose a rainbow photo to post.');
	expect(missingText).toContain('No photo draft');

	// Half-filled coordinates return 422.
	const halfCoords = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		multipart: {
			content: 'Half coords',
			latitude: '45.5',
			media: { name: 'r.jpg', mimeType: 'image/jpeg', buffer: SAMPLE_EXIF_JPEG },
		},
	});
	expect(halfCoords.status()).toBe(422);
	expect(await halfCoords.text()).toContain('Enter both latitude and longitude');

	// Like returnTo preserves whitelisted forecast parameters and rejects off-app URLs.
	const createdRes = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		multipart: {
			content: `ReturnTo check ${randomUUID()}`,
			media: { name: 'r.jpg', mimeType: 'image/jpeg', buffer: SAMPLE_EXIF_JPEG },
		},
		maxRedirects: 0,
	});
	expect(createdRes.status()).toBe(303);
	const postId = decodeURIComponent(/#post-([^#]+)$/.exec(createdRes.headers().location ?? '')?.[1] ?? '');
	expect(postId).toBeTruthy();

	const validReturn = await page.request.post(`${origin}/apps/rainbow-hour/like`, {
		headers: { Origin: origin },
		form: { postId, liked: '1', returnTo: '/apps/rainbow-hour/?lat=45.5&lon=-122.6' },
		maxRedirects: 0,
	});
	expect(validReturn.status()).toBe(303);
	expect(validReturn.headers().location).toBe(`/apps/rainbow-hour/?lat=45.5&lon=-122.6#post-${encodeURIComponent(postId)}`);

	const externalReturn = await page.request.post(`${origin}/apps/rainbow-hour/like`, {
		headers: { Origin: origin },
		form: { postId, liked: '0', returnTo: 'https://evil.example/phish' },
		maxRedirects: 0,
	});
	expect(externalReturn.status()).toBe(303);
	expect(externalReturn.headers().location).toBe(`/apps/rainbow-hour/#post-${encodeURIComponent(postId)}`);
});

test('authors can delete their own rainbow posts and the site owner can remove posts with cascaded replies', { tag: '@desktop' }, async ({ page, browser, request, baseURL, identities }, testInfo) => {
	const { origin } = new URL(baseURL ?? '');
	const author = identities.create();
	const otherUser = identities.create();
	const owner = await identities.owner();
	const postAMarker = `Delete own ${randomUUID()}`;
	const postBMarker = `Owner moderate ${randomUUID()}`;
	const replyOnBMarker = `Cascaded reply ${randomUUID()}`;

	const otherContext = await browser.newContext({ ...testInfo.project.use });
	const ownerContext = await browser.newContext({ ...testInfo.project.use });
	try {
		await authenticate(page, author);
		await page.goto('/apps/rainbow-hour/');

		// Create postA.
		await page.getByRole('link', { name: 'Post a Rainbow Photo', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Post a Rainbow Photo', exact: true });
		await dialog.getByLabel('Rainbow photo', { exact: true }).setInputFiles({
			name: 'post-a.jpg',
			mimeType: 'image/jpeg',
			buffer: SAMPLE_EXIF_JPEG,
		});
		await dialog.getByLabel('Short message', { exact: true }).fill(postAMarker);
		await dialog.getByRole('button', { name: 'Post rainbow photo', exact: true }).click();
		const cardA = page.locator('article[data-post]').filter({ hasText: postAMarker });
		await expect(cardA).toBeVisible();
		const postAId = await cardA.getAttribute('data-post');
		if (!postAId) { throw new Error('Expected postA ID'); }

		// Create postB.
		await page.getByRole('link', { name: 'Post a Rainbow Photo', exact: true }).click();
		await dialog.getByLabel('Rainbow photo', { exact: true }).setInputFiles({
			name: 'post-b.jpg',
			mimeType: 'image/jpeg',
			buffer: SAMPLE_EXIF_JPEG,
		});
		await dialog.getByLabel('Short message', { exact: true }).fill(postBMarker);
		await dialog.getByRole('button', { name: 'Post rainbow photo', exact: true }).click();
		const cardB = page.locator('article[data-post]').filter({ hasText: postBMarker });
		await expect(cardB).toBeVisible();
		const postBId = await cardB.getAttribute('data-post');
		if (!postBId) { throw new Error('Expected postB ID'); }

		// Create a photo reply on postB.
		await cardB.getByRole('link', { name: /^Reply\b/ }).click();
		const replyDialog = page.getByRole('dialog', { name: 'Reply', exact: true });
		await replyDialog.getByLabel('Photo (optional)', { exact: true }).setInputFiles({
			name: 'reply-b.jpg',
			mimeType: 'image/jpeg',
			buffer: SAMPLE_EXIF_JPEG,
		});
		await replyDialog.getByLabel('Write your reply', { exact: true }).fill(replyOnBMarker);
		await replyDialog.getByRole('button', { name: 'Reply', exact: true }).click();
		const replyCardB = rainbowThread(page, postBId).locator('article[data-post]').filter({ hasText: replyOnBMarker });
		await expect(replyCardB).toBeVisible();
		const replyBId = await replyCardB.getAttribute('data-post');
		if (!replyBId) { throw new Error('Expected replyB ID'); }

		// Prime media cache for all three photos.
		expect((await request.get(`/apps/rainbow-hour/media?id=${encodeURIComponent(postAId)}`)).status()).toBe(200);
		expect((await request.get(`/apps/rainbow-hour/media?id=${encodeURIComponent(postBId)}`)).status()).toBe(200);
		expect((await request.get(`/apps/rainbow-hour/media?id=${encodeURIComponent(replyBId)}`)).status()).toBe(200);

		// Non-author sees no Delete control and gets 403 on direct POST.
		const otherPage = await otherContext.newPage();
		await authenticate(otherPage, otherUser);
		await otherPage.goto('/apps/rainbow-hour/');
		await expect(otherPage.locator(`article[data-post="${postAId}"] details[data-delete-post]`)).toHaveCount(0);
		await expect(otherPage.locator(`article[data-post="${postBId}"] details[data-delete-post]`)).toHaveCount(0);
		const forbiddenRes = await otherPage.request.post(`${origin}/apps/rainbow-hour/delete`, {
			headers: { Origin: origin },
			form: { postId: postAId },
		});
		expect(forbiddenRes.status()).toBe(403);

		// Author deletes postA via the progressive-enhancement confirmation form.
		await cardA.locator('details[data-delete-post] > summary').click();
		await cardA.getByRole('button', { name: 'Confirm delete', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Post deleted.' })).toBeVisible();
		await expect(page.locator(`article[data-post="${postAId}"]`)).toHaveCount(0);
		await page.reload();
		await expect(page.locator(`article[data-post="${postAId}"]`)).toHaveCount(0);
		expect((await request.get(`/apps/rainbow-hour/media?id=${encodeURIComponent(postAId)}`)).status()).toBe(404);

		// Owner deletes postB and its cascaded photo reply is removed too.
		const ownerPage = await ownerContext.newPage();
		await authenticate(ownerPage, owner);
		await ownerPage.goto('/apps/rainbow-hour/');
		const ownerCardB = ownerPage.locator(`article[data-post="${postBId}"]`);
		await expect(ownerCardB.locator('details[data-delete-post] > summary')).toBeVisible();
		await ownerCardB.locator('details[data-delete-post] > summary').click();
		await ownerCardB.getByRole('button', { name: 'Confirm delete', exact: true }).click();
		await expect(ownerPage.getByRole('status').filter({ hasText: 'Post deleted.' })).toBeVisible();
		await expect(ownerPage.locator(`article[data-post="${postBId}"]`)).toHaveCount(0);
		await expect(ownerPage.locator(`article[data-post="${replyBId}"]`)).toHaveCount(0);
		expect((await request.get(`/apps/rainbow-hour/media?id=${encodeURIComponent(postBId)}`)).status()).toBe(404);
		expect((await request.get(`/apps/rainbow-hour/media?id=${encodeURIComponent(replyBId)}`)).status()).toBe(404);
	} finally {
		await otherContext.close();
		await ownerContext.close();
	}
});

test('verified accounts are limited to 5 rainbow posts or replies per day', { tag: '@once' }, async ({ page, baseURL, identities }) => {
	const { origin } = new URL(baseURL ?? '');
	const author = identities.create();
	await authenticate(page, author);

	const firstPost = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		multipart: {
			content: `Limit post 1 ${randomUUID()}`,
			media: { name: 'limit-1.jpg', mimeType: 'image/jpeg', buffer: SAMPLE_EXIF_JPEG },
		},
		maxRedirects: 0,
	});
	expect(firstPost.status()).toBe(303);
	const location = firstPost.headers().location ?? '';
	const match = /#post-([^#]+)$/.exec(location);
	expect(match).not.toBeNull();
	const postId = decodeURIComponent(match?.[1] ?? '');

	await [2, 3, 4, 5].reduce(async (previous, i) => {
		await previous;
		const replyRes = await page.request.post(`${origin}/apps/rainbow-hour/`, {
			headers: { Origin: origin },
			form: {
				replyTo: postId,
				content: `Limit reply ${i} ${randomUUID()}`,
			},
			maxRedirects: 0,
		});
		expect(replyRes.status()).toBe(303);
	}, Promise.resolve());

	const sixthPost = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		multipart: {
			content: 'Over daily limit',
			media: { name: 'limit-6.jpg', mimeType: 'image/jpeg', buffer: SAMPLE_EXIF_JPEG },
		},
		maxRedirects: 0,
	});
	expect(sixthPost.status()).toBe(429);
	expect(await sixthPost.text()).toContain('Daily post limit reached. You can post up to 5 rainbow photos or replies per day.');
});

test('deep reply threads continue on a permalink with chronological ancestors', { tag: '@once' }, async ({ page, baseURL, identities }) => {
	const { origin } = new URL(baseURL ?? '');
	const author = identities.create();
	await authenticate(page, author);

	const rootMarker = `Deep root ${randomUUID()}`;
	const reply1Marker = `Deep reply 1 ${randomUUID()}`;
	const reply2Marker = `Deep reply 2 ${randomUUID()}`;
	const reply3Marker = `Deep reply 3 ${randomUUID()}`;

	/** @param {string | undefined} location */
	const idFromLocation = (location) => {
		const match = /#post-([^#]+)$/.exec(location ?? '');
		expect(match).not.toBeNull();
		return decodeURIComponent(match?.[1] ?? '');
	};

	const rootRes = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		multipart: {
			content: rootMarker,
			media: { name: 'deep-root.jpg', mimeType: 'image/jpeg', buffer: SAMPLE_EXIF_JPEG },
		},
		maxRedirects: 0,
	});
	expect(rootRes.status()).toBe(303);
	const rootId = idFromLocation(rootRes.headers().location);

	const r1Res = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		form: { replyTo: rootId, content: reply1Marker },
		maxRedirects: 0,
	});
	expect(r1Res.status()).toBe(303);
	const r1Id = idFromLocation(r1Res.headers().location);

	const r2Res = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		form: { replyTo: r1Id, content: reply2Marker },
		maxRedirects: 0,
	});
	expect(r2Res.status()).toBe(303);
	const r2Id = idFromLocation(r2Res.headers().location);

	const r3Res = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		form: { replyTo: r2Id, content: reply3Marker },
		maxRedirects: 0,
	});
	expect(r3Res.status()).toBe(303);
	const r3Location = r3Res.headers().location ?? '';
	const r3Id = idFromLocation(r3Location);
	expect(r3Location).toContain(`post=${encodeURIComponent(r2Id)}`);
	expect(r3Location).toContain('replied=1');

	// Feed shows root, reply 1, and reply 2 inline, with a Continue link under reply 2.
	await page.goto('/apps/rainbow-hour/');
	const feedThread = rainbowThread(page, rootId);
	await expect(feedThread.locator(`article[data-post="${rootId}"]`)).toBeVisible();
	await expect(feedThread.locator(`article[data-post="${r1Id}"]`)).toBeVisible();
	await expect(feedThread.locator(`article[data-post="${r2Id}"]`)).toBeVisible();
	await expect(feedThread.locator(`article[data-post="${r3Id}"]`)).toHaveCount(0);
	const continueLink = feedThread.getByRole('link', { name: 'Continue this thread', exact: true });
	await expect(continueLink).toBeVisible();

	// Permalink renders ancestors chronologically (root -> reply 1), then reply 2 and reply 3.
	await continueLink.click();
	const permalinkThread = page.locator('[data-post-thread]');
	await expect(permalinkThread.locator(`article[data-post="${r3Id}"]`)).toBeVisible();
	const orderedIds = await permalinkThread.locator('article[data-post]').evaluateAll((els) => {
		return els.map((el) => { return el.getAttribute('data-post'); });
	});
	expect(orderedIds).toEqual([rootId, r1Id, r2Id, r3Id]);
});

test('older rainbow photo posts remain accessible via cursor pagination', { tag: '@desktop' }, async ({ page, baseURL, identities }) => {
	const { origin } = new URL(baseURL ?? '');
	const author = identities.create();
	await authenticate(page, author);

	const runId = randomUUID();
	const markers = [`Page post 1 ${runId}`, `Page post 2 ${runId}`, `Page post 3 ${runId}`];
	await markers.reduce(async (previous, content, index) => {
		await previous;
		const res = await page.request.post(`${origin}/apps/rainbow-hour/`, {
			headers: { Origin: origin },
			multipart: {
				content,
				media: { name: `page-${index + 1}.jpg`, mimeType: 'image/jpeg', buffer: SAMPLE_EXIF_JPEG },
			},
			maxRedirects: 0,
		});
		expect(res.status()).toBe(303);
	}, Promise.resolve());

	await page.goto('/apps/rainbow-hour/?pageSize=2');
	const feed = page.locator('ol[data-feed-list]');
	await expect(feed.locator('> li')).toHaveCount(2);
	await expect(feed).toContainText(markers[2]);
	await expect(feed).toContainText(markers[1]);
	await expect(feed).not.toContainText(markers[0]);

	const pagination = page.getByRole('navigation', { name: 'Photo pages', exact: true });
	await expect(pagination.getByRole('link', { name: 'Older photos', exact: true })).toBeVisible();
	await expect(pagination.getByRole('link', { name: 'Newest photos', exact: true })).toHaveCount(0);

	await pagination.getByRole('link', { name: 'Older photos', exact: true }).click();
	await expect(page).toHaveURL(/before=/);
	await expect(pagination.getByRole('link', { name: 'Newest photos', exact: true })).toBeVisible();
	await expect(feed).toContainText(markers[0]);
	await expect(feed).not.toContainText(markers[2]);

	const olderPost = feed.locator('article[data-post]').filter({ hasText: markers[0] });
	await olderPost.getByRole('link', { name: /^Reply\b/ }).click();
	const replyDialog = page.getByRole('dialog', { name: 'Reply', exact: true });
	await expect(replyDialog).toBeVisible();
	await expect(replyDialog.locator('[data-reply-context]')).toContainText(markers[0]);
	await expect(page).toHaveURL(/before=/);
	await expect(feed).toContainText(markers[0]);

	const replyMarker = `Older page reply ${runId}`;
	await replyDialog.getByLabel('Write your reply', { exact: true }).fill(replyMarker);
	await replyDialog.getByRole('button', { name: 'Reply', exact: true }).click();
	await expect(page).toHaveURL(/[?&]before=/);
	await expect(page).toHaveURL(/[?&]replied=1(?:&|#|$)/);
	await expect(page.locator('[data-rainbow-photos] [role="status"]').filter({ hasText: 'Reply posted.' })).toBeVisible();
	await expect(feed).toContainText(markers[0]);
	await expect(feed).toContainText(replyMarker);
	await expect(feed).not.toContainText(markers[2]);

	await pagination.getByRole('link', { name: 'Newest photos', exact: true }).click();
	await expect(page).not.toHaveURL(/before=/);
	await expect(feed).toContainText(markers[2]);
});

test('rainbow photo badge reflects prime rainbow sun angles and hides midday shots', { tag: '@once' }, async ({ page, baseURL, identities }) => {
	const { origin } = new URL(baseURL ?? '');
	const author = identities.create();
	await authenticate(page, author);

	const primeMarker = `Prime sun ${randomUUID()}`;
	const middayMarker = `Midday sun ${randomUUID()}`;
	const primeJpeg = buildExifJpeg({
		latitude: 45.5152,
		longitude: -122.6784,
		dateTimeOriginal: '2026:07:14 19:30:00',
		offsetTimeOriginal: '-07:00',
	});
	const middayJpeg = buildExifJpeg({
		latitude: 45.5152,
		longitude: -122.6784,
		dateTimeOriginal: '2026:07:14 13:00:00',
		offsetTimeOriginal: '-07:00',
	});

	const primeRes = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		multipart: {
			content: primeMarker,
			usePhotoLocation: '1',
			usePhotoDate: '1',
			media: { name: 'prime.jpg', mimeType: 'image/jpeg', buffer: primeJpeg },
		},
		maxRedirects: 0,
	});
	expect(primeRes.status()).toBe(303);

	const middayRes = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		multipart: {
			content: middayMarker,
			usePhotoLocation: '1',
			usePhotoDate: '1',
			media: { name: 'midday.jpg', mimeType: 'image/jpeg', buffer: middayJpeg },
		},
		maxRedirects: 0,
	});
	expect(middayRes.status()).toBe(303);

	await page.goto('/apps/rainbow-hour/');
	const primeCard = page.locator('article[data-post]').filter({ hasText: primeMarker });
	await expect(primeCard.locator('[data-rainbow-badge]')).toContainText('Taken during Rainbow Hour');
	await expect(primeCard.locator('[data-rainbow-badge]')).toContainText('Sun 13° — prime rainbow conditions');

	const middayCard = page.locator('article[data-post]').filter({ hasText: middayMarker });
	await expect(middayCard).toBeVisible();
	await expect(middayCard.locator('[data-rainbow-badge]')).toHaveCount(0);
});

test('setting a forecast location shows recent nearby sightings within the rain search radius first', { tag: '@desktop' }, async ({ page, baseURL, identities }) => {
	const { origin } = new URL(baseURL ?? '');
	const author = identities.create();
	await authenticate(page, author);

	const runId = randomUUID();
	const closeMarker = `Close sighting ${runId}`;
	const midMarker = `Mid sighting ${runId}`;
	const farMarker = `Far sighting ${runId}`;

	const posts = [
		{ content: closeMarker, latitude: '45.5152', longitude: '-122.6784' },
		{ content: midMarker, latitude: '45.52', longitude: '-122.90' },
		{ content: farMarker, latitude: '51.5074', longitude: '-0.1278' },
	];
	await posts.reduce(async (previous, post, index) => {
		await previous;
		const res = await page.request.post(`${origin}/apps/rainbow-hour/`, {
			headers: { Origin: origin },
			multipart: {
				content: post.content,
				latitude: post.latitude,
				longitude: post.longitude,
				media: { name: `nearby-${index + 1}.jpg`, mimeType: 'image/jpeg', buffer: SAMPLE_EXIF_JPEG },
			},
			maxRedirects: 0,
		});
		expect(res.status()).toBe(303);
	}, Promise.resolve());

	// At 15 mi radius, close (~0.4 mi) and mid (~10.7 mi) appear first in Nearby, while London appears below.
	await page.goto('/apps/rainbow-hour/?lat=45.52&lon=-122.68&rainRadius=15');
	const nearbyList = page.locator('ol[data-nearby-list]');
	const moreList = page.locator('ol[data-feed-list]');
	await expect(page.getByRole('heading', { name: 'Nearby sightings (within 15 mi)', exact: true })).toBeVisible();
	await expect(nearbyList).toContainText(closeMarker);
	await expect(nearbyList).toContainText('Within 1 mi');
	await expect(nearbyList).toContainText(midMarker);
	await expect(nearbyList).toContainText('mi away');
	await expect(nearbyList).not.toContainText(farMarker);
	await expect(moreList).toContainText(farMarker);
	await expect(moreList).not.toContainText(closeMarker);
	await expect(moreList).not.toContainText(midMarker);

	// Tightening the radius to 5 mi keeps only the close sighting in Nearby.
	await page.goto('/apps/rainbow-hour/?lat=45.52&lon=-122.68&rainRadius=5');
	await expect(page.getByRole('heading', { name: 'Nearby sightings (within 5 mi)', exact: true })).toBeVisible();
	await expect(nearbyList).toContainText(closeMarker);
	await expect(nearbyList).not.toContainText(midMarker);
	await expect(moreList).toContainText(midMarker);
});

test('replying from a rainbow photo permalink returns to that thread with or without JavaScript', { tag: '@desktop' }, async ({ page, baseURL, identities }) => {
	const { origin } = new URL(baseURL ?? '');
	const author = identities.create();
	await authenticate(page, author);

	const rootMarker = `Permalink root ${randomUUID()}`;
	const replyMarker = `Permalink reply ${randomUUID()}`;
	const rootRes = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		multipart: {
			content: rootMarker,
			media: { name: 'perm-root.jpg', mimeType: 'image/jpeg', buffer: SAMPLE_EXIF_JPEG },
		},
		maxRedirects: 0,
	});
	expect(rootRes.status()).toBe(303);
	const postId = decodeURIComponent(/#post-([^#]+)$/.exec(rootRes.headers().location ?? '')?.[1] ?? '');
	expect(postId).toBeTruthy();

	await page.goto(`/apps/rainbow-hour/?post=${encodeURIComponent(postId)}`);
	await expect(page.getByRole('heading', { name: 'Rainbow Photo Thread', exact: true })).toBeVisible();
	await page.locator(`article[data-post="${postId}"]`).getByRole('link', { name: /^Reply\b/ }).click();

	const replyDialog = page.getByRole('dialog', { name: 'Reply', exact: true });
	await expect(replyDialog).toBeVisible();
	await expect(replyDialog.locator('input[name="returnTo"]')).toHaveValue('post');
	await expect(replyDialog.locator('input[name="returnPostId"]')).toHaveValue(postId);

	await replyDialog.getByLabel('Write your reply', { exact: true }).fill(replyMarker);
	await replyDialog.getByRole('button', { name: 'Reply', exact: true }).click();

	await expect(page).toHaveURL(new RegExp(`[?&]post=${encodeURIComponent(postId)}(?:&|$)`));
	await expect(page.locator('[data-post-thread] article[data-post]').filter({ hasText: replyMarker })).toBeVisible();
});

test('restoring a saved forecast location preserves photo permalink, compose, and reply navigation', { tag: '@once' }, async ({ page, baseURL, identities }) => {
	const { origin } = new URL(baseURL ?? '');
	const author = identities.create();
	await authenticate(page, author);

	const marker = `Saved restore ${randomUUID()}`;
	const rootRes = await page.request.post(`${origin}/apps/rainbow-hour/`, {
		headers: { Origin: origin },
		multipart: {
			content: marker,
			media: { name: 'restore.jpg', mimeType: 'image/jpeg', buffer: SAMPLE_EXIF_JPEG },
		},
		maxRedirects: 0,
	});
	expect(rootRes.status()).toBe(303);
	const postId = decodeURIComponent(/#post-([^#]+)$/.exec(rootRes.headers().location ?? '')?.[1] ?? '');
	expect(postId).toBeTruthy();

	// Seed saved forecast location in localStorage.
	await page.goto('/apps/rainbow-hour/?lat=45.52&lon=-122.68');
	await expect(page.getByRole('heading', { name: 'Your sky forecast', exact: true })).toBeVisible({ timeout: 20000 });

	// 1. Direct photo permalink without coordinates restores forecast while keeping the thread visible.
	await page.goto(`/apps/rainbow-hour/?post=${encodeURIComponent(postId)}`);
	await expect(page.getByRole('heading', { name: 'Your sky forecast', exact: true })).toBeVisible({ timeout: 20000 });
	await expect(page.getByRole('heading', { name: 'Rainbow Photo Thread', exact: true })).toBeVisible();
	await expect(page.locator(`[data-post-thread] article[data-post="${postId}"]`)).toContainText(marker);
	await expect(page).toHaveURL(new RegExp(`[?&]post=${encodeURIComponent(postId)}(?:&|$)`));

	// 2. Direct ?compose=1 navigation keeps the compose modal open after restore.
	await page.goto('/apps/rainbow-hour/?compose=1');
	await expect(page.getByRole('heading', { name: 'Your sky forecast', exact: true })).toBeVisible({ timeout: 20000 });
	await expect(page.getByRole('dialog', { name: 'Post a Rainbow Photo', exact: true })).toBeVisible();

	// 3. Direct ?post=...&replyTo=... keeps both the thread and reply modal context intact.
	await page.goto(`/apps/rainbow-hour/?post=${encodeURIComponent(postId)}&replyTo=${encodeURIComponent(postId)}`);
	await expect(page.getByRole('heading', { name: 'Your sky forecast', exact: true })).toBeVisible({ timeout: 20000 });
	await expect(page.getByRole('heading', { name: 'Rainbow Photo Thread', exact: true })).toBeVisible();
	const replyDialog = page.getByRole('dialog', { name: 'Reply', exact: true });
	await expect(replyDialog).toBeVisible();
	await expect(replyDialog.locator('[data-reply-context]')).toContainText(marker);
});

test('posting a photo and reply succeeds when the retained forecast fails', { tag: '@once' }, async ({ page, identities }) => {
	const author = identities.create();
	await authenticate(page, author);

	const initial = await page.goto('/apps/rainbow-hour/?lat=100&lon=-74');
	expect(initial?.status()).toBe(422);
	const forecastAlert = page.locator('[data-forecast] [role="alert"]');
	await expect(forecastAlert).toContainText('Enter latitude within ±90 and longitude within ±180.');

	const postMarker = `Failing forecast post ${randomUUID()}`;
	await page.getByRole('link', { name: 'Post a Rainbow Photo', exact: true }).click();
	const composeDialog = page.getByRole('dialog', { name: 'Post a Rainbow Photo', exact: true });
	await expect(composeDialog).toBeVisible();
	await composeDialog.getByLabel('Rainbow photo', { exact: true }).setInputFiles({
		name: 'rainbow.jpg',
		mimeType: 'image/jpeg',
		buffer: SAMPLE_EXIF_JPEG,
	});
	await composeDialog.getByLabel('Short message', { exact: true }).fill(postMarker);

	const postGetPromise = page.waitForResponse((res) => {
		if (res.request().method() !== 'GET') { return false; }
		const url = new URL(res.url());
		return url.pathname === '/apps/rainbow-hour/' && url.searchParams.has('posted');
	});
	await composeDialog.getByRole('button', { name: 'Post rainbow photo', exact: true }).click();
	const postGet = await postGetPromise;
	expect(postGet.status()).toBe(200);

	await expect(composeDialog).toBeHidden();
	await expect(page.locator('[data-rainbow-photos] [role="status"]').filter({ hasText: 'Rainbow photo posted!' })).toBeVisible();
	const postArticle = page.locator('[data-feed-list] article[data-post]').filter({ hasText: postMarker });
	await expect(postArticle).toBeVisible();
	await expect(forecastAlert).toContainText('Enter latitude within ±90 and longitude within ±180.');

	const replyMarker = `Failing forecast reply ${randomUUID()}`;
	await postArticle.getByRole('link', { name: /^Reply\b/ }).click();
	const replyDialog = page.getByRole('dialog', { name: 'Reply', exact: true });
	await expect(replyDialog).toBeVisible();
	await replyDialog.getByLabel('Write your reply', { exact: true }).fill(replyMarker);

	const replyGetPromise = page.waitForResponse((res) => {
		if (res.request().method() !== 'GET') { return false; }
		const url = new URL(res.url());
		return url.pathname === '/apps/rainbow-hour/' && url.searchParams.has('replied');
	});
	await replyDialog.getByRole('button', { name: 'Reply', exact: true }).click();
	const replyGet = await replyGetPromise;
	expect(replyGet.status()).toBe(200);

	await expect(replyDialog).toBeHidden();
	await expect(page.locator('[data-rainbow-photos] [role="status"]').filter({ hasText: 'Reply posted.' })).toBeVisible();
	await expect(page.locator('[data-feed-list] article[data-post]').filter({ hasText: replyMarker })).toBeVisible();
	await expect(forecastAlert).toContainText('Enter latitude within ±90 and longitude within ±180.');
});

test('rainbow photo lightbox shows camera EXIF while respecting cleared capture date', { tag: '@once' }, async ({ page, identities }) => {
	const author = identities.create();
	await authenticate(page, author);

	const makeBytes = Buffer.from('Canon\0', 'ascii');
	const modelBytes = Buffer.from('EOS R6\0', 'ascii');
	const dateBytes = Buffer.from('2026:06:15 19:45:00\0', 'ascii');
	const ifd0Offset = 8;
	const exifOffset = ifd0Offset + 2 + 3 * 12 + 4;
	let cursor = exifOffset + 2 + 3 * 12 + 4;
	const makePos = cursor; cursor += makeBytes.length;
	const modelPos = cursor; cursor += modelBytes.length;
	const datePos = cursor; cursor += dateBytes.length;
	const fNumPos = cursor; cursor += 8;

	const tiff = Buffer.alloc(cursor);
	tiff.write('II', 0, 'ascii');
	tiff.writeUInt16LE(42, 2);
	tiff.writeUInt32LE(ifd0Offset, 4);
	tiff.writeUInt16LE(3, ifd0Offset);
	writeIfdEntry(tiff, ifd0Offset + 2, 0x010f, 2, makeBytes.length, makePos);
	writeIfdEntry(tiff, ifd0Offset + 14, 0x0110, 2, modelBytes.length, modelPos);
	writeIfdEntry(tiff, ifd0Offset + 26, 0x8769, 4, 1, exifOffset);
	tiff.writeUInt32LE(0, ifd0Offset + 38);
	tiff.writeUInt16LE(3, exifOffset);
	writeIfdEntry(tiff, exifOffset + 2, 0x9003, 2, dateBytes.length, datePos);
	writeIfdEntry(tiff, exifOffset + 14, 0x829d, 5, 1, fNumPos);
	writeIfdEntry(tiff, exifOffset + 26, 0x8827, 3, 1, 200);
	tiff.writeUInt32LE(0, exifOffset + 38);
	makeBytes.copy(tiff, makePos);
	modelBytes.copy(tiff, modelPos);
	dateBytes.copy(tiff, datePos);
	tiff.writeUInt32LE(56, fNumPos);
	tiff.writeUInt32LE(10, fNumPos + 4);

	const payload = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff]);
	const app1 = Buffer.alloc(4 + payload.length);
	app1[0] = 0xff;
	app1[1] = 0xe1;
	app1.writeUInt16BE(payload.length + 2, 2);
	payload.copy(app1, 4);
	const jpeg = Buffer.concat([BASE_JPEG_BODY.subarray(0, 2), app1, BASE_JPEG_BODY.subarray(2)]);

	const marker = `Rainbow lightbox ${randomUUID()}`;
	const altText = `Double arc ${randomUUID()}`;
	await page.goto('/apps/rainbow-hour/');
	await page.getByRole('link', { name: 'Post a Rainbow Photo', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Post a Rainbow Photo', exact: true });
	await dialog.getByLabel('Rainbow photo', { exact: true }).setInputFiles({
		name: 'arc.jpg',
		mimeType: 'image/jpeg',
		buffer: jpeg,
	});
	await expect(dialog.getByLabel('Date and time taken (optional)', { exact: true })).toHaveValue('2026-06-15T19:45');
	await dialog.getByRole('button', { name: 'Clear date and time', exact: true }).click();
	await dialog.getByLabel('Alt text', { exact: true }).fill(altText);
	await dialog.getByLabel('Short message', { exact: true }).fill(marker);
	await dialog.getByRole('button', { name: 'Post rainbow photo', exact: true }).click();

	const card = page.locator('[data-feed-list] article[data-post]').filter({ hasText: marker });
	await expect(card).toBeVisible();
	await expect(card.locator('figure[data-media="image"] img')).toHaveCSS('object-fit', 'cover');
	const trigger = card.getByRole('link', { name: `View full image: ${altText}`, exact: true });
	await trigger.click();

	const lightbox = page.getByRole('dialog', { name: 'Image viewer', exact: true });
	await expect(lightbox).toBeVisible();
	await expect(lightbox).toContainText('Canon EOS R6');
	await expect(lightbox).toContainText('f/5.6');
	await expect(lightbox).toContainText('ISO 200');
	await expect(lightbox).not.toContainText('Jun 15, 2026');

	await page.goBack();
	await expect(lightbox).toBeHidden();

	// Unchecking the EXIF option omits camera and exposure details from the lightbox.
	const optOutMarker = `Rainbow no EXIF ${randomUUID()}`;
	const optOutAlt = `Faint arc ${randomUUID()}`;
	await page.getByRole('link', { name: 'Post a Rainbow Photo', exact: true }).click();
	await dialog.getByLabel('Rainbow photo', { exact: true }).setInputFiles({
		name: 'arc-no-exif.jpg',
		mimeType: 'image/jpeg',
		buffer: jpeg,
	});
	const exifOption = dialog.getByLabel('Include camera & exposure details in photo viewer', { exact: true });
	await expect(exifOption).toBeChecked();
	await exifOption.uncheck();
	await dialog.getByLabel('Alt text', { exact: true }).fill(optOutAlt);
	await dialog.getByLabel('Short message', { exact: true }).fill(optOutMarker);
	await dialog.getByRole('button', { name: 'Post rainbow photo', exact: true }).click();

	const optOutCard = page.locator('[data-feed-list] article[data-post]').filter({ hasText: optOutMarker });
	await expect(optOutCard).toBeVisible();
	await optOutCard.getByRole('link', { name: `View full image: ${optOutAlt}`, exact: true }).click();
	await expect(lightbox).toBeVisible();
	await expect(lightbox).toContainText(optOutAlt);
	await expect(lightbox).not.toContainText('Canon EOS R6');
	await expect(lightbox).not.toContainText('f/5.6');
	await expect(lightbox).not.toContainText('ISO 200');
});
