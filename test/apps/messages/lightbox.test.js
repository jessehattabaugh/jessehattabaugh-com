import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { test, expect, signIn } from '../../shared/auth.js';

const BASE_JPEG = await sharp({
	create: { width: 640, height: 480, channels: 3, background: '#0ea5e9' },
}).jpeg().toBuffer();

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
 * Build a minimal JPEG containing camera, lens, exposure, capture date, and GPS EXIF tags.
 * @returns {Buffer}
 */
function buildRichExifJpeg() {
	const makeBytes = Buffer.from('Fujifilm\0', 'ascii');
	const modelBytes = Buffer.from('X-T5\0', 'ascii');
	const lensBytes = Buffer.from('XF35mmF1.4 R\0', 'ascii');
	const dateBytes = Buffer.from('2026:10:12 18:30:00\0', 'ascii');
	const offsetBytes = Buffer.from('-07:00\0', 'ascii');

	const ifd0Offset = 8;
	const ifd0Size = 2 + 4 * 12 + 4; // Make, Model, ExifIFD, GPSIFD
	const exifIfdOffset = ifd0Offset + ifd0Size;
	const exifIfdSize = 2 + 9 * 12 + 4; // DateTimeOriginal, OffsetTimeOriginal, LensModel, FocalLength, FocalLength35, FNumber, ExposureTime, ISO, ExposureBias
	const gpsIfdOffset = exifIfdOffset + exifIfdSize;
	const gpsIfdSize = 2 + 4 * 12 + 4;

	let cursor = gpsIfdOffset + gpsIfdSize;
	const alloc = (/** @type {number} */ len) => {
		const pos = cursor;
		cursor += len;
		return pos;
	};

	const makePos = alloc(makeBytes.length);
	const modelPos = alloc(modelBytes.length);
	const lensPos = alloc(lensBytes.length);
	const datePos = alloc(dateBytes.length);
	const offsetPos = alloc(offsetBytes.length);
	const focalPos = alloc(8);
	const fNumberPos = alloc(8);
	const exposurePos = alloc(8);
	const biasPos = alloc(8);
	const latPos = alloc(24);
	const lonPos = alloc(24);

	const tiff = Buffer.alloc(cursor);
	tiff.write('II', 0, 'ascii');
	tiff.writeUInt16LE(42, 2);
	tiff.writeUInt32LE(ifd0Offset, 4);

	// IFD0
	tiff.writeUInt16LE(4, ifd0Offset);
	writeIfdEntry(tiff, ifd0Offset + 2, 0x010f, 2, makeBytes.length, makePos);
	writeIfdEntry(tiff, ifd0Offset + 14, 0x0110, 2, modelBytes.length, modelPos);
	writeIfdEntry(tiff, ifd0Offset + 26, 0x8769, 4, 1, exifIfdOffset);
	writeIfdEntry(tiff, ifd0Offset + 38, 0x8825, 4, 1, gpsIfdOffset);
	tiff.writeUInt32LE(0, ifd0Offset + 50);

	// ExifIFD
	tiff.writeUInt16LE(9, exifIfdOffset);
	writeIfdEntry(tiff, exifIfdOffset + 2, 0x9003, 2, dateBytes.length, datePos);
	writeIfdEntry(tiff, exifIfdOffset + 14, 0x9011, 2, offsetBytes.length, offsetPos);
	writeIfdEntry(tiff, exifIfdOffset + 26, 0xa434, 2, lensBytes.length, lensPos);
	writeIfdEntry(tiff, exifIfdOffset + 38, 0x920a, 5, 1, focalPos);
	writeIfdEntry(tiff, exifIfdOffset + 50, 0xa405, 3, 1, 53);
	writeIfdEntry(tiff, exifIfdOffset + 62, 0x829d, 5, 1, fNumberPos);
	writeIfdEntry(tiff, exifIfdOffset + 74, 0x829a, 5, 1, exposurePos);
	writeIfdEntry(tiff, exifIfdOffset + 86, 0x8827, 3, 1, 400);
	writeIfdEntry(tiff, exifIfdOffset + 98, 0x9204, 10, 1, biasPos);
	tiff.writeUInt32LE(0, exifIfdOffset + 110);

	// GPSIFD (45.5231 N, 122.6765 W — must NEVER appear in served bytes or lightbox caption)
	tiff.writeUInt16LE(4, gpsIfdOffset);
	writeIfdEntry(tiff, gpsIfdOffset + 2, 0x0001, 2, 2, Buffer.from('N\0\0\0', 'ascii').readUInt32LE(0));
	writeIfdEntry(tiff, gpsIfdOffset + 14, 0x0002, 5, 3, latPos);
	writeIfdEntry(tiff, gpsIfdOffset + 26, 0x0003, 2, 2, Buffer.from('W\0\0\0', 'ascii').readUInt32LE(0));
	writeIfdEntry(tiff, gpsIfdOffset + 38, 0x0004, 5, 3, lonPos);
	tiff.writeUInt32LE(0, gpsIfdOffset + 50);

	makeBytes.copy(tiff, makePos);
	modelBytes.copy(tiff, modelPos);
	lensBytes.copy(tiff, lensPos);
	dateBytes.copy(tiff, datePos);
	offsetBytes.copy(tiff, offsetPos);

	tiff.writeUInt32LE(350, focalPos);
	tiff.writeUInt32LE(10, focalPos + 4);
	tiff.writeUInt32LE(20, fNumberPos);
	tiff.writeUInt32LE(10, fNumberPos + 4);
	tiff.writeUInt32LE(1, exposurePos);
	tiff.writeUInt32LE(250, exposurePos + 4);
	tiff.writeInt32LE(7, biasPos);
	tiff.writeInt32LE(10, biasPos + 4);

	// 45° 31' 23.16" N
	tiff.writeUInt32LE(45, latPos); tiff.writeUInt32LE(1, latPos + 4);
	tiff.writeUInt32LE(31, latPos + 8); tiff.writeUInt32LE(1, latPos + 12);
	tiff.writeUInt32LE(2316, latPos + 16); tiff.writeUInt32LE(100, latPos + 20);
	// 122° 40' 35.4" W
	tiff.writeUInt32LE(122, lonPos); tiff.writeUInt32LE(1, lonPos + 4);
	tiff.writeUInt32LE(40, lonPos + 8); tiff.writeUInt32LE(1, lonPos + 12);
	tiff.writeUInt32LE(3540, lonPos + 16); tiff.writeUInt32LE(100, lonPos + 20);

	const payload = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff]);
	const app1 = Buffer.alloc(4 + payload.length);
	app1[0] = 0xff;
	app1[1] = 0xe1;
	app1.writeUInt16BE(payload.length + 2, 2);
	payload.copy(app1, 4);

	return Buffer.concat([BASE_JPEG.subarray(0, 2), app1, BASE_JPEG.subarray(2)]);
}

