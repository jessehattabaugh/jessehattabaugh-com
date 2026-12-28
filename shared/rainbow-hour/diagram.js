/**
 * Presentation geometry, SVG overlay coordinates, and tuning hint copy for Rainbow Hour diagrams.
 */

import {
	RAINBOW_SUN_ALT_MIN_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
} from './solar.js';
import {
	MILES_TO_KM,
	METERS_TO_FEET,
	RAIN_RADIUS_DEFAULT_MI,
	MAX_SUN_CLOUD_DEFAULT_PCT,
	MIN_RAIN_PROB_DEFAULT_PCT,
} from './geometry.js';
import { thresholdTier } from './threshold.js';

/**
 * Translate a 0–100% notification score threshold into tier copy, bar metrics, and layered diagram geometry.
 * @param {number} rawThreshold
 */
export function describeScoreThreshold(rawThreshold) {
	const { threshold, tierLabel, frequencyHint } = thresholdTier(rawThreshold);
	const t = threshold / 100;

	const maxSunAngleDeg = Math.round(40 - t * 24);
	const maxBlockingCloudPct = Math.round(85 - t * 60);
	const clearSkyMinPct = 100 - maxBlockingCloudPct;
	const minRainProbPct = Math.round(15 + t * 60);
	const rainDistanceMi = Math.round(22 - t * 14);

	// Exact observer-perspective trigonometry in a 560×240 coordinate space for the 6-layer diagram + SVG overlay.
	const sunRatio = (maxSunAngleDeg - 16) / 24;
	const clearRatio = (clearSkyMinPct - 15) / 60;
	const rainRatio = (rainDistanceMi - 8) / 14;

	const viewerX = 280;
	const viewerY = 200;
	const sunX = 104;
	const dxSun = viewerX - sunX;
	const sunRad = (maxSunAngleDeg * Math.PI) / 180;
	const rainbowRad = ((42 - maxSunAngleDeg) * Math.PI) / 180;

	const sunY = Math.round(viewerY - dxSun * Math.tan(sunRad));
	const cloudX = Math.round(130 - clearRatio * 102);
	const cloudY = Math.round(Math.max(66, Math.min(156, sunY + 8)));
	const cloudOpacity = Number((0.96 - clearRatio * 0.74).toFixed(2));

	const rainX = Math.round(446 + rainRatio * 78);
	const stormScale = Number((1.06 - rainRatio * 0.14).toFixed(3));

	const rainbowX = rainX - 26;
	const rainbowY = Math.round(74 + sunRatio * 54);
	const rainbowScale = Number((1.08 - rainRatio * 0.36).toFixed(3));
	const arcOpacity = Number((0.46 + t * 0.36).toFixed(2));

	const fmt = (/** @type {number} */ n) => { return Number(n.toFixed(1)); };
	const rayStartX = fmt(sunX + 18 * Math.cos(sunRad));
	const rayStartY = fmt(sunY + 18 * Math.sin(sunRad));
	const rayEndX = viewerX;
	const rayEndY = viewerY;

	const dx = viewerX - sunX;
	const dy = viewerY - sunY;
	const len = Math.hypot(dx, dy) || 1;
	const px = -dy / len;
	const py = dx / len;
	const coneOriginX = sunX;
	const coneOriginY = sunY;
	const r1 = 16;
	const r2 = 34;
	const conePoints = [
		`${fmt(coneOriginX + px * r1)},${fmt(coneOriginY + py * r1)}`,
		`${fmt(rayEndX + px * r2)},${fmt(rayEndY + py * r2)}`,
		`${fmt(rayEndX - px * r2)},${fmt(rayEndY - py * r2)}`,
		`${fmt(coneOriginX - px * r1)},${fmt(coneOriginY - py * r1)}`,
	].join(' ');

	const reflectEndX = rainX;
	const reflectEndY = fmt(Math.max(46, viewerY - (rainX - viewerX) * Math.tan(rainbowRad)));

	const refY = viewerY;
	const refX1 = viewerX - 134;
	const refX2 = rainX;
	const arcR = 68;
	const arcEndX = fmt(viewerX - arcR * Math.cos(sunRad));
	const arcEndY = fmt(viewerY - arcR * Math.sin(sunRad));
	const arcPath = `M ${fmt(viewerX - arcR)} ${viewerY} A ${arcR} ${arcR} 0 0 1 ${arcEndX} ${arcEndY}`;
	const halfRad = sunRad / 2;
	const labelR = arcR + 14;
	const angleTextX = fmt(viewerX - labelR * Math.cos(halfRad));
	const angleTextY = fmt(viewerY - labelR * Math.sin(halfRad) + 5);

	return {
		threshold,
		tierLabel,
		frequencyHint,
		maxSunAngleDeg,
		maxBlockingCloudPct,
		clearSkyMinPct,
		minRainProbPct,
		rainDistanceMi,
		sunBarPct: Math.round(35 + t * 65),
		cloudBarPct: clearSkyMinPct,
		rainBarPct: minRainProbPct,
		sunLabel: `${maxSunAngleDeg}°`,
		cloudLabel: `${clearSkyMinPct}%`,
		rainLabel: `${rainDistanceMi} mi`,
		diagram: {
			sunY,
			cloudX,
			cloudY,
			cloudOpacity,
			rainX,
			stormScale,
			rainbowX,
			rainbowY,
			rainbowScale,
			arcOpacity,
			conePoints,
			rayStartX,
			rayStartY,
			rayEndX,
			rayEndY,
			reflectEndX,
			reflectEndY,
			refX1,
			refX2,
			refY,
			arcPath,
			angleTextX,
			angleTextY,
		},
	};
}

