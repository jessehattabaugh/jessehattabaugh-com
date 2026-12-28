/**
 * Rainbow formation and directional forecast assessment logic.
 *
 * A rainbow needs four things at once:
 *   1. Airborne water drops opposite the sun — anywhere from overhead out to ~25 mi.
 *   2. Sunlight sneaking past clouds on the sun side — clear or partly cloudy skies
 *      toward the sun, not a solid low overcast deck blocking the beams.
 *   3. Line of sight over Earth's curve — distant rain beneath low clouds can dip
 *      behind the horizon or need a higher sun angle to fit the 42° arc underneath.
 *   4. A low sun — the rainbow circle is centered on the anti-solar point at 42°
 *      from the sun; the sun must be above the horizon and below ~42° (plus any
 *      extra horizon dip gained from a high viewpoint).
 *
 * Pure functions over inputs the caller supplies so the same decision runs
 * on the server, in the page, and in tests.
 */

import {
	RAINBOW_SUN_ALT_MIN_DEG,
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAINBOW_SUN_ALT_MIN_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
	sunPosition,
	findCurrentOrNextRainbowHour,
} from './solar.js';

import {
	MILES_TO_KM,
	DEFAULT_CLOUD_BASE_M,
	RAIN_RADIUS_DEFAULT_MI,
	RAIN_RADIUS_MIN_MI,
	RAIN_RADIUS_MAX_MI,
	MAX_SUN_CLOUD_DEFAULT_PCT,
	MAX_SUN_CLOUD_MIN_PCT,
	MAX_SUN_CLOUD_MAX_PCT,
	MIN_RAIN_PROB_DEFAULT_PCT,
	MIN_RAIN_PROB_MIN_PCT,
	MIN_RAIN_PROB_MAX_PCT,
	ALTITUDE_MIN_M,
	ALTITUDE_MAX_M,
	ALTITUDE_DIP_THRESHOLD_M,
	MAX_AUTO_TERRAIN_ALLOWANCE_DEG,
	MAX_DIRECTIONAL_BEARING_DIFF_DEG,
	angularDiffDeg,
	computeSunCorridorDistanceKm,
	buildSampleSlots,
	buildWindowSamplePoints,
	parseRainRadiusMi,
	normalizeRainRadiusMi,
	parseMaxSunCloudPct,
	normalizeMaxSunCloudPct,
	parseMinRainProbPct,
	normalizeMinRainProbPct,
	parseOptionalAltitudeM,
	normalizeAltitudeM,
	compassOctant,
	estimateCloudBaseMeters,
	horizonDipAngleDeg,
	altitudeSunAllowanceDeg,
	evaluateRainShaftGeometry,
} from './geometry.js';
import { scoreSkySnapshot } from './score.js';
/** @import { RainbowScoreFactors, SunCorridorSummary, RainCurtainSummary, ViewpointSummary } from './score.js' */

export {
	RAINBOW_SUN_ALT_MIN_DEG,
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAINBOW_SUN_ALT_MIN_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
	MILES_TO_KM,
	RAIN_RADIUS_DEFAULT_MI,
	RAIN_RADIUS_MIN_MI,
	RAIN_RADIUS_MAX_MI,
	MAX_SUN_CLOUD_DEFAULT_PCT,
	MAX_SUN_CLOUD_MIN_PCT,
	MAX_SUN_CLOUD_MAX_PCT,
	MIN_RAIN_PROB_DEFAULT_PCT,
	MIN_RAIN_PROB_MIN_PCT,
	MIN_RAIN_PROB_MAX_PCT,
	ALTITUDE_MIN_M,
	ALTITUDE_MAX_M,
	ALTITUDE_DIP_THRESHOLD_M,
	MAX_AUTO_TERRAIN_ALLOWANCE_DEG,
	angularDiffDeg,
	buildWindowSamplePoints,
	parseRainRadiusMi,
	normalizeRainRadiusMi,
	parseMaxSunCloudPct,
	normalizeMaxSunCloudPct,
	parseMinRainProbPct,
	normalizeMinRainProbPct,
	parseOptionalAltitudeM,
	normalizeAltitudeM,
	compassOctant,
	horizonDipAngleDeg,
	altitudeSunAllowanceDeg,
};

/**
 * Default sun altitude ceiling shared by client checks and the wake cron. */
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

