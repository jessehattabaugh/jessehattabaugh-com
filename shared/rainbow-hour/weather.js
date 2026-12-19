/**
 * Shared directional weather lookup for Rainbow Hour forecast checks and alerts.
 *
 * Uses Open-Meteo (free, keyless, CORS-enabled) with batched multi-coordinate
 * queries so one HTTP request returns 15-minute and 48-hour hourly forecasts
 * for the observer, two antisolar rain-curtain points, and two solar-corridor
 * cloud-cover points.
 *
 * "Now" is anchored on the API's own current.time rather than the device
 * clock, so a skewed clock can't misalign the recent-rain window.
 */

import { buildDirectionalSamplePoints } from './geometry.js';

/**
 * @typedef {object} Minutely15Entry
 * @property {number} timeSec
 * @property {number} precipitationMm
 * @property {number} weatherCode
 * @property {number} cloudCoverPct
 * @property {number | null} directRadiationWm2
 */

/**
 * @typedef {object} HourlyForecastEntry
 * @property {number} timeSec
 * @property {number} precipitationMm
 * @property {number | null} precipitationProbability
 * @property {number} weatherCode
 * @property {number} cloudCoverPct
 * @property {number | null} cloudCoverLowPct
 * @property {number | null} cloudCoverMidPct
 * @property {number | null} temperatureC
 * @property {number | null} dewPointC
 * @property {number | null} directRadiationWm2
 */

/**
 * @typedef {object} PointForecast
 * @property {import('./geometry.js').SamplePointRole} role
 * @property {number} distanceKm
 * @property {number} distanceMi
 * @property {number} bearingDeg
 * @property {number} latitude
 * @property {number} longitude
 * @property {number} elevationM
 * @property {number} nowSec
 * @property {number} recentRainMm
 * @property {number} currentRainMm
 * @property {number} cloudCoverPct
 * @property {number} weatherCode
 * @property {number | null} temperatureC
 * @property {number | null} dewPointC
 * @property {number | null} directRadiationWm2
 * @property {Minutely15Entry[]} minutely15
 * @property {HourlyForecastEntry[]} hourly
 */

/**
 * @typedef {object} DirectionalRainbowForecast
 * @property {number} nowSec
 * @property {PointForecast} observer
 * @property {PointForecast[]} rainPoints
 * @property {PointForecast[]} sunPoints
 * @property {PointForecast[]} points
 */

/**
 * @typedef {object} OpenMeteoLocationPayload
 * @property {number} [elevation]
 * @property {{ time?: number, precipitation?: number | null, cloud_cover?: number | null, weather_code?: number | null, temperature_2m?: number | null, dew_point_2m?: number | null, direct_radiation?: number | null }} [current]
 * @property {{ time?: number[], precipitation?: Array<number | null>, weather_code?: Array<number | null>, cloud_cover?: Array<number | null>, direct_radiation?: Array<number | null> }} [minutely_15]
 * @property {{ time?: number[], precipitation?: Array<number | null>, precipitation_probability?: Array<number | null>, weather_code?: Array<number | null>, cloud_cover?: Array<number | null>, cloud_cover_low?: Array<number | null>, cloud_cover_mid?: Array<number | null>, temperature_2m?: Array<number | null>, dew_point_2m?: Array<number | null>, direct_radiation?: Array<number | null> }} [hourly]
 */

/** How far back (seconds) hourly rain still counts as "drops in the air". */
const RECENT_WINDOW_SEC = 3 * 3600;

/** How far back (seconds) 15-minute rain is summed as a fine-grained recent check. */
const RECENT_MINUTELY_WINDOW_SEC = 3600;

/** @param {number | null | undefined} value @returns {number | null} */
function nullableNumber(value) {
	if (value === null || value === undefined) {
		return null;
	}
	const num = Number(value);
	return Number.isFinite(num) ? num : null;
}

/**
 * @param {import('./geometry.js').SamplePointDescriptor} descriptor
 * @param {OpenMeteoLocationPayload} payload
 * @param {number} fallbackNowSec
 * @returns {PointForecast}
 */
