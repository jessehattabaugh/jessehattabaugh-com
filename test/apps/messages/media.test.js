import { randomUUID } from 'node:crypto';
import { test, expect, signIn } from '../../shared/auth.js';
import sharp from 'sharp';
import { SAMPLE_PNG } from './fixtures.js';

// Minimal valid MP4 ftyp header (24 bytes) for video upload & Range tests.
const SAMPLE_MP4 = Buffer.from([
	0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
	0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
	0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31,
]);

test('the owner can publish a video post served with byte-range support', async ({ page, request, identities }) => {
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Video ${randomUUID()}`;

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'clip.mp4',
		mimeType: 'video/mp4',
		buffer: SAMPLE_MP4,
	});
	await page.getByRole('button', { name: 'Post', exact: true }).click();

	const item = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: marker });
	await expect(item).toBeVisible();
	const videoSrc = await item.locator('video').getAttribute('src');
	expect(videoSrc).toContain('/apps/messages/media?id=');

	const rangeResponse = await request.get(videoSrc ?? '', { headers: { Range: 'bytes=0-7' } });
	expect(rangeResponse.status()).toBe(206);
	expect(rangeResponse.headers()['content-type']).toBe('video/mp4');
	expect(rangeResponse.headers()['content-range']).toBe(`bytes 0-7/${SAMPLE_MP4.length}`);
	expect((await rangeResponse.body()).length).toBe(8);
});

test('videos larger than 2 MiB return a complete 200 body without Range and bounded 206 slices with Range', async ({ page, request, identities }, testInfo) => {
	test.skip(testInfo.project.name !== 'Desktop Chrome', 'HTTP media streaming semantics do not depend on viewport or JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Large video ${randomUUID()}`;
	const sentinel = Buffer.from('END-OF-VIDEO-OK!');
	const largeMp4 = Buffer.alloc(2 * 1024 * 1024 + 64 * 1024);
	SAMPLE_MP4.copy(largeMp4, 0);
	sentinel.copy(largeMp4, largeMp4.length - sentinel.length);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'large.mp4',
		mimeType: 'video/mp4',
		buffer: largeMp4,
	});
	await page.getByRole('button', { name: 'Post', exact: true }).click();

	const item = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: marker });
	await expect(item).toBeVisible();
	const videoSrc = await item.locator('video').getAttribute('src');
	expect(videoSrc).toContain('/apps/messages/media?id=');

	const fullResponse = await request.get(videoSrc ?? '');
	expect(fullResponse.status()).toBe(200);
	expect(fullResponse.headers()['content-range']).toBeUndefined();
	expect(fullResponse.headers()['content-length']).toBe(String(largeMp4.length));
	const fullBody = await fullResponse.body();
	expect(fullBody.length).toBe(largeMp4.length);
	expect(fullBody.subarray(fullBody.length - sentinel.length).toString()).toBe('END-OF-VIDEO-OK!');

	const openSlice = await request.get(videoSrc ?? '', { headers: { Range: 'bytes=0-' } });
	expect(openSlice.status()).toBe(206);
	expect(openSlice.headers()['content-range']).toBe(`bytes 0-2097151/${largeMp4.length}`);
	expect((await openSlice.body()).length).toBe(2 * 1024 * 1024);

	const tailStart = largeMp4.length - sentinel.length;
	const tailSlice = await request.get(videoSrc ?? '', { headers: { Range: `bytes=${tailStart}-` } });
	expect(tailSlice.status()).toBe(206);
	expect(tailSlice.headers()['content-range']).toBe(`bytes ${tailStart}-${largeMp4.length - 1}/${largeMp4.length}`);
	expect((await tailSlice.body()).toString()).toBe('END-OF-VIDEO-OK!');
});