/**
 * Derive 560×240 layer variables and accessible labels for the live forecast sky diagram.
 * @param {import('./rainbow.js').RainbowAssessment} assessment
 */
export function describeLiveSkyDiagram(assessment) {
	const { sunCorridor, rainCurtain, currentSunAltitudeDeg, direction } = assessment;
	const sunAngleClamped = Math.max(0, Math.min(42, currentSunAltitudeDeg));
	const sunRatio = Math.max(0, Math.min(1, (sunAngleClamped - 6) / 36));
	const sunY = Math.round(166 - sunRatio * 116);
	const rainbowY = Math.round(74 + sunRatio * 54);

	const blockingCloudPct = sunCorridor ? sunCorridor.blockingCloudPct : 30;
	const clearRatio = Math.max(0, Math.min(1, (100 - blockingCloudPct) / 100));
	const cloudX = Math.round(132 - clearRatio * 102);
	const cloudY = Math.round(Math.max(68, Math.min(156, sunY + 8)));
	const cloudOpacity = Number((0.96 - clearRatio * 0.74).toFixed(2));

	const hasRain = Boolean(rainCurtain?.hasVisibleRain);
	const rainDist = rainCurtain?.distanceMi !== null && rainCurtain?.distanceMi !== undefined
		? Math.max(4, Math.min(25, rainCurtain.distanceMi))
		: 16;
	const rainRatio = (rainDist - 4) / 21;
	const rainX = Math.round(446 + rainRatio * 78);
	const stormScale = Number((1.06 - rainRatio * 0.14).toFixed(3));
	const rainOpacity = hasRain ? 1 : 0.28;

	const rainbowX = rainX - 26;
	const rainbowScale = Number((1.08 - rainRatio * 0.36).toFixed(3));
	const arcOpacity = Number(Math.max(0.14, Math.min(0.82, assessment.score / 100 || (assessment.upcomingScore ?? 0) / 100 || 0.25)).toFixed(2));

	const shortDir = direction.split('-').map((part) => { return part[0]?.toUpperCase() ?? ''; }).join('');
	let rainLabel = 'Dry opposite sun';
	if (rainCurtain?.hasVisibleRain) {
		rainLabel = rainCurtain.sourceRole === 'observer' ? 'Overhead rain' : `${rainCurtain.distanceMi} mi ${shortDir}`;
	} else if (rainCurtain?.hiddenByCurvature) {
		rainLabel = `${rainCurtain.distanceMi} mi · below horizon`;
	} else if (!rainCurtain) {
		rainLabel = 'No rain data';
	}
	const sunDeg = Math.round(currentSunAltitudeDeg);
	const ariaLabel = `Sky cross-section: sun at ${sunDeg} degrees, ${sunCorridor ? `${sunCorridor.blockingCloudPct}% sun-side clouds` : 'clouds unknown'}, rain curtain ${rainLabel}.`;

	return {
		sunDeg,
		sunY,
		cloudX,
		cloudY,
		cloudOpacity,
		rainX,
		stormScale,
		rainOpacity,
		rainbowX,
		rainbowY,
		rainbowScale,
		arcOpacity,
		rainLabel,
		ariaLabel,
	};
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

/**
 * Hint copy for the antisolar rain scan radius control.
 * @param {number | null} [radiusMi]
 * @returns {string}
 */
export function formatRainRadiusHint(radiusMi) {
	const radius = typeof radiusMi === 'number' ? radiusMi : RAIN_RADIUS_DEFAULT_MI;
	return `Scans opposite the sun out to ~${radius} mi (${Math.round(radius * MILES_TO_KM)} km) — rainbows glow in faraway showers, not just rain on your head!`;
}

/**
 * Hint copy for the max sun-side cloud cover control.
 * @param {number | null} [maxCloudPct]
 * @returns {string}
 */
export function formatMaxSunCloudHint(maxCloudPct) {
	const pct = typeof maxCloudPct === 'number' ? maxCloudPct : MAX_SUN_CLOUD_DEFAULT_PCT;
	return `Lower values mean pickier, sunnier alerts (≤${pct}% blocking clouds toward the sun).`;
}

/**
 * Hint copy for the minimum rain chance control.
 * @param {number | null} [minProbPct]
 * @returns {string}
 */
export function formatMinRainProbHint(minProbPct) {
	const pct = typeof minProbPct === 'number' ? minProbPct : MIN_RAIN_PROB_DEFAULT_PCT;
	return `Alert when rain chance opposite the sun hits at least ${pct}% (or measurable rain is forecast).`;
}

/**
 * Hint copy for the optional observer altitude control.
 * @param {number | null} [altitudeM]
 * @param {number | null} [autoElevationM]
 * @returns {string}
 */
export function formatAltitudeHint(altitudeM, autoElevationM = null) {
	if (typeof altitudeM === 'number' && Number.isFinite(altitudeM)) {
		const feet = Math.round(altitudeM * METERS_TO_FEET);
		return `Using your manual elevation: ${altitudeM} m (${feet.toLocaleString('en-US')} ft). Higher spots see farther over Earth’s curve!`;
	}
	if (typeof autoElevationM === 'number' && Number.isFinite(autoElevationM)) {
		const feet = Math.round(autoElevationM * METERS_TO_FEET);
		return `Blank = auto-detect terrain elevation (currently ~${autoElevationM} m / ${feet.toLocaleString('en-US')} ft).`;
	}
	return 'Leave blank to auto-detect ground elevation from Open-Meteo, or enter your lookout height in meters.';
}
