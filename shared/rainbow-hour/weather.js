/**
 * Shared weather lookup for Rainbow Hour forecast checks and alerts.
 *
 * Uses Open-Meteo (free, keyless, CORS-enabled) for current conditions and
 * 48-hour hourly precipitation forecasts.
 *
 * "Now" is anchored on the API's own current.time rather than the device
 * clock, so a skewed clock (or a faked one in tests) can't misalign the
 * recent-rain window.
 */

/**
 * @typedef {object} HourlyForecastEntry
 * @property {number} timeSec
 * @property {number} precipitationMm
 * @property {number | null} precipitationProbability
 * @property {number} weatherCode
 * @property {number} cloudCoverPct
 */

/**
 * @typedef {import('./rainbow.js').RainbowWeather & { nowSec: number, hourly: HourlyForecastEntry[] }} RainbowForecast
 */

/** How far back (seconds) rain still counts as "drops in the air". */
const RECENT_WINDOW_SEC = 3 * 3600;

/**
 * Fetch current, recent, and 48-hour forecast weather and normalize it for
 * Rainbow Hour assessment.
 * @param {number} latitude
 * @param {number} longitude
 * @returns {Promise<RainbowForecast>}
 */
export async function fetchRainbowWeather(latitude, longitude) {
	const url = new URL('https://api.open-meteo.com/v1/forecast');
	url.searchParams.set('latitude', String(latitude));
	url.searchParams.set('longitude', String(longitude));
	url.searchParams.set('current', 'weather_code,precipitation,cloud_cover');
	url.searchParams.set('hourly', 'precipitation,precipitation_probability,weather_code,cloud_cover');
	url.searchParams.set('past_hours', '3');
	url.searchParams.set('forecast_hours', '48');
	url.searchParams.set('timezone', 'auto');
	url.searchParams.set('timeformat', 'unixtime');

	const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
	if (!res.ok) {
		await res.body?.cancel();
		throw new Error(`Weather service error (${res.status})`);
	}
	const data = /** @type {{ current?: { time?: number, precipitation?: number, cloud_cover?: number, weather_code?: number }, hourly?: { time?: number[], precipitation?: number[], precipitation_probability?: Array<number | null>, weather_code?: number[], cloud_cover?: number[] } }} */ (
		await res.json()
	);

	const nowSec = Number(data.current?.time) || Math.floor(Date.now() / 1000);
	const times = data.hourly?.time ?? [];
	const precip = data.hourly?.precipitation ?? [];
	const precipProb = data.hourly?.precipitation_probability ?? [];
	const codes = data.hourly?.weather_code ?? [];
	const clouds = data.hourly?.cloud_cover ?? [];

	let recentRainMm = 0;
	/** @type {HourlyForecastEntry[]} */
	const hourly = [];
	for (let i = 0; i < times.length; i++) {
		const timeSec = Number(times[i]);
		const precipitationMm = Number(precip[i] ?? 0);
		if (timeSec > nowSec - RECENT_WINDOW_SEC && timeSec <= nowSec) {
			recentRainMm += precipitationMm;
		}
		hourly.push({
			timeSec,
			precipitationMm,
			precipitationProbability: precipProb[i] == null ? null : Number(precipProb[i]),
			weatherCode: Number(codes[i] ?? 3),
			cloudCoverPct: Number(clouds[i] ?? 100),
		});
	}

	return {
		recentRainMm,
		currentRainMm: Number(data.current?.precipitation ?? 0),
		cloudCoverPct: Number(data.current?.cloud_cover ?? 100),
		weatherCode: Number(data.current?.weather_code ?? 3),
		nowSec,
		hourly,
	};
}