const RICH_EXIF_JPEG = buildRichExifJpeg();

test('attached Jessages photos expand in a lightbox with non-GPS EXIF caption and strip raw EXIF bytes', { tag: '@desktop' }, async ({ page, request, identities, javaScriptEnabled }) => {
	const owner = await identities.owner();
	await signIn(page, owner);
	const marker = `Lightbox ${randomUUID()}`;
	const altText = `Blue sky ${randomUUID()}`;

	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'New post', exact: true });
	await dialog.getByLabel('What’s happening?', { exact: true }).fill(marker);
	await dialog.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'sky.jpg',
		mimeType: 'image/jpeg',
		buffer: RICH_EXIF_JPEG,
	});
	const exifCheckbox = dialog.getByLabel('Include camera & date info in photo viewer', { exact: true });
	await expect(exifCheckbox).toBeVisible();
	await expect(exifCheckbox).toBeChecked();
	if (javaScriptEnabled) {
		await expect(dialog.locator('[data-exif-preview]')).toContainText('Fujifilm X-T5');
		await expect(dialog.locator('[data-exif-preview]')).toContainText('f/2');
		await expect(dialog.locator('[data-exif-preview]')).toContainText('ISO 400');
		await expect(dialog.locator('[data-exif-preview]')).not.toContainText('45.523');
	}
	await dialog.getByLabel('Alt text', { exact: true }).fill(altText);
	await dialog.getByRole('button', { name: 'Post', exact: true }).click();

	const item = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: marker });
	await expect(item).toBeVisible();
	const img = item.getByRole('img', { name: altText, exact: true });
	await expect(img).toHaveCSS('object-fit', 'cover');
	await expect.poll(() => {
		return img.evaluate((el) => { return el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0; });
	}).toBe(true);

	const mediaSrc = await img.getAttribute('src');
	const mediaResponse = await request.get(mediaSrc ?? '');
	expect(mediaResponse.status()).toBe(200);
	const servedBytes = await mediaResponse.body();
	expect(servedBytes.includes(Buffer.from('Exif\0\0', 'ascii'))).toBe(false);

	const trigger = item.getByRole('link', { name: `View full image: ${altText}`, exact: true });
	if (javaScriptEnabled) {
		await page.evaluate(() => { Object.assign(window, { __lightboxStay: true }); });
		await trigger.click();
		const lightbox = page.getByRole('dialog', { name: 'Image viewer', exact: true });
		await expect(lightbox).toBeVisible();
		await expect(lightbox.locator('img[data-lightbox-image]')).toHaveCSS('object-fit', 'contain');
		await expect(lightbox).toContainText(altText);
		await expect(lightbox).toContainText('Fujifilm X-T5');
		await expect(lightbox).toContainText('XF35mmF1.4 R');
		await expect(lightbox).toContainText('35mm (53mm eq.)');
		await expect(lightbox).toContainText('f/2');
		await expect(lightbox).toContainText('1/250s');
		await expect(lightbox).toContainText('ISO 400');
		await expect(lightbox).toContainText('+0.7 EV');
		await expect(lightbox).not.toContainText('45.523');
		await expect(lightbox).not.toContainText('122.676');

		// Outside click closes.
		await page.mouse.click(8, 8);
		await expect(lightbox).toBeHidden();

		// Close button closes.
		await trigger.click();
		await expect(lightbox).toBeVisible();
		await lightbox.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(lightbox).toBeHidden();

		// Back button closes without reloading the page.
		await trigger.click();
		await expect(lightbox).toBeVisible();
		await page.goBack();
		await expect(lightbox).toBeHidden();
		expect(await page.evaluate(() => {
			return Boolean(/** @type {Window & { __lightboxStay?: boolean }} */ (window).__lightboxStay);
		})).toBe(true);

		// Navigating directly to a post hash (#post-...) must not open or reopen the lightbox.
		const postId = await item.locator('article[data-post]').getAttribute('data-post');
		if (!postId) { throw new Error('Expected published post ID'); }
		await page.goto(`/apps/messages/#post-${encodeURIComponent(postId)}`);
		const postLightbox = page.locator('dialog[data-lightbox-dialog]');
		await expect(postLightbox).toBeHidden();
		await page.locator(`[id="post-${postId}"]`).getByRole('link', { name: `View full image: ${altText}`, exact: true }).click();
		await expect(postLightbox).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL(new RegExp(`#post-${encodeURIComponent(postId)}$`));
		await expect(postLightbox).toBeHidden();
		return;
	}

	// No-JS :target fallback.
	const figure = item.locator('figure[data-lightbox-item]');
	const caption = figure.locator('[data-lightbox-exif]');
	await expect(caption).toBeHidden();
	await trigger.click();
	await expect(caption).toBeVisible();
	await expect(caption).toContainText('Fujifilm X-T5');
	await expect(caption).toContainText('f/2');
	await expect(caption).not.toContainText('45.523');
	await figure.getByRole('link', { name: 'Close image', exact: true }).click();
	await expect(caption).toBeHidden();
});

