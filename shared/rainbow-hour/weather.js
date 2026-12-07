/**
 * Shared weather lookup for manual server checks and device-side alerts.
 *
 * Uses Open-Meteo (free, keyless, CORS-enabled) so the check runs on the
 * service worker when a wake push arrives. Manual sky checks run on the server
 * so the same feature is available without JavaScript.
 *
 * "Now" is anchored on the API's own current.time rather than the device
 * clock, so a skewed clock (or a faked one in tests) can't misalign the
 * recent-rain window.
 */

/** @typedef {import('./rainbow.js').RainbowWeather} RainbowWeather */

/** How far back (seconds) rain still counts as "drops in the air". */
const RECENT_WINDOW_SEC = 3 * 3600;

/**
 * Fetch current + recent weather and normalize it to the inputs
 * evaluateRainbowConditions() expects.
 * @param {number} latitude
 * @param {number} longitude
 * @returns {Promise<RainbowWeather>}
 */
export async function fetchRainbowWeather(latitude, longitude) {
	const url = new URL('https://api.open-meteo.com/v1/forecast');
	url.searchParams.set('latitude', String(latitude));
	url.searchParams.set('longitude', String(longitude));
	url.searchParams.set('current', 'weather_code,precipitation,cloud_cover');
	url.searchParams.set('hourly', 'precipitation');
	url.searchParams.set('past_hours', '3');
	url.searchParams.set('forecast_hours', '1');
	url.searchParams.set('timezone', 'auto');
	url.searchParams.set('timeformat', 'unixtime');

	const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
	if (!res.ok) {
		await res.body?.cancel();
		throw new Error(`Weather service error (${res.status})`);
	}
	const data = /** @type {{ current?: { time?: number, precipitation?: number, cloud_cover?: number, weather_code?: number }, hourly?: { time?: number[], precipitation?: number[] } }} */ (
		await res.json()
	);

	const nowSec = Number(data.current?.time) || Math.floor(Date.now() / 1000);
	const times = data.hourly?.time ?? [];
	const precip = data.hourly?.precipitation ?? [];

	let recentRainMm = 0;
	for (let i = 0; i < times.length; i++) {
		const t = times[i];
		if (t > nowSec - RECENT_WINDOW_SEC && t <= nowSec) {
			recentRainMm += precip[i] ?? 0;
		}
	}

	return {
		recentRainMm,
		currentRainMm: Number(data.current?.precipitation ?? 0),
		cloudCoverPct: Number(data.current?.cloud_cover ?? 100),
		weatherCode: Number(data.current?.weather_code ?? 3),
	};
}
