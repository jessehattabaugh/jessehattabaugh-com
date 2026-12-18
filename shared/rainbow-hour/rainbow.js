/**
 * Rainbow formation and forecast assessment logic.
 *
 * A rainbow needs three things at once:
 *   1. Airborne water drops — rain falling now or very recently, opposite the sun.
 *   2. Sunlight reaching those drops — broken clouds / clearing skies, not heavy
 *      gray overcast and not deep night.
 *   3. A low sun — the rainbow circle is centered on the anti-solar point at
 *      42° from the sun; the sun must be above the horizon but below ~42° for
 *      the arc to clear the ground.
 *
 * Pure functions over inputs the caller supplies so the same decision runs
 * on the server, in the page, and in the service worker.
 */

import {
	RAINBOW_SUN_ALT_MIN_DEG,
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAINBOW_SUN_ALT_MIN_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
	findCurrentOrNextRainbowHour,
} from './solar.js';

export {
	RAINBOW_SUN_ALT_MIN_DEG,
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAINBOW_SUN_ALT_MIN_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
};

/** Default sun altitude ceiling shared by client checks and the wake cron. */
export const RAINBOW_SUN_ALT_MAX_DEG = RAINBOW_SUN_ALT_DEFAULT_MAX_DEG;

/**
 * Parse a user-supplied maximum sun altitude (integer degrees in [10, 42]), returning `null` if invalid or empty.
 * @param {number | string | null | undefined} raw
 * @returns {number | null}
 */
export function parseMaxSunAngle(raw) {
	if (raw === null || raw === undefined) {
		return null;
	}
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (!trimmed) {
			return null;
		}
		const parsed = Number(trimmed);
		return Number.isInteger(parsed) && parsed >= RAINBOW_SUN_ALT_MIN_MAX_DEG && parsed <= RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG
			? parsed
			: null;
	}
	return Number.isInteger(raw) && raw >= RAINBOW_SUN_ALT_MIN_MAX_DEG && raw <= RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG
		? raw
		: null;
}

/**
 * Normalize an optional or persisted maximum sun altitude, falling back to the default when unset or out of range.
 * @param {number | string | null | undefined} raw
 * @returns {number}
 */
export function normalizeMaxSunAngle(raw) {
	return parseMaxSunAngle(raw) ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG;
}

/**
 * Describe the trade-off between window length, alert frequency, and minimum rainbow arc height for a max sun angle.
 * @param {number | null} [angleDeg]
 * @returns {string}
 */
export function formatMaxAngleHint(angleDeg) {
	const base = `Lower angles (${RAINBOW_SUN_ALT_MIN_MAX_DEG}°–${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°) give shorter windows, taller rainbows, and fewer alerts; ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}° is the physical limit where a rainbow clears the horizon.`;
	return typeof angleDeg === 'number'
		? `${base} At ${angleDeg}°, arcs reach at least ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG - angleDeg}° high.`
		: base;
}

/** Rain (mm) within the last 3 hours that counts as "drops in the air". */
export const RECENT_RAIN_MM = 0.2;

/** Ongoing precipitation (mm/h) light enough for sun to break through. */
export const MAX_CURRENT_RAIN_MM = 0.5;

/** Cloud cover (%) at which the sky is broken enough for direct sunlight. */
export const MAX_CLOUD_COVER_PCT = 75;

/** Precipitation probability (%) threshold indicating rain potential in a forecast window. */
export const PRECIP_PROBABILITY_THRESHOLD = 30;

/** WMO weather codes that imply intermittent sun (rain showers). @type {Set<number>} */
const SHOWER_CODES = new Set([80, 81, 82]);

const OCTANTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/**
 * Compass direction to look for a rainbow: opposite the sun. Morning rainbows
 * hang in the west (sun in the east) and vice versa.
 * @param {number} sunAzimuthDeg  clockwise from true North
 * @returns {string}  octant name, e.g. "west"
 */
export function antiSolarDirection(sunAzimuthDeg) {
	const antiSolar = (((sunAzimuthDeg + 180) % 360) + 360) % 360;
	const index = Math.round(antiSolar / 45) % 8;
	return OCTANTS[index] ?? 'up';
}

/** @typedef {{ recentRainMm: number, currentRainMm: number, cloudCoverPct: number, weatherCode: number }} RainbowWeather */

/** @typedef {{ label: string, pass: boolean }} Factor */

