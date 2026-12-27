import { test, expect } from '@playwright/test';
import { paths } from '../../shared/routes.js';

const LONG_UTC_PATTERN = /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/;

test('Relative Time renders semantic relative dates and upgrades with JS', async ({ page, javaScriptEnabled }) => {
	await page.goto(paths.relativeTime);
	const region = page.getByRole('region', { name: 'Examples', exact: true });
	const times = region.locator('relative-time time[datetime]');
	await expect(times).toHaveCount(3);

	const first = times.first();
	await expect(first).toHaveAttribute('datetime', '2026-12-26T12:00:00.000Z');
	const text = (await first.textContent())?.trim() ?? '';
	expect(text).not.toBe('');
	expect(text).not.toMatch(LONG_UTC_PATTERN);
	const title = await first.getAttribute('title');
	expect(title).toBeTruthy();

	if (javaScriptEnabled) {
		await expect(region.locator('relative-time:defined')).toHaveCount(3);
	}
});

test('Relative Time uses local timezone calendar boundaries, handles DST, ticks live, and reacts to attribute updates', { tag: '@once' }, async ({ browser }, testInfo) => {
	const fixedNow = new Date('2026-12-27T16:00:00.000Z');
	const postIso = '2026-12-26T06:00:00.000Z';

	const utcContext = await browser.newContext({ ...testInfo.project.use, timezoneId: 'UTC', locale: 'en-US' });
	try {
		const page = await utcContext.newPage();
		await page.clock.install({ time: fixedNow });
		await page.goto(paths.relativeTime);
		await page.waitForSelector('relative-time:defined');

		await page.evaluate((iso) => {
			const wrapper = document.createElement('relative-time');
			wrapper.id = 'tz-test';
			const time = document.createElement('time');
			time.setAttribute('datetime', iso);
			wrapper.append(time);
			document.querySelector('main')?.append(wrapper);
		}, postIso);

		const utcTime = page.locator('#tz-test time');
		await expect(utcTime).toHaveText('yesterday');
		await expect(utcTime).toHaveAttribute('title', /Dec 26, 2026/);
		await expect(utcTime).toHaveAttribute('title', /UTC/);
	} finally {
		await utcContext.close();
	}

	const laContext = await browser.newContext({ ...testInfo.project.use, timezoneId: 'America/Los_Angeles', locale: 'en-US' });
	try {
		const page = await laContext.newPage();
		await page.clock.install({ time: fixedNow });
		await page.goto(paths.relativeTime);
		await page.waitForSelector('relative-time:defined');

		// 1. Timezone calendar-day boundary: Dec 26 06:00 UTC is Dec 25 22:00 PST,
		//    while Dec 27 16:00 UTC is Dec 27 08:00 PST -> 2 calendar days ago.
		await page.evaluate((iso) => {
			const wrapper = document.createElement('relative-time');
			wrapper.id = 'la-test';
			const time = document.createElement('time');
			time.setAttribute('datetime', iso);
			wrapper.append(time);
			document.querySelector('main')?.append(wrapper);
		}, postIso);

		const laTime = page.locator('#la-test time');
		await expect(laTime).toHaveText('2 days ago');
		await expect(laTime).toHaveAttribute('title', /Dec 25, 2026/);
		await expect(laTime).toHaveAttribute('title', /10:00 PM PST/);

		// 2. Unit progression and attribute updates.
		const samples = [
			['2026-12-27T15:59:30.000Z', 'now'],
			['2026-12-27T15:58:00.000Z', '2 minutes ago'],
			['2026-12-27T14:00:00.000Z', '2 hours ago'],
			['2026-12-26T15:00:00.000Z', 'yesterday'],
			['2026-12-12T16:00:00.000Z', '2 weeks ago'],
			['2026-09-20T16:00:00.000Z', '3 months ago'],
			['2024-12-01T16:00:00.000Z', '2 years ago'],
		];
		for (const [iso, expected] of samples) {
			// eslint-disable-next-line no-await-in-loop
			await page.evaluate((value) => {
				document.querySelector('#la-test')?.setAttribute('datetime', value);
			}, iso);
			// eslint-disable-next-line no-await-in-loop
			await expect(laTime).toHaveText(expected);
		}

		// Short style and explicit time-zone override.
		await page.evaluate(() => {
			const el = document.querySelector('#la-test');
			el?.setAttribute('datetime', '2026-12-26T06:00:00.000Z');
			el?.setAttribute('format-style', 'short');
			el?.setAttribute('time-zone', 'UTC');
		});
		await expect(laTime).toHaveText('yesterday');
		await expect(laTime).toHaveAttribute('title', /Dec 26, 2026/);
		await expect(laTime).toHaveAttribute('title', /UTC/);

		// 3. Future countdown ticks toward each decreasing unit/value boundary.
		await page.evaluate(() => {
			const el = document.querySelector('#la-test');
			el?.removeAttribute('format-style');
			el?.removeAttribute('time-zone');
			el?.setAttribute('datetime', new Date(Date.now() + 61 * 60_000).toISOString());
		});
		await expect(laTime).toHaveText('in 1 hour');
		await page.clock.fastForward(61_000);
		await expect(laTime).toHaveText('in 59 minutes');
		await page.clock.fastForward(60_000);
		await expect(laTime).toHaveText('in 58 minutes');

		await page.evaluate(() => {
			document.querySelector('#la-test')?.setAttribute('datetime', new Date(Date.now() + 65_000).toISOString());
		});
		await expect(laTime).toHaveText('in 1 minute');
		await page.clock.fastForward(6_000);
		await expect(laTime).toHaveText('now');
		await page.clock.fastForward(120_000);
		await expect(laTime).toHaveText('1 minute ago');

		await page.evaluate(() => {
			document.querySelector('#la-test')?.setAttribute('datetime', new Date(Date.now() + 86_460_000).toISOString());
		});
		await expect(laTime).toHaveText('tomorrow');
		await page.clock.fastForward(61_000);
		await expect(laTime).toHaveText('in 23 hours');

		// 4. Live clock tick advances "now" -> "1 minute ago".
		await page.evaluate(() => {
			document.querySelector('#la-test')?.setAttribute('datetime', new Date(Date.now()).toISOString());
		});
		await expect(laTime).toHaveText('now');
		await page.clock.fastForward(61_000);
		await expect(laTime).toHaveText('1 minute ago');

		// 5. DST 25-hour fall-back day (2026-11-01 in America/Los_Angeles):
		//    00:15 PDT (07:15 UTC) to 23:45 PST (Nov 2 07:45 UTC) is 24.5h on the same calendar date.
		await page.clock.setFixedTime(new Date('2026-11-02T07:45:00.000Z'));
		await page.evaluate(() => {
			document.querySelector('#la-test')?.setAttribute('datetime', '2026-11-01T07:15:00.000Z');
		});
		await expect(laTime).toHaveText('24 hours ago');
	} finally {
		await laContext.close();
	}
});