function normalizePointPayload(descriptor, payload, fallbackNowSec) {
	const nowSec = Number(payload.current?.time) || fallbackNowSec;
	const elevationNum = Number(payload.elevation);
	const elevationM = Number.isFinite(elevationNum) ? Math.round(elevationNum) : 0;

	const minutelyBlock = payload.minutely_15;
	const mTimes = minutelyBlock?.time ?? [];
	const mPrecip = minutelyBlock?.precipitation ?? [];
	const mCodes = minutelyBlock?.weather_code ?? [];
	const mClouds = minutelyBlock?.cloud_cover ?? [];
	const mRad = minutelyBlock?.direct_radiation ?? [];

	let recentMinutelyRainMm = 0;
	/** @type {Minutely15Entry[]} */
	const minutely15 = [];
	for (let i = 0; i < mTimes.length; i++) {
		const timeSec = Number(mTimes[i]);
		if (!Number.isFinite(timeSec)) {
			continue;
		}
		const precipitationMm = Number(mPrecip[i] ?? 0);
		if (timeSec > nowSec - RECENT_MINUTELY_WINDOW_SEC && timeSec <= nowSec && Number.isFinite(precipitationMm)) {
			recentMinutelyRainMm += precipitationMm;
		}
		const cloudVal = Number(mClouds[i] ?? 100);
		minutely15.push({
			timeSec,
			precipitationMm: Number.isFinite(precipitationMm) ? precipitationMm : 0,
			weatherCode: Number(mCodes[i] ?? 3),
			cloudCoverPct: Number.isFinite(cloudVal) ? cloudVal : 100,
			directRadiationWm2: nullableNumber(mRad[i]),
		});
	}

	const hourlyBlock = payload.hourly;
	const hTimes = hourlyBlock?.time ?? [];
	const hPrecip = hourlyBlock?.precipitation ?? [];
	const hPrecipProb = hourlyBlock?.precipitation_probability ?? [];
	const hCodes = hourlyBlock?.weather_code ?? [];
	const hClouds = hourlyBlock?.cloud_cover ?? [];
	const hCloudsLow = hourlyBlock?.cloud_cover_low ?? [];
	const hCloudsMid = hourlyBlock?.cloud_cover_mid ?? [];
	const hTemp = hourlyBlock?.temperature_2m ?? [];
	const hDew = hourlyBlock?.dew_point_2m ?? [];
	const hRad = hourlyBlock?.direct_radiation ?? [];

	let recentHourlyRainMm = 0;
	/** @type {HourlyForecastEntry[]} */
	const hourly = [];
	for (let i = 0; i < hTimes.length; i++) {
		const timeSec = Number(hTimes[i]);
		if (!Number.isFinite(timeSec)) {
			continue;
		}
		const precipitationMm = Number(hPrecip[i] ?? 0);
		if (timeSec > nowSec - RECENT_WINDOW_SEC && timeSec <= nowSec && Number.isFinite(precipitationMm)) {
			recentHourlyRainMm += precipitationMm;
		}
		const cloudVal = Number(hClouds[i] ?? 100);
		hourly.push({
			timeSec,
			precipitationMm: Number.isFinite(precipitationMm) ? precipitationMm : 0,
			precipitationProbability: nullableNumber(hPrecipProb[i]),
			weatherCode: Number(hCodes[i] ?? 3),
			cloudCoverPct: Number.isFinite(cloudVal) ? cloudVal : 100,
			cloudCoverLowPct: nullableNumber(hCloudsLow[i]),
			cloudCoverMidPct: nullableNumber(hCloudsMid[i]),
			temperatureC: nullableNumber(hTemp[i]),
			dewPointC: nullableNumber(hDew[i]),
			directRadiationWm2: nullableNumber(hRad[i]),
		});
	}

	const currentCloud = Number(payload.current?.cloud_cover ?? 100);
	return {
		role: descriptor.role,
		distanceKm: descriptor.distanceKm,
		distanceMi: descriptor.distanceMi,
		bearingDeg: descriptor.bearingDeg,
		latitude: descriptor.latitude,
		longitude: descriptor.longitude,
		elevationM,
		nowSec,
		recentRainMm: Math.max(recentHourlyRainMm, recentMinutelyRainMm),
		currentRainMm: Number(payload.current?.precipitation ?? 0) || 0,
		cloudCoverPct: Number.isFinite(currentCloud) ? currentCloud : 100,
		weatherCode: Number(payload.current?.weather_code ?? 3),
		temperatureC: nullableNumber(payload.current?.temperature_2m),
		dewPointC: nullableNumber(payload.current?.dew_point_2m),
		directRadiationWm2: nullableNumber(payload.current?.direct_radiation),
		minutely15,
		hourly,
	};
}