/**
 * Evaluate whether conditions favor a rainbow right now.
 * @param {{ sunAltitudeDeg: number, sunAzimuthDeg: number }} sun
 * @param {RainbowWeather} weather
 * @param {{ maxAltitudeDeg?: number }} [opts]
 * @returns {{ likely: boolean, direction: string, factors: Array<Factor> }}
 */
export function evaluateRainbowConditions(sun, weather, opts = {}) {
	const maxAltitudeDeg = opts.maxAltitudeDeg ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG;
	const wet = weather.recentRainMm >= RECENT_RAIN_MM || weather.currentRainMm > 0;
	const sunLow =
		sun.sunAltitudeDeg >= RAINBOW_SUN_ALT_MIN_DEG &&
		sun.sunAltitudeDeg <= maxAltitudeDeg;
	const bright =
		(weather.cloudCoverPct <= MAX_CLOUD_COVER_PCT || SHOWER_CODES.has(weather.weatherCode)) &&
		weather.currentRainMm <= MAX_CURRENT_RAIN_MM;

	const factors = [
		{ label: 'Rain in the air', pass: wet },
		{ label: 'Sun low on the horizon', pass: sunLow },
		{ label: 'Bright spells', pass: bright },
	];

	return {
		likely: wet && sunLow && bright,
		direction: antiSolarDirection(sun.sunAzimuthDeg),
		factors,
	};
}

/**
 * Whether a WMO weather code represents liquid precipitation (drizzle, rain, showers, or thunderstorms).
 * @param {number} code
 * @returns {boolean}
 */
export function isRainWeatherCode(code) {
	return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99);
}

/**
 * Format a positive duration in milliseconds into human-readable minutes or hours/minutes.
 * @param {number} ms
 * @returns {string}
 */
export function formatDuration(ms) {
	const totalMinutes = Math.max(1, Math.round(ms / 60000));
	if (totalMinutes < 60) {
		return totalMinutes === 1 ? '1 minute' : `${totalMinutes} minutes`;
	}
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	const hourLabel = hours === 1 ? '1 hour' : `${hours} hours`;
	if (minutes === 0) {
		return hourLabel;
	}
	const minuteLabel = minutes === 1 ? '1 minute' : `${minutes} minutes`;
	return `${hourLabel} and ${minuteLabel}`;
}

/**
 * Determine whether precipitation is present or forecast during a Rainbow Hour window.
 * @param {{ startMs: number, endMs: number }} window
 * @param {boolean} isActive
 * @param {import('./weather.js').RainbowForecast} weather
 * @param {number} nowMs
 * @returns {{ hasRain: boolean, maxProbability: number, totalPrecipitationMm: number }}
 */
export function hasPrecipitationPotential(window, isActive, weather, nowMs) {
	const startSec = Math.floor((isActive ? nowMs : window.startMs) / 1000);
	const endSec = Math.ceil(window.endMs / 1000);
	let entries = weather.hourly.filter((entry) => {
		return entry.timeSec + 3600 > startSec && entry.timeSec <= endSec;
	});
	if (entries.length === 0 && weather.hourly.length > 0) {
		let [closest] = weather.hourly;
		let bestDist = Math.abs(closest.timeSec - startSec);
		for (const entry of weather.hourly) {
			const dist = Math.abs(entry.timeSec - startSec);
			if (dist < bestDist) {
				closest = entry;
				bestDist = dist;
			}
		}
		if (bestDist <= 3600) {
			entries = [closest];
		}
	}

	let maxProbability = 0;
	let sumMm = 0;
	let anyRainCode = false;
	for (const entry of entries) {
		if (entry.precipitationProbability !== null && entry.precipitationProbability > maxProbability) {
			maxProbability = entry.precipitationProbability;
		}
		sumMm += entry.precipitationMm;
		if (isRainWeatherCode(entry.weatherCode)) {
			anyRainCode = true;
		}
	}
	const totalPrecipitationMm = Math.round(sumMm * 10) / 10;
	const forecastRain =
		totalPrecipitationMm > 0 ||
		maxProbability >= PRECIP_PROBABILITY_THRESHOLD ||
		anyRainCode;
	const hasRain = isActive
		? (
			weather.currentRainMm > 0 ||
			weather.recentRainMm >= 0.1 ||
			isRainWeatherCode(weather.weatherCode) ||
			forecastRain
		)
		: forecastRain;

	return { hasRain, maxProbability, totalPrecipitationMm };
}

/**
 * @typedef {'rainbow' | 'rain-soon' | 'clear-sky' | 'no-window' | 'unavailable'} RainbowAssessmentState
 */