/** Rain (mm) within the last 3 hours that counts as "drops in the air". */
export const RECENT_RAIN_MM = 0.2;

/** Ongoing precipitation (mm/h) light enough for sun to break through. */
export const MAX_CURRENT_RAIN_MM = 0.5;

/** Cloud cover (%) at which the sky is broken enough for direct sunlight. */
export const MAX_CLOUD_COVER_PCT = 75;

/** Precipitation probability (%) threshold indicating rain potential in a forecast window. */
export const PRECIP_PROBABILITY_THRESHOLD = MIN_RAIN_PROB_DEFAULT_PCT;

/** WMO weather codes that imply intermittent sun (rain showers). @type {Set<number>} */
const SHOWER_CODES = new Set([80, 81, 82]);

/**
 * Compass direction to look for a rainbow: opposite the sun. Morning rainbows
 * hang in the west (sun in the east) and vice versa.
 * @param {number} sunAzimuthDeg  clockwise from true North
 * @returns {string}  octant name, e.g. "west"
 */
export function antiSolarDirection(sunAzimuthDeg) {
	return compassOctant(sunAzimuthDeg + 180);
}

/** @typedef {{ recentRainMm: number, currentRainMm: number, cloudCoverPct: number, weatherCode: number }} RainbowWeather */

/** @typedef {{ label: string, pass: boolean }} Factor */

/**
 * Evaluate whether local conditions favor a rainbow right now.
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
 * Find the closest 15-minute entry within 15 minutes of `targetSec`.
 * @param {import('./weather.js').PointForecast} point
 * @param {number} targetSec
 * @returns {import('./weather.js').Minutely15Entry | null}
 */
function findMinutelyEntry(point, targetSec) {
	let best = null;
	let bestDist = Infinity;
	for (const entry of point.minutely15) {
		const dist = Math.abs(entry.timeSec - targetSec);
		if (dist < bestDist) {
			best = entry;
			bestDist = dist;
		}
	}
	return bestDist <= 900 ? best : null;
}

/**
 * Find the enclosing (or nearest within 1 hour) hourly forecast entry for `targetSec`.
 * @param {import('./weather.js').PointForecast} point
 * @param {number} targetSec
 * @returns {import('./weather.js').HourlyForecastEntry | null}
 */
function findHourlyEntry(point, targetSec) {
	const containing = point.hourly.find((entry) => {
		return targetSec >= entry.timeSec && targetSec < entry.timeSec + 3600;
	});
	if (containing) {
		return containing;
	}
	let best = null;
	let bestDist = Infinity;
	for (const entry of point.hourly) {
		const dist = Math.abs(entry.timeSec - targetSec);
		if (dist < bestDist) {
			best = entry;
			bestDist = dist;
		}
	}
	return bestDist <= 3600 ? best : null;
}

/**
 * Read effective sun-side blocking cloud cover and direct solar radiation at a sample moment.
 * @param {import('./weather.js').PointForecast} sunPoint
 * @param {number} targetSec
 * @param {boolean} isCurrentSlot
 * @returns {{ blockingCloudPct: number, directRadiationWm2: number | null }}
 */
function readSunCorridorMetrics(sunPoint, targetSec, isCurrentSlot) {
	const minutely = findMinutelyEntry(sunPoint, targetSec);
	const hourly = findHourlyEntry(sunPoint, targetSec);
	const { cloudCoverPct: totalCloudPct } = minutely ?? hourly ?? sunPoint;
	const lowCloudPct = hourly?.cloudCoverLowPct ?? null;
	const midCloudPct = hourly?.cloudCoverMidPct ?? null;
	let directRadiationWm2 = null;
	if (isCurrentSlot && sunPoint.directRadiationWm2 !== null) {
		({ directRadiationWm2 } = sunPoint);
	} else if (minutely?.directRadiationWm2 !== null && minutely?.directRadiationWm2 !== undefined) {
		({ directRadiationWm2 } = minutely);
	} else if (hourly?.directRadiationWm2 !== null && hourly?.directRadiationWm2 !== undefined) {
		({ directRadiationWm2 } = hourly);
	}

	let blockingCloudPct = Math.round(totalCloudPct);
	if (lowCloudPct !== null && midCloudPct !== null) {
		blockingCloudPct = Math.round(Math.min(100, Math.max(lowCloudPct, midCloudPct * 0.85, totalCloudPct * 0.75)));
	} else if (lowCloudPct !== null) {
		blockingCloudPct = Math.round(Math.min(100, Math.max(lowCloudPct, totalCloudPct * 0.75)));
	}
	return { blockingCloudPct, directRadiationWm2 };
}