/**
 * Fetch batched directional weather for all supplied sample points in a single
 * Open-Meteo API request.
 * @param {import('./geometry.js').SamplePointDescriptor[]} samplePoints
 * @returns {Promise<DirectionalRainbowForecast>}
 */
export async function fetchDirectionalRainbowWeather(samplePoints) {
	if (samplePoints.length === 0) {
		throw new Error('At least one sample point is required.');
	}

	const url = new URL('https://api.open-meteo.com/v1/forecast');
	url.searchParams.set('latitude', samplePoints.map((p) => { return String(p.latitude); }).join(','));
	url.searchParams.set('longitude', samplePoints.map((p) => { return String(p.longitude); }).join(','));
	url.searchParams.set('current', 'weather_code,precipitation,cloud_cover,temperature_2m,dew_point_2m,direct_radiation');
	url.searchParams.set('minutely_15', 'precipitation,weather_code,cloud_cover,direct_radiation');
	url.searchParams.set('past_minutely_15', '4');
	url.searchParams.set('forecast_minutely_15', '96');
	url.searchParams.set('hourly', 'precipitation,precipitation_probability,weather_code,cloud_cover,cloud_cover_low,cloud_cover_mid,temperature_2m,dew_point_2m,direct_radiation');
	url.searchParams.set('past_hours', '3');
	url.searchParams.set('forecast_hours', '48');
	url.searchParams.set('timezone', 'GMT');
	url.searchParams.set('timeformat', 'unixtime');

	const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
	if (!res.ok) {
		await res.body?.cancel();
		throw new Error(`Weather service error (${res.status})`);
	}
	const raw = /** @type {OpenMeteoLocationPayload | OpenMeteoLocationPayload[]} */ (await res.json());
	const payloads = Array.isArray(raw) ? raw : [raw];
	if (payloads.length < samplePoints.length) {
		throw new Error('Incomplete directional weather response.');
	}

	const fallbackNowSec = Math.floor(Date.now() / 1000);
	const points = samplePoints.map((descriptor, index) => {
		return normalizePointPayload(descriptor, payloads[index], fallbackNowSec);
	});
	const observer = points.find((p) => { return p.role === 'observer'; }) ?? points[0];
	const rainPoints = points.filter((p) => { return p.role === 'observer' || p.role.startsWith('rain-'); });
	const sunPoints = points.filter((p) => { return p.role.startsWith('sun-'); });

	return {
		nowSec: observer.nowSec,
		observer,
		rainPoints,
		sunPoints,
		points,
	};
}

/**
 * Convenience wrapper building the 5-point directional constellation around a coordinate
 * and fetching its weather in one Open-Meteo call.
 * @param {number} latitude
 * @param {number} longitude
 * @param {number} [sunAzimuthDeg]
 * @param {number} [sunAltitudeDeg]
 * @param {{ rainRadiusMi?: number }} [opts]
 * @returns {Promise<DirectionalRainbowForecast>}
 */
export async function fetchRainbowWeather(latitude, longitude, sunAzimuthDeg = 90, sunAltitudeDeg = 15, opts = {}) {
	const samplePoints = buildDirectionalSamplePoints(latitude, longitude, sunAzimuthDeg, sunAltitudeDeg, opts);
	return fetchDirectionalRainbowWeather(samplePoints);
}