/**
 * @typedef {object} RainbowAssessment
 * @property {RainbowAssessmentState} state
 * @property {boolean} isActive
 * @property {boolean} hasRain
 * @property {string} durationText
 * @property {string} message
 * @property {string} direction
 * @property {{ startMs: number, endMs: number } | null} window
 * @property {number} maxProbability
 * @property {number} totalPrecipitationMm
 * @property {number} calculatedAtMs
 * @property {number} maxAltitudeDeg
 * @property {number} minArcHeightDeg
 * @property {number} peakAltitudeDeg
 * @property {number} troughAltitudeDeg
 * @property {boolean} isMergedAllDay
 * @property {Array<{ startMs: number, endMs: number }>} dayWindows
 */

/**
 * Assess the current or upcoming Rainbow Hour and whether precipitation is forecast.
 * Pass `null` for `weather` when the forecast service is unreachable so solar timing still renders.
 * @param {number} nowMs
 * @param {number} latitudeDeg
 * @param {number} longitudeDeg
 * @param {import('./weather.js').RainbowForecast | null} weather
 * @param {{ maxAltitudeDeg?: number }} [opts]
 * @returns {RainbowAssessment}
 */
export function assessRainbowHour(nowMs, latitudeDeg, longitudeDeg, weather, opts = {}) {
	const maxAltitudeDeg = normalizeMaxSunAngle(opts.maxAltitudeDeg);
	const minArcHeightDeg = RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG - maxAltitudeDeg;
	const timing = findCurrentOrNextRainbowHour(nowMs, latitudeDeg, longitudeDeg, { maxAltitudeDeg });
	const direction = antiSolarDirection(timing.sun.azimuthDeg);

	if (!timing.window) {
		return {
			state: 'no-window',
			isActive: false,
			hasRain: false,
			durationText: '',
			message: 'There is no Rainbow Hour in the next 48 hours at this location.',
			direction,
			window: null,
			maxProbability: 0,
			totalPrecipitationMm: 0,
			calculatedAtMs: nowMs,
			maxAltitudeDeg,
			minArcHeightDeg,
			peakAltitudeDeg: timing.peakAltitudeDeg,
			troughAltitudeDeg: timing.troughAltitudeDeg,
			isMergedAllDay: timing.isMergedAllDay,
			dayWindows: timing.dayWindows,
		};
	}

	const durationText = formatDuration(timing.durationMs);

	if (!weather) {
		return {
			state: 'unavailable',
			isActive: timing.isActive,
			hasRain: false,
			durationText,
			message: timing.isActive
				? `It’s Rainbow Hour for the next ${durationText}, but the weather forecast is currently unavailable.`
				: `Rainbow Hour is in ${durationText}, but the weather forecast is currently unavailable.`,
			direction,
			window: timing.window,
			maxProbability: 0,
			totalPrecipitationMm: 0,
			calculatedAtMs: nowMs,
			maxAltitudeDeg,
			minArcHeightDeg,
			peakAltitudeDeg: timing.peakAltitudeDeg,
			troughAltitudeDeg: timing.troughAltitudeDeg,
			isMergedAllDay: timing.isMergedAllDay,
			dayWindows: timing.dayWindows,
		};
	}

	const precip = hasPrecipitationPotential(timing.window, timing.isActive, weather, nowMs);
	/** @type {RainbowAssessmentState} */
	let state;
	let message;

	if (timing.isActive && precip.hasRain) {
		state = 'rainbow';
		message = `It’s Rainbow Hour for the next ${durationText} and it’s going to be rainy!`;
	} else if (!timing.isActive && precip.hasRain) {
		state = 'rain-soon';
		message = `Rainbow Hour is in ${durationText} and it will be rainy.`;
	} else if (timing.isActive) {
		state = 'clear-sky';
		message = `It is Rainbow Hour for the next ${durationText}, but there is no rain in the forecast.`;
	} else {
		state = 'clear-sky';
		message = `It will be Rainbow Hour in ${durationText}, but there is no rain in the forecast.`;
	}

	return {
		state,
		isActive: timing.isActive,
		hasRain: precip.hasRain,
		durationText,
		message,
		direction,
		window: timing.window,
		maxProbability: precip.maxProbability,
		totalPrecipitationMm: precip.totalPrecipitationMm,
		calculatedAtMs: nowMs,
		maxAltitudeDeg,
		minArcHeightDeg,
		peakAltitudeDeg: timing.peakAltitudeDeg,
		troughAltitudeDeg: timing.troughAltitudeDeg,
		isMergedAllDay: timing.isMergedAllDay,
		dayWindows: timing.dayWindows,
	};
}