test('pasting an image attaches it to the post and removing it clears its description', async ({ page, identities, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Clipboard attachments require JavaScript.');
	await signIn(page, await identities.owner());
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const content = page.getByLabel('What’s happening?', { exact: true });
	const alt = page.getByLabel('Alt text', { exact: true });
	const preview = page.getByRole('img', { name: 'Selected media preview' });
	await expect(alt).toBeHidden();
	const marker = `Paste ${randomUUID()}`;
	await content.fill(marker);
	const paste = async () => {
		await content.evaluate((element, data) => {
			const clipboardData = new DataTransfer();
			clipboardData.items.add(new File([new Uint8Array(data)], 'clipboard.png', { type: 'image/png' }));
			clipboardData.setData('text/plain', 'Image source');
			element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
		}, [...SAMPLE_PNG]);
	};
	await paste();
	await expect(preview).toBeVisible();
	await alt.fill('Old description');
	await page.getByRole('button', { name: 'Remove attachment' }).click();
	await expect(preview).toBeHidden();
	await expect(alt).toBeHidden();
	await paste();
	await expect(alt).toHaveValue('');
	await expect(content).toHaveValue(marker);
	const description = `Pasted photo ${randomUUID()}`;
	await alt.fill(description);
	await page.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(page.getByRole('img', { name: description, exact: true })).toBeVisible();
});

for (const width of [1024, 2400]) {
	test(`a ${width}px photo over 2 MB is published as a bounded WebP`, async ({ page, identities, request, javaScriptEnabled }) => {
		await signIn(page, await identities.owner());
		const alt = `Blue rectangle ${randomUUID()}`;
		// Uncompressed pixels exercise both sides of the 5 MiB temporary R2 threshold.
		const buffer = await sharp({ create: { width, height: 900, channels: 3, background: 'blue' } })
			.png({ compressionLevel: 0 }).toBuffer();
		expect(buffer.length).toBeGreaterThan(2 * 1024 * 1024);
		await page.getByRole('link', { name: 'New post', exact: true }).click();
		await page.getByLabel('Photo or video', { exact: true }).setInputFiles({ name: 'blue.png', mimeType: 'image/png', buffer });
		if (javaScriptEnabled) {
			await expect(page.getByRole('status').filter({ hasText: 'will be compressed' })).toBeVisible();
		}
		await page.getByLabel('Alt text', { exact: true }).fill(alt);
		await page.getByRole('button', { name: 'Post', exact: true }).click();
		const photo = page.getByRole('img', { name: alt, exact: true });
		await expect(photo).toBeVisible({ timeout: 30000 });
		const response = await request.get(await photo.getAttribute('src') ?? '');
		expect(response.status()).toBe(200);
		expect(response.headers()['content-type']).toBe('image/webp');
		const bytes = await response.body();
		expect(bytes.length).toBeLessThanOrEqual(2 * 1024 * 1024);
		const metadata = await sharp(bytes).metadata();
		expect(metadata.width).toBe(Math.min(width, 2048));
		await expect(photo).toHaveAttribute('width', String(metadata.width));
		await expect(photo).toHaveAttribute('height', String(metadata.height));
	});
}

test('photos above the Cloudflare input limit are rejected before uploading', async ({ page, identities, javaScriptEnabled }) => {
	test.skip(!javaScriptEnabled, 'Client-side pre-upload validation requires JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Oversized photo ${randomUUID()}`;
	const oversizedPng = Buffer.alloc(20 * 1024 * 1024 + 1024);
	SAMPLE_PNG.copy(oversizedPng, 0);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'too-big.png',
		mimeType: 'image/png',
		buffer: oversizedPng,
	});
	await expect(page.getByRole('alert')).toContainText('up to 20 MB');
	await page.getByRole('button', { name: 'Post', exact: true }).click();
	await expect(page.getByRole('dialog', { name: 'New post', exact: true })).toBeVisible();
	await expect(page.getByLabel('What’s happening?', { exact: true })).toHaveValue(marker);
});