/**
 * Pick the stronger rain candidate so the UI surfaces the clearest visible rainbow geometry.
 * @param {{ geom: import('./geometry.js').RainShaftGeometry, probability: number, precipitationMm: number } | null} current
 * @param {{ geom: import('./geometry.js').RainShaftGeometry, probability: number, precipitationMm: number }} candidate
 * @returns {boolean}
 */
function isBetterRainCandidate(current, candidate) {
	if (!current) {
		return true;
	}
	if (candidate.geom.fullArcFits !== current.geom.fullArcFits) {
		return candidate.geom.fullArcFits;
	}
	if (Math.abs(candidate.geom.visibleArcHeightDeg - current.geom.visibleArcHeightDeg) > 1.5) {
		return candidate.geom.visibleArcHeightDeg > current.geom.visibleArcHeightDeg;
	}
	if (candidate.probability !== current.probability) {
		return candidate.probability > current.probability;
	}
	return candidate.precipitationMm > current.precipitationMm;
}

/**
 * @typedef {'rainbow' | 'too-cloudy' | 'rain-soon' | 'clear-sky' | 'no-window' | 'unavailable'} RainbowAssessmentState
 */

/**
 * @typedef {object} RainbowPreferences
 * @property {number} maxAltitudeDeg
 * @property {number | null} altitudeM
 * @property {number} rainRadiusMi
 * @property {number} maxSunCloudPct
 * @property {number} minRainProbPct
 */

/**
 * @typedef {object} RainbowAssessment
 * @property {RainbowAssessmentState} state
 * @property {boolean} isActive
 * @property {boolean} isOffHours
 * @property {boolean} hasRain
 * @property {number} score
 * @property {number | null} upcomingScore
 * @property {string | null} upcomingDirection
 * @property {string} scoreLabel
 * @property {number} currentSunAltitudeDeg
 * @property {RainbowScoreFactors | null} factors
 * @property {string} durationText
 * @property {string} message
 * @property {string} direction
 * @property {string} sunDirection
 * @property {{ startMs: number, endMs: number } | null} window
 * @property {number} maxProbability
 * @property {number} totalPrecipitationMm
 * @property {number} calculatedAtMs
 * @property {number} maxAltitudeDeg
 * @property {number} effectiveMaxAltitudeDeg
 * @property {number} altitudeAllowanceDeg
 * @property {number} minArcHeightDeg
 * @property {number} peakAltitudeDeg
 * @property {number} troughAltitudeDeg
 * @property {boolean} isMergedAllDay
 * @property {Array<{ startMs: number, endMs: number }>} dayWindows
 * @property {SunCorridorSummary | null} sunCorridor
 * @property {RainCurtainSummary | null} rainCurtain
 * @property {ViewpointSummary | null} viewpoint
 * @property {number | null} bestMomentMs
 * @property {RainbowPreferences} preferences
 */

/**
 * Assess whether directional rain, sun-corridor cloud breaks, and Earth-curvature
 * geometry line up for a visible rainbow in the current or next Rainbow Hour.
 * Pass `null` for `weather` when the forecast service is unreachable so solar timing still renders.
 * @param {number} nowMs
 * @param {number} latitudeDeg
 * @param {number} longitudeDeg
 * @param {import('./weather.js').DirectionalRainbowForecast | null} weather
 * @param {{ maxAltitudeDeg?: number, altitudeM?: number | null, rainRadiusMi?: number, maxSunCloudPct?: number, minRainProbPct?: number, imminentOnly?: boolean }} [opts]
 * @returns {RainbowAssessment}
 */
