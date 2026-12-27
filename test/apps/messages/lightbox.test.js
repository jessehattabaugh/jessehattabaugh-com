import { randomUUID } from 'node:crypto';
import { test, expect, signIn } from '../../shared/auth.js';
import { createBaseJpeg, buildExifJpeg } from '../../shared/exif-jpeg.js';

const BASE_JPEG = await createBaseJpeg({ width: 640, height: 480, background: '#0ea5e9' });

// GPS (45.5231 N, 122.6765 W) must never appear in served bytes or lightbox captions.
const RICH_EXIF_JPEG = buildExifJpeg({
	baseJpeg: BASE_JPEG,
	make: 'Fujifilm',
	model: 'X-T5',
	lens: 'XF35mmF1.4 R',
	focalLength: [350, 10],
	focalLength35mm: 53,
	fNumber: [20, 10],
	exposureTime: [1, 250],
	iso: 400,
	exposureBias: [7, 10],
	dateTimeOriginal: '2026:10:12 18:30:00',
	offsetTimeOriginal: '-07:00',
	latitude: 45.5231,
	longitude: -122.6765,
});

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

test('big-endian and malformed EXIF JPEGs are handled cleanly', { tag: '@once' }, async ({ page, identities }) => {
	const owner = await identities.owner();
	await signIn(page, owner);

	const bigEndianJpeg = buildExifJpeg({
		byteOrder: 'BE',
		make: 'Nikon',
		model: 'Z8',
		lens: 'NIKKOR Z 28mm f/2.8',
		focalLength: [28, 1],
		focalLength35mm: 42,
		fNumber: [28, 10],
		exposureTime: [1, 500],
		iso: 100,
		exposureBias: [-3, 10],
		dateTimeOriginal: '2026:11:02 09:15:00',
		offsetTimeOriginal: '+02:00',
		latitude: 48.8566,
		longitude: 2.3522,
	});
	const corruptHeaderJpeg = buildExifJpeg({
		rawTiff: Buffer.from('MM\x00\x2a\x00\x00\xff\xff', 'latin1'),
	});
	const partialMalformedJpeg = buildExifJpeg({
		byteOrder: 'BE',
		make: 'Sony',
		model: 'A7 IV',
		fNumber: [28, 0],
		exposureTime: [1, 0],
		focalLength: [50, 0],
		dateTimeOriginal: '2026:99:99 99:99:99',
		offsetTimeOriginal: '+99:00',
		latitude: 95,
		longitude: -200,
	});

	const feed = page.getByRole('list', { name: 'All messages', exact: true });
	const postDialog = page.getByRole('dialog', { name: 'New post', exact: true });
	const lightbox = page.getByRole('dialog', { name: 'Image viewer', exact: true });

	// 1. Big-endian (MM) TIFF EXIF parses inline ASCII, SHORT, RATIONAL, SRATIONAL, and strips GPS.
	const beMarker = `BE EXIF ${randomUUID()}`;
	const beAlt = `Paris street ${randomUUID()}`;
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await postDialog.getByLabel('What’s happening?', { exact: true }).fill(beMarker);
	await postDialog.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'nikon-be.jpg',
		mimeType: 'image/jpeg',
		buffer: bigEndianJpeg,
	});
	const bePreview = postDialog.locator('[data-exif-preview]');
	await expect(bePreview).toContainText('Nikon Z8');
	await expect(bePreview).toContainText('NIKKOR Z 28mm f/2.8');
	await expect(bePreview).toContainText('28mm (42mm eq.)');
	await expect(bePreview).toContainText('f/2.8');
	await expect(bePreview).toContainText('1/500s');
	await expect(bePreview).toContainText('ISO 100');
	await expect(bePreview).toContainText('-0.3 EV');
	await expect(bePreview).not.toContainText('48.856');
	await expect(bePreview).not.toContainText('2.352');
	await postDialog.getByLabel('Alt text', { exact: true }).fill(beAlt);
	await postDialog.getByRole('button', { name: 'Post', exact: true }).click();

	const beItem = feed.getByRole('listitem').filter({ hasText: beMarker });
	await expect(beItem).toBeVisible();
	await beItem.getByRole('link', { name: `View full image: ${beAlt}`, exact: true }).click();
	await expect(lightbox).toBeVisible();
	await expect(lightbox).toContainText('Nikon Z8');
	await expect(lightbox).toContainText('NIKKOR Z 28mm f/2.8');
	await expect(lightbox).toContainText('28mm (42mm eq.)');
	await expect(lightbox).toContainText('f/2.8');
	await expect(lightbox).toContainText('1/500s');
	await expect(lightbox).toContainText('ISO 100');
	await expect(lightbox).toContainText('-0.3 EV');
	await expect(lightbox).not.toContainText('48.856');
	await expect(lightbox).not.toContainText('2.352');
	await lightbox.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(lightbox).toBeHidden();

	// 2. Corrupt out-of-bounds TIFF header falls back cleanly without breaking upload or lightbox.
	const corruptMarker = `Corrupt EXIF ${randomUUID()}`;
	const corruptAlt = `Corrupt header ${randomUUID()}`;
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await postDialog.getByLabel('What’s happening?', { exact: true }).fill(corruptMarker);
	await postDialog.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'corrupt.jpg',
		mimeType: 'image/jpeg',
		buffer: corruptHeaderJpeg,
	});
	await expect(postDialog.locator('[data-exif-preview]')).toContainText('No camera or capture-date details found in this photo.');
	await postDialog.getByLabel('Alt text', { exact: true }).fill(corruptAlt);
	await postDialog.getByRole('button', { name: 'Post', exact: true }).click();

	const corruptItem = feed.getByRole('listitem').filter({ hasText: corruptMarker });
	await expect(corruptItem).toBeVisible();
	await corruptItem.getByRole('link', { name: `View full image: ${corruptAlt}`, exact: true }).click();
	await expect(lightbox).toBeVisible();
	await expect(lightbox).toContainText(corruptAlt);
	await expect(lightbox.locator('[data-lightbox-exif-list]')).toHaveCount(0);
	await lightbox.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(lightbox).toBeHidden();

	// 3. Partially malformed tags (zero denominators, invalid date/offset, out-of-range GPS) drop bad fields while keeping valid ones.
	const partialMarker = `Partial EXIF ${randomUUID()}`;
	const partialAlt = `Sony body ${randomUUID()}`;
	await page.getByRole('link', { name: 'New post', exact: true }).click();
	await postDialog.getByLabel('What’s happening?', { exact: true }).fill(partialMarker);
	await postDialog.getByLabel('Photo or video', { exact: true }).setInputFiles({
		name: 'partial.jpg',
		mimeType: 'image/jpeg',
		buffer: partialMalformedJpeg,
	});
	await expect(postDialog.locator('[data-exif-preview]')).toHaveText('Detected photo details: Sony A7 IV');
	await postDialog.getByLabel('Alt text', { exact: true }).fill(partialAlt);
	await postDialog.getByRole('button', { name: 'Post', exact: true }).click();

	const partialItem = feed.getByRole('listitem').filter({ hasText: partialMarker });
	await expect(partialItem).toBeVisible();
	await partialItem.getByRole('link', { name: `View full image: ${partialAlt}`, exact: true }).click();
	await expect(lightbox).toBeVisible();
	await expect(lightbox.locator('[data-lightbox-exif-list] li')).toHaveText(['Sony A7 IV']);
	await lightbox.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(lightbox).toBeHidden();
});