test('R2 video posts expose ETag caching and 304 Not Modified responses', async ({ page, request, identities, javaScriptEnabled }, testInfo) => {
	test.skip(!javaScriptEnabled || testInfo.project.name !== 'Desktop Chrome', 'Progress indicator and R2 ETag checks run on Desktop Chrome with JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `R2 ETag video ${randomUUID()}`;
	const videoBytes = Buffer.alloc(256 * 1024);
	SAMPLE_MP4.copy(videoBytes, 0);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'clip.mp4',
		mimeType: 'video/mp4',
		buffer: videoBytes,
	});
	await page.getByRole('button', { name: 'Post', exact: true }).click();

	const item = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: marker });
	await expect(item).toBeVisible();
	const videoSrc = await item.locator('video').getAttribute('src');
	expect(videoSrc).toContain('/apps/messages/media?id=');

	const fullResponse = await request.get(videoSrc ?? '');
	expect(fullResponse.status()).toBe(200);
	const { etag } = fullResponse.headers();
	expect(etag).toBeTruthy();

	const notModified = await request.get(videoSrc ?? '', { headers: { 'If-None-Match': etag ?? '' } });
	expect(notModified.status()).toBe(304);
});

test('an unconvertible video keeps the draft open for a successful retry', async ({ page, identities, javaScriptEnabled }) => {
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Large unconvertible ${randomUUID()}`;
	const oversizedMp4 = Buffer.alloc(10 * 1024 * 1024 + 512 * 1024);
	SAMPLE_MP4.copy(oversizedMp4, 0);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
	const content = dialog.getByLabel('What’s happening?', { exact: true });
	const media = dialog.getByLabel('Photo or video', { exact: true });
	const post = dialog.getByRole('button', { name: 'Post', exact: true });
	const close = dialog.getByRole('link', { name: 'Close composer' });
	const progress = dialog.getByRole('progressbar');
	await content.fill(marker);
	if (javaScriptEnabled) { await expect(dialog.getByLabel('Alt text')).toBeHidden(); }
	await media.setInputFiles({
		name: 'too-large-invalid.mp4',
		mimeType: 'video/mp4',
		buffer: oversizedMp4,
	});
	await dialog.getByLabel('Alt text').fill('A short clip');
	await post.click();
	if (javaScriptEnabled) {
		await expect(progress).toBeInViewport();
		await expect(progress).toHaveAccessibleName(/Uploading video|Converting video/);
		await expect(post).toBeDisabled();
		await expect(media).toBeDisabled();
		await expect(close).toBeDisabled();
		await page.keyboard.press('Escape');
	}

	await expect(dialog.getByRole('alert')).toContainText(/Could not convert this video|still over 10 MB/, { timeout: 60000 });
	await expect(progress).toBeHidden();
	await expect(post).toBeEnabled();
	await expect(close).toBeEnabled();
	await expect(media).toBeEnabled();
	await expect(content).toHaveValue(marker);
	await expect(dialog.getByLabel('Alt text')).toHaveValue('A short clip');
	if (javaScriptEnabled) { await expect(media).toHaveValue(/too-large-invalid\.mp4$/); }

	await media.setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: SAMPLE_MP4 });
	await post.click();
	const feed = page.getByRole('list', { name: 'All messages', exact: true });
	await expect(feed.getByText(marker, { exact: true })).toBeVisible();
});

/**
 * Build a synthetic MP4 with `moov/mvhd` placed after `mdat` at EOF so tests verify R2 range-based duration checks.
 * @param {number} totalBytes
 * @param {number} durationSeconds
 * @returns {Buffer}
 */
function buildMp4WithEofMoov(totalBytes, durationSeconds) {
	const mvhd = Buffer.alloc(108);
	mvhd.writeUInt32BE(mvhd.length, 0);
	mvhd.write('mvhd', 4, 'ascii');
	mvhd.writeUInt32BE(1000, 20);
	mvhd.writeUInt32BE(Math.round(durationSeconds * 1000), 24);

	const moov = Buffer.alloc(8 + mvhd.length);
	moov.writeUInt32BE(moov.length, 0);
	moov.write('moov', 4, 'ascii');
	mvhd.copy(moov, 8);

	const mdatSize = totalBytes - SAMPLE_MP4.length - moov.length;
	const mp4 = Buffer.alloc(totalBytes);
	SAMPLE_MP4.copy(mp4, 0);
	mp4.writeUInt32BE(mdatSize, SAMPLE_MP4.length);
	mp4.write('mdat', SAMPLE_MP4.length + 4, 'ascii');
	moov.copy(mp4, totalBytes - moov.length);
	return mp4;
}

test('an overlong video over 10 MiB is rejected with 422 instead of being truncated', async ({ page, identities, javaScriptEnabled, isMobile }) => {
	test.skip(isMobile, 'Large video duration validation runs on desktop with and without JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Overlong video ${randomUUID()}`;
	const overlongMp4 = buildMp4WithEofMoov(10 * 1024 * 1024 + 512 * 1024, 75);

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await page.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await page.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'too-long.mp4',
		mimeType: 'video/mp4',
		buffer: overlongMp4,
	});
	await page.getByRole('button', { name: 'Post', exact: true }).click();
	if (javaScriptEnabled) {
		await expect(page.getByRole('progressbar')).toBeVisible();
	}

	await expect(page.getByRole('alert')).toContainText('75 seconds long', { timeout: 60000 });
	await expect(page.getByRole('alert')).toContainText('1 minute or shorter');
	await expect(page.getByRole('dialog', { name: 'New post', exact: true })).toBeVisible();
	await expect(page.getByLabel('What’s happening?', { exact: true })).toHaveValue(marker);
	await expect(page.getByRole('list', { name: 'All messages', exact: true }).getByText(marker)).toHaveCount(0);
});