export function assessRainbowHour(nowMs, latitudeDeg, longitudeDeg, weather, opts = {}) {
	const maxAltitudeDeg = normalizeMaxSunAngle(opts.maxAltitudeDeg);
	const altitudeM = normalizeAltitudeM(opts.altitudeM);
	const rainRadiusMi = normalizeRainRadiusMi(opts.rainRadiusMi);
	const maxSunCloudPct = normalizeMaxSunCloudPct(opts.maxSunCloudPct);
	const minRainProbPct = normalizeMinRainProbPct(opts.minRainProbPct);
	const minArcHeightDeg = RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG - maxAltitudeDeg;
	const preferences = {
		maxAltitudeDeg,
		altitudeM,
		rainRadiusMi,
		maxSunCloudPct,
		minRainProbPct,
	};

	const rainRadiusKm = rainRadiusMi * MILES_TO_KM;
	const autoElevationM = weather ? weather.observer.elevationM : null;
	const observerElevationM = weather ? (altitudeM ?? weather.observer.elevationM) : altitudeM;
	const rainPoints = weather
		? weather.rainPoints.filter((p) => { return p.distanceKm <= rainRadiusKm + 1; })
		: [];

	let rawAllowanceDeg = 0;
	if (weather && observerElevationM !== null && autoElevationM !== null) {
		const lowestRainGroundM = rainPoints.reduce((lowest, p) => { return Math.min(lowest, p.elevationM); }, autoElevationM);
		rawAllowanceDeg = altitudeSunAllowanceDeg(observerElevationM, lowestRainGroundM);
	} else if (altitudeM !== null) {
		rawAllowanceDeg = altitudeSunAllowanceDeg(altitudeM, 0);
	}
	const effectiveMaxAltitudeDeg = maxAltitudeDeg + rawAllowanceDeg;
	const altitudeAllowanceDeg = Math.round(rawAllowanceDeg * 100) / 100;
	const roundedEffectiveMaxAlt = Math.round(effectiveMaxAltitudeDeg * 100) / 100;

	const timing = findCurrentOrNextRainbowHour(nowMs, latitudeDeg, longitudeDeg, { maxAltitudeDeg: effectiveMaxAltitudeDeg });
	const currentSun = sunPosition(nowMs, latitudeDeg, longitudeDeg);
	const currentSunAltitudeDeg = Math.round(currentSun.altitudeDeg * 10) / 10;
	const direction = antiSolarDirection(timing.sun.azimuthDeg);
	const sunDirection = compassOctant(timing.sun.azimuthDeg);

	if (!timing.window) {
		return {
			state: 'no-window',
			isActive: false,
			isOffHours: true,
			hasRain: false,
			score: 0,
			upcomingScore: null,
			upcomingDirection: null,
			scoreLabel: 'No Rainbow Window',
			currentSunAltitudeDeg,
			factors: null,
			durationText: '',
			message: 'There is no Rainbow Hour in the next 48 hours at this location.',
			direction,
			sunDirection,
			window: null,
			maxProbability: 0,
			totalPrecipitationMm: 0,
			calculatedAtMs: nowMs,
			maxAltitudeDeg,
			effectiveMaxAltitudeDeg: roundedEffectiveMaxAlt,
			altitudeAllowanceDeg,
			minArcHeightDeg,
			peakAltitudeDeg: timing.peakAltitudeDeg,
			troughAltitudeDeg: timing.troughAltitudeDeg,
			isMergedAllDay: timing.isMergedAllDay,
			dayWindows: timing.dayWindows,
			sunCorridor: null,
			rainCurtain: null,
			viewpoint: null,
			bestMomentMs: null,
			preferences,
		};
	}

	const durationText = formatDuration(timing.durationMs);

	if (!weather || observerElevationM === null || autoElevationM === null) {
		const offHoursLabel = currentSunAltitudeDeg < RAINBOW_SUN_ALT_MIN_DEG ? 'Sun Below Horizon' : 'Sun Too High';
		return {
			state: 'unavailable',
			isActive: timing.isActive,
			isOffHours: !timing.isActive,
			hasRain: false,
			score: 0,
			upcomingScore: null,
			upcomingDirection: null,
			scoreLabel: timing.isActive ? 'Forecast Unavailable' : offHoursLabel,
			currentSunAltitudeDeg,
			factors: null,
			durationText,
			message: timing.isActive
				? `It’s Rainbow Hour for the next ${durationText}, but the weather forecast is currently unavailable.`
				: `Rainbow Hour is in ${durationText}, but the weather forecast is currently unavailable.`,
			direction,
			sunDirection,
			window: timing.window,
			maxProbability: 0,
			totalPrecipitationMm: 0,
			calculatedAtMs: nowMs,
			maxAltitudeDeg,
			effectiveMaxAltitudeDeg: roundedEffectiveMaxAlt,
			altitudeAllowanceDeg,
			minArcHeightDeg,
			peakAltitudeDeg: timing.peakAltitudeDeg,
			troughAltitudeDeg: timing.troughAltitudeDeg,
			isMergedAllDay: timing.isMergedAllDay,
			dayWindows: timing.dayWindows,
			sunCorridor: null,
			rainCurtain: null,
			viewpoint: null,
			bestMomentMs: null,
			preferences,
		};
	}

	const directionalPoints = weather.points.filter((p) => { return p.distanceKm > 0; });

	/** @param {number} slotMs @param {boolean} isCurrentSlot @param {boolean} [allowObserverFallback] */
	const evaluateSlot = (slotMs, isCurrentSlot, allowObserverFallback = false) => {
		const targetSec = Math.floor(slotMs / 1000);
		const sun = sunPosition(slotMs, latitudeDeg, longitudeDeg);
		const sunAz = ((sun.azimuthDeg % 360) + 360) % 360;
		const antiAz = (sunAz + 180) % 360;
		const targetSunKm = computeSunCorridorDistanceKm(sun.altitudeDeg);

		let sunPoint = weather.observer;
		let slotRainPoints = [weather.observer];

		if (directionalPoints.length > 0) {
			const sunMatches = directionalPoints.filter((p) => {
				return angularDiffDeg(p.bearingDeg, sunAz) <= MAX_DIRECTIONAL_BEARING_DIFF_DEG;
			});
			const rainMatches = directionalPoints.filter((p) => {
				return p.distanceKm <= rainRadiusKm + 1 && angularDiffDeg(p.bearingDeg, antiAz) <= MAX_DIRECTIONAL_BEARING_DIFF_DEG;
			});
			if (sunMatches.length === 0 || rainMatches.length === 0) {
				if (!allowObserverFallback) {
					return null;
				}
			} else {
				[sunPoint] = sunMatches;
				let bestScore = Math.abs(sunPoint.distanceKm - targetSunKm) + angularDiffDeg(sunPoint.bearingDeg, sunAz) * 0.25;
				for (const candidate of sunMatches.slice(1)) {
					const score = Math.abs(candidate.distanceKm - targetSunKm) + angularDiffDeg(candidate.bearingDeg, sunAz) * 0.25;
					if (score < bestScore) {
						sunPoint = candidate;
						bestScore = score;
					}
				}
				slotRainPoints = [weather.observer, ...rainMatches];
			}
		}

		const { blockingCloudPct, directRadiationWm2 } = readSunCorridorMetrics(sunPoint, targetSec, isCurrentSlot);
		const sunClear = blockingCloudPct <= maxSunCloudPct || (
			directRadiationWm2 !== null &&
			directRadiationWm2 >= 180 &&
			blockingCloudPct <= Math.min(95, maxSunCloudPct + 10)
		);

		/** @type {{ point: import('./weather.js').PointForecast, geom: import('./geometry.js').RainShaftGeometry, cloudBaseM: number, probability: number, precipitationMm: number } | null} */
		let bestVisibleRain = null;
		/** @type {{ point: import('./weather.js').PointForecast, geom: import('./geometry.js').RainShaftGeometry, cloudBaseM: number, probability: number, precipitationMm: number } | null} */
		let bestHiddenRain = null;
		let slotMaxProb = 0;
		let slotMaxPrecip = 0;
		let sunInBand = false;

		for (const point of slotRainPoints) {
			const minutely = findMinutelyEntry(point, targetSec);
			const hourly = findHourlyEntry(point, targetSec);
			const precipitationMm = Math.round(((minutely ? minutely.precipitationMm * 4 : 0) || hourly?.precipitationMm || (isCurrentSlot ? point.currentRainMm : 0)) * 10) / 10;
			const probability = Math.round(hourly?.precipitationProbability ?? 0);
			const weatherCode = minutely?.weatherCode ?? hourly?.weatherCode ?? point.weatherCode;
			const tempC = hourly?.temperatureC ?? point.temperatureC;
			const dewPointC = hourly?.dewPointC ?? point.dewPointC;
			const cloudBaseM = estimateCloudBaseMeters(tempC, dewPointC);
			const geom = evaluateRainShaftGeometry({
				distanceKm: point.distanceKm,
				observerElevationM,
				rainGroundElevationM: point.elevationM,
				cloudBaseM,
				sunAltitudeDeg: sun.altitudeDeg,
			});

			const pointMaxAlt = maxAltitudeDeg + altitudeSunAllowanceDeg(observerElevationM, point.elevationM);
			const pointSunInBand = sun.altitudeDeg >= RAINBOW_SUN_ALT_MIN_DEG && sun.altitudeDeg <= pointMaxAlt;
			if (pointSunInBand) {
				sunInBand = true;
			}

			if (probability > slotMaxProb) {
				slotMaxProb = probability;
			}
			if (precipitationMm > slotMaxPrecip) {
				slotMaxPrecip = precipitationMm;
			}

			const hasPointRain =
				precipitationMm > 0 ||
				(hourly?.precipitationProbability !== null && hourly?.precipitationProbability !== undefined && hourly.precipitationProbability >= minRainProbPct) ||
				isRainWeatherCode(weatherCode) ||
				(isCurrentSlot && (point.currentRainMm > 0 || point.recentRainMm >= 0.1));

			if (hasPointRain) {
				const candidate = { point, geom, cloudBaseM, probability, precipitationMm };
				if (pointSunInBand && geom.rainbowPossible) {
					if (isBetterRainCandidate(bestVisibleRain, candidate)) {
						bestVisibleRain = candidate;
					}
				} else if (isBetterRainCandidate(bestHiddenRain, candidate)) {
					bestHiddenRain = candidate;
				}
			}
		}

		return {
			slotMs,
			sun,
			sunPoint,
			blockingCloudPct,
			directRadiationWm2,
			sunClear,
			sunInBand,
			bestVisibleRain,
			bestHiddenRain,
			slotMaxProb,
			slotMaxPrecip,
			isRainbow: sunClear && bestVisibleRain !== null,
		};
	};

	const imminentEndMs = Math.min(timing.window.endMs, nowMs + 30 * 60_000);
	const imminentSlots = opts.imminentOnly || timing.isActive
		? buildSampleSlots(nowMs, imminentEndMs)
			.map((slotMs, idx) => { return evaluateSlot(slotMs, idx === 0); })
			.filter((s) => { return s !== null; })
		: [];
	const evaluatedWindowSlots = opts.imminentOnly
		? imminentSlots
		: buildSampleSlots(timing.isActive ? nowMs : timing.window.startMs, timing.window.endMs)
			.map((slotMs, idx) => { return evaluateSlot(slotMs, timing.isActive && idx === 0); })
			.filter((s) => { return s !== null; });
	const fallbackSlot = evaluateSlot(timing.isActive ? nowMs : timing.window.startMs, timing.isActive, true);
	let windowSlots = evaluatedWindowSlots;
	if (windowSlots.length === 0) {
		windowSlots = fallbackSlot ? [fallbackSlot] : [];
	}

	const fallbackCloudBase = estimateCloudBaseMeters(weather.observer.temperatureC, weather.observer.dewPointC);

	/** @param {typeof windowSlots[number]} slot */
	const summarizeSlot = (slot) => {
		const selectedRain = slot.bestVisibleRain ?? slot.bestHiddenRain;
		const displayCloudBase = selectedRain?.cloudBaseM ?? fallbackCloudBase;
		const baseGeom = selectedRain?.geom ?? evaluateRainShaftGeometry({
			distanceKm: 0,
			observerElevationM,
			rainGroundElevationM: autoElevationM,
			cloudBaseM: fallbackCloudBase,
			sunAltitudeDeg: slot.sun.altitudeDeg,
		});
		const horizonKm = Math.round(baseGeom.maxLineOfSightKm * 10) / 10;
		const slotDirection = antiSolarDirection(slot.sun.azimuthDeg);
		const slotSunDirection = compassOctant(slot.sun.azimuthDeg);
		const sunCorridor = {
			distanceMi: slot.sunPoint.distanceMi,
			blockingCloudPct: slot.blockingCloudPct,
			directRadiationWm2: slot.directRadiationWm2 === null ? null : Math.round(slot.directRadiationWm2),
			maxSunCloudPct,
			isClear: slot.sunClear,
		};
		const rainCurtain = {
			distanceMi: selectedRain ? selectedRain.point.distanceMi : null,
			sourceRole: selectedRain ? selectedRain.point.role : null,
			cloudBaseM: displayCloudBase || DEFAULT_CLOUD_BASE_M,
			maxProbability: selectedRain ? selectedRain.probability : Math.round(slot.slotMaxProb),
			precipitationMm: selectedRain ? selectedRain.precipitationMm : Math.round(slot.slotMaxPrecip * 10) / 10,
			visibleArcHeightDeg: Math.round(baseGeom.visibleArcHeightDeg * 10) / 10,
			fullArcFits: Boolean(slot.bestVisibleRain?.geom.fullArcFits),
			minSunForFullArchDeg: baseGeom.minSunForFullArchDeg,
			hasVisibleRain: Boolean(slot.bestVisibleRain),
			hiddenByCurvature: Boolean(!slot.bestVisibleRain && slot.bestHiddenRain),
		};
		const viewpoint = {
			observerElevationM,
			autoElevationM,
			isManualAltitude: altitudeM !== null,
			horizonKm,
			horizonMi: Math.round((horizonKm / MILES_TO_KM) * 10) / 10,
			horizonDipDeg: Math.round(baseGeom.horizonDipDeg * 10) / 10,
		};
		const snapshotScore = scoreSkySnapshot({
			sunInBand: slot.sunInBand,
			sunAltitudeDeg: slot.sun.altitudeDeg,
			effectiveMaxAltitudeDeg,
			direction: slotDirection,
			sunCorridor,
			rainCurtain,
			viewpoint,
			minRainProbPct,
			isRainbow: slot.isRainbow,
		});
		return {
			direction: slotDirection,
			sunDirection: slotSunDirection,
			sunCorridor,
			rainCurtain,
			viewpoint,
			...snapshotScore,
		};
	};

	/** @type {Map<typeof windowSlots[number], ReturnType<typeof summarizeSlot>>} */
	const summaryCache = new Map();
	/** @param {typeof windowSlots[number]} slot */
	const getSummary = (slot) => {
		let cached = summaryCache.get(slot);
		if (!cached) {
			cached = summarizeSlot(slot);
			summaryCache.set(slot, cached);
		}
		return cached;
	};

	/**
	 * Pick the highest-scoring slot matching `predicate`, keeping the earliest slot on ties.
	 * @param {typeof windowSlots} slots
	 * @param {(slot: typeof windowSlots[number]) => boolean} predicate
	 */
	const pickBestSlot = (slots, predicate) => {
		/** @type {typeof windowSlots[number] | null} */
		let best = null;
		let bestScore = -1;
		for (const slot of slots) {
			if (!predicate(slot)) {
				continue;
			}
			const { score } = getSummary(slot);
			if (score > bestScore) {
				best = slot;
				bestScore = score;
			}
		}
		return best;
	};

	const activeRainbowSlot = pickBestSlot(imminentSlots, (s) => { return s.isRainbow; });
	const imminentCloudyRainSlot = pickBestSlot(imminentSlots, (s) => { return s.bestVisibleRain !== null && !s.sunClear; });
	const imminentHiddenRainSlot = pickBestSlot(imminentSlots, (s) => { return s.bestVisibleRain === null && s.bestHiddenRain !== null; });
	const liveSlot = activeRainbowSlot
		?? imminentCloudyRainSlot
		?? imminentHiddenRainSlot
		?? imminentSlots[0]
		?? windowSlots[0];
	const futureRainbowSlot = pickBestSlot(windowSlots, (s) => { return s.isRainbow; });
	const cloudyRainSlot = pickBestSlot(windowSlots, (s) => { return s.bestVisibleRain !== null && !s.sunClear; });
	const hiddenRainSlot = pickBestSlot(windowSlots, (s) => { return s.bestVisibleRain === null && s.bestHiddenRain !== null; });

	/** @type {RainbowAssessmentState} */
	let state;
	let message;
	/** @type {number | null} */
	let bestMomentMs = null;
	/** @type {typeof windowSlots[number]} */
	let spotlight;
	/** @type {typeof windowSlots[number] | null} */
	let upcomingSlot = null;

	if (timing.isActive) {
		spotlight = liveSlot;
		if (activeRainbowSlot) {
			state = 'rainbow';
			message = `It’s Rainbow Hour for the next ${durationText} — rain and sunbeams are lining up!`;
		} else if (!opts.imminentOnly && futureRainbowSlot) {
			state = 'rain-soon';
			message = `It’s Rainbow Hour for the next ${durationText}, and rain with sunbreaks lines up later in this window!`;
			upcomingSlot = futureRainbowSlot;
			bestMomentMs = futureRainbowSlot.slotMs;
		} else if (cloudyRainSlot) {
			state = 'too-cloudy';
			message = `It’s Rainbow Hour for the next ${durationText}, and rain is nearby — but it looks too cloudy toward the sun for a rainbow.`;
		} else {
			state = 'clear-sky';
			message = hiddenRainSlot
				? `It is Rainbow Hour for the next ${durationText}, but distant rain sits too low behind Earth’s curve to show an arc.`
				: `It is Rainbow Hour for the next ${durationText}, but there is no visible rain in the forecast opposite the sun.`;
		}
	} else if (futureRainbowSlot) {
		state = 'rain-soon';
		message = `Rainbow Hour is in ${durationText}, with rain opposite the sun and sunbreaks lining up!`;
		spotlight = futureRainbowSlot;
		bestMomentMs = futureRainbowSlot.slotMs;
	} else if (cloudyRainSlot) {
		state = 'too-cloudy';
		message = `Rainbow Hour is in ${durationText} with rain in the forecast, but clouds toward the sun look too thick for a rainbow.`;
		spotlight = cloudyRainSlot;
	} else {
		state = 'clear-sky';
		message = hiddenRainSlot
			? `It will be Rainbow Hour in ${durationText}, but distant rain sits too low behind Earth’s curve to show an arc.`
			: `It will be Rainbow Hour in ${durationText}, with no visible rain forecast opposite the sun.`;
		spotlight = hiddenRainSlot ?? pickBestSlot(windowSlots, () => { return true; }) ?? windowSlots[0];
	}

	let maxProbability = 0;
	let totalPrecipitationMm = 0;
	for (const slot of windowSlots) {
		if (slot.slotMaxProb > maxProbability) {
			maxProbability = slot.slotMaxProb;
		}
		if (slot.slotMaxPrecip > totalPrecipitationMm) {
			totalPrecipitationMm = slot.slotMaxPrecip;
		}
	}

	const hasRain = Boolean(activeRainbowSlot || futureRainbowSlot || cloudyRainSlot);
	const spotlightSnapshot = getSummary(spotlight);
	const upcomingSnapshot = upcomingSlot && upcomingSlot !== spotlight ? getSummary(upcomingSlot) : null;
	const isOffHours = !timing.isActive;
	const liveScore = isOffHours ? 0 : spotlightSnapshot.score;
	let scoreLabel = spotlightSnapshot.label;
	if (isOffHours) {
		scoreLabel = currentSunAltitudeDeg < RAINBOW_SUN_ALT_MIN_DEG ? 'Sun Below Horizon' : 'Sun Too High';
	}
	let upcomingScore = upcomingSnapshot ? upcomingSnapshot.score : null;
	let upcomingDirection = upcomingSnapshot ? upcomingSnapshot.direction : null;
	if (isOffHours) {
		upcomingScore = spotlightSnapshot.score;
		upcomingDirection = spotlightSnapshot.direction;
	}

	return {
		state,
		isActive: timing.isActive,
		isOffHours,
		hasRain,
		score: liveScore,
		upcomingScore,
		upcomingDirection,
		scoreLabel,
		currentSunAltitudeDeg,
		factors: spotlightSnapshot.factors,
		durationText,
		message,
		direction: spotlightSnapshot.direction,
		sunDirection: spotlightSnapshot.sunDirection,
		window: timing.window,
		maxProbability: Math.round(maxProbability),
		totalPrecipitationMm: Math.round(totalPrecipitationMm * 10) / 10,
		calculatedAtMs: nowMs,
		maxAltitudeDeg,
		effectiveMaxAltitudeDeg: roundedEffectiveMaxAlt,
		altitudeAllowanceDeg,
		minArcHeightDeg,
		peakAltitudeDeg: timing.peakAltitudeDeg,
		troughAltitudeDeg: timing.troughAltitudeDeg,
		isMergedAllDay: timing.isMergedAllDay,
		dayWindows: timing.dayWindows,
		sunCorridor: spotlightSnapshot.sunCorridor,
		rainCurtain: spotlightSnapshot.rainCurtain,
		viewpoint: spotlightSnapshot.viewpoint,
		bestMomentMs,
		preferences,
	};
}