test('users control whether photo EXIF metadata is retained on owner posts and private messages', { tag: '@desktop' }, async ({ page, browser, identities, javaScriptEnabled }, testInfo) => {
	const owner = await identities.owner();
	const visitor = identities.create();

	// 1. Owner unchecking EXIF on a public post excludes camera/exposure metadata.
	await signIn(page, owner);
	const ownerMarker = `No EXIF owner ${randomUUID()}`;
	const ownerAlt = `Owner photo ${randomUUID()}`;
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	const postDialog = page.getByRole('dialog', { name: 'New post', exact: true });
	await postDialog.getByLabel('What’s happening?', { exact: true }).fill(ownerMarker);
	await postDialog.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'no-exif.jpg',
		mimeType: 'image/jpeg',
		buffer: RICH_EXIF_JPEG,
	});
	const ownerExifBox = postDialog.getByLabel('Include camera & date info in photo viewer', { exact: true });
	await expect(ownerExifBox).toBeChecked();
	await ownerExifBox.uncheck();
	await postDialog.getByLabel('Alt text', { exact: true }).fill(ownerAlt);
	await postDialog.getByRole('button', { name: 'Post', exact: true }).click();

	const ownerItem = page.getByRole('list', { name: 'All messages', exact: true }).getByRole('listitem').filter({ hasText: ownerMarker });
	await expect(ownerItem).toBeVisible();
	await ownerItem.getByRole('link', { name: `View full image: ${ownerAlt}`, exact: true }).click();
	const ownerOverlay = page.locator('dialog[data-lightbox-dialog][open], figure[data-lightbox-item]:target [data-lightbox-exif]');
	await expect(ownerOverlay).toBeVisible();
	await expect(ownerOverlay).toContainText(ownerAlt);
	await expect(ownerOverlay).not.toContainText('Fujifilm X-T5');
	await expect(ownerOverlay).not.toContainText('f/2');
	await expect(ownerOverlay).not.toContainText('ISO 400');
	await page.goto('/apps/messages/');

	// 2. Visitor private message leaves EXIF unchecked by default, then a second opts in.
	const visitorDefaultMarker = `Private default ${randomUUID()}`;
	const visitorOptInMarker = `Private opt-in ${randomUUID()}`;
	const visitorContext = await browser.newContext({ ...testInfo.project.use });
	try {
		const visitorPage = await visitorContext.newPage();
		await signIn(visitorPage, visitor);

		// Default unchecked.
		await visitorPage.getByRole('link', { name: 'New message', exact: true }).click();
		const msgDialog = visitorPage.getByRole('dialog', { name: 'New message', exact: true });
		await msgDialog.getByLabel('Send a message to Jesse', { exact: true }).fill(visitorDefaultMarker);
		await msgDialog.getByLabel('Photo or video (optional)', { exact: true }).setInputFiles({
			name: 'private-default.jpg',
			mimeType: 'image/jpeg',
			buffer: RICH_EXIF_JPEG,
		});
		const visitorExifBox = msgDialog.getByLabel('Include camera & date info in photo viewer', { exact: true });
		await expect(msgDialog.getByText(/GPS location is always stripped\./)).toBeVisible();
		await expect(visitorExifBox).not.toBeChecked();
		await msgDialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		await expect(visitorPage.getByRole('list', { name: 'Messages', exact: true }).getByText(visitorDefaultMarker)).toBeVisible();

		// Explicit opt-in.
		await visitorPage.getByRole('link', { name: 'New message', exact: true }).click();
		await msgDialog.getByLabel('Send a message to Jesse', { exact: true }).fill(visitorOptInMarker);
		await msgDialog.getByLabel('Photo or video (optional)', { exact: true }).setInputFiles({
			name: 'private-opt-in.jpg',
			mimeType: 'image/jpeg',
			buffer: RICH_EXIF_JPEG,
		});
		await expect(msgDialog.getByText(/GPS location is always stripped\./)).toBeVisible();
		await expect(visitorExifBox).not.toBeChecked();
		await visitorExifBox.check();
		await msgDialog.getByRole('button', { name: 'Send to Jesse', exact: true }).click();
		await expect(visitorPage.getByRole('list', { name: 'Messages', exact: true }).getByText(visitorOptInMarker)).toBeVisible();
	} finally {
		await visitorContext.close();
	}

	// Owner publishes both and verifies the lightbox matches each sender's choice.
	await page.goto('/apps/messages/');
	const feed = page.getByRole('list', { name: 'All messages', exact: true });
	const defaultItem = feed.getByRole('listitem').filter({ hasText: visitorDefaultMarker });
	await expect(defaultItem).toBeVisible();
	await defaultItem.getByRole('button', { name: 'Make public', exact: true }).click();
	await expect(defaultItem.getByRole('button', { name: 'Remove from feed', exact: true })).toBeVisible();
	await defaultItem.getByRole('link', { name: 'View full image', exact: true }).click();
	const defaultCaption = page.locator('dialog[data-lightbox-dialog][open] [data-lightbox-caption], figure[data-lightbox-item]:target [data-lightbox-exif]');
	if (javaScriptEnabled) {
		await expect(page.locator('dialog[data-lightbox-dialog][open]')).toBeVisible();
		await expect(defaultCaption).toBeHidden();
	} else {
		await expect(page.locator('figure[data-lightbox-item]:target')).toBeVisible();
		await expect(defaultCaption).toHaveCount(0);
	}

	await page.goto('/apps/messages/');
	const optInItem = feed.getByRole('listitem').filter({ hasText: visitorOptInMarker });
	await expect(optInItem).toBeVisible();
	await optInItem.getByRole('button', { name: 'Make public', exact: true }).click();
	await expect(optInItem.getByRole('button', { name: 'Remove from feed', exact: true })).toBeVisible();
	await optInItem.getByRole('link', { name: 'View full image', exact: true }).click();
	const optInOverlay = page.locator('dialog[data-lightbox-dialog][open], figure[data-lightbox-item]:target [data-lightbox-exif]');
	await expect(optInOverlay).toBeVisible();
	await expect(optInOverlay).toContainText('Fujifilm X-T5');
	await expect(optInOverlay).toContainText('f/2');
	await expect(optInOverlay).toContainText('ISO 400');
	await expect(optInOverlay).not.toContainText('45.523');
	await expect(optInOverlay).not.toContainText('122.676');
});