test('post-file multipart failures after >=5 MiB uploads reject cleanly', async ({ page, identities, javaScriptEnabled }, testInfo) => {
	test.skip(!javaScriptEnabled || testInfo.project.name !== 'Desktop Chrome', 'Raw multipart failure checks run once on Desktop Chrome with JS.');
	const owner = await identities.owner();
	await signIn(page, owner);
	const { origin } = new URL(page.url());
	const mediaPayload = Buffer.alloc(5 * 1024 * 1024 + 64 * 1024);
	SAMPLE_MP4.copy(mediaPayload, 0);

	// 1. Oversized text part (> 131_072 bytes) after completed >=5 MiB file part -> 413
	const boundary1 = `----oversize-${randomUUID()}`;
	const oversizedBody = Buffer.concat([
		Buffer.from(
			`--${boundary1}\r\n`
			+ 'Content-Disposition: form-data; name="mode"\r\n\r\n'
			+ 'post\r\n'
			+ `--${boundary1}\r\n`
			+ 'Content-Disposition: form-data; name="media"; filename="clip.mp4"\r\n'
			+ 'Content-Type: video/mp4\r\n\r\n',
		),
		mediaPayload,
		Buffer.from(
			`\r\n--${boundary1}\r\n`
			+ 'Content-Disposition: form-data; name="content"\r\n\r\n'
			+ `${'a'.repeat(140 * 1024)}\r\n`
			+ `--${boundary1}--\r\n`,
		),
	]);
	const oversizedResponse = await page.request.post('/apps/messages/', {
		headers: {
			Origin: origin,
			'Content-Type': `multipart/form-data; boundary=${boundary1}`,
		},
		data: oversizedBody,
	});
	expect(oversizedResponse.status()).toBe(413);
	expect(await oversizedResponse.text()).toContain('The upload was too large or unreadable.');

	// 2. Malformed boundary trailer after completed >=5 MiB file part -> 400
	const boundary2 = `----malformed-${randomUUID()}`;
	const malformedBody = Buffer.concat([
		Buffer.from(
			`--${boundary2}\r\n`
			+ 'Content-Disposition: form-data; name="mode"\r\n\r\n'
			+ 'post\r\n'
			+ `--${boundary2}\r\n`
			+ 'Content-Disposition: form-data; name="media"; filename="clip.mp4"\r\n'
			+ 'Content-Type: video/mp4\r\n\r\n',
		),
		mediaPayload,
		Buffer.from(`\r\n--${boundary2}XX\r\n`),
	]);
	const malformedResponse = await page.request.post('/apps/messages/', {
		headers: {
			Origin: origin,
			'Content-Type': `multipart/form-data; boundary=${boundary2}`,
		},
		data: malformedBody,
	});
	expect(malformedResponse.status()).toBe(400);
	expect(await malformedResponse.text()).toContain('The upload was too large or unreadable.');
});
