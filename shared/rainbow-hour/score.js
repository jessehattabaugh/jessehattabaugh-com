/**
 * Rainbow probability scoring and per-factor breakdown calculations.
 */

import { RAINBOW_SUN_ALT_MIN_DEG } from './solar.js';

/** @typedef {'prime' | 'fair' | 'low'} FactorTone */

/**
 * @typedef {object} ScoreFactor
 * @property {number} score
 * @property {string} headline
 * @property {string} status
 * @property {FactorTone} tone
 */

/**
 * @typedef {object} RainbowScoreFactors
 * @property {ScoreFactor} sunAngle
 * @property {ScoreFactor} sunSideSky
 * @property {ScoreFactor} rainCurtain
 * @property {ScoreFactor} horizonView
 */

/**
 * @typedef {object} SunCorridorSummary
 * @property {number} distanceMi
 * @property {number} blockingCloudPct
 * @property {number | null} directRadiationWm2
 * @property {number} maxSunCloudPct
 * @property {boolean} isClear
 */

/**
 * @typedef {object} RainCurtainSummary
 * @property {number | null} distanceMi
 * @property {import('./geometry.js').SamplePointRole | null} sourceRole
 * @property {number} cloudBaseM
 * @property {number} maxProbability
 * @property {number} precipitationMm
 * @property {number} visibleArcHeightDeg
 * @property {boolean} fullArcFits
 * @property {number} minSunForFullArchDeg
 * @property {boolean} hasVisibleRain
 * @property {boolean} hiddenByCurvature
 */

/**
 * @typedef {object} ViewpointSummary
 * @property {number} observerElevationM
 * @property {number | null} autoElevationM
 * @property {boolean} isManualAltitude
 * @property {number} horizonKm
 * @property {number} horizonMi
 * @property {number} horizonDipDeg
 */

/** @param {number} value @param {number} min @param {number} max */
function clamp(value, min, max) {
	return Math.max(min, Math.min(max, value));
}

/**
 * @param {number} score
 * @returns {FactorTone}
 */
function factorTone(score) {
	if (score >= 70) { return 'prime'; }
	if (score >= 40) { return 'fair'; }
	return 'low';
}

/**
 * Compute the 0–100% rainbow probability score and 4 factor breakdowns from a sky snapshot.
 * @param {object} params
 * @param {boolean} params.sunInBand
 * @param {number} params.sunAltitudeDeg
 * @param {number} params.effectiveMaxAltitudeDeg
 * @param {string} params.direction
 * @param {SunCorridorSummary} params.sunCorridor
 * @param {RainCurtainSummary} params.rainCurtain
 * @param {ViewpointSummary} params.viewpoint
 * @param {number} params.minRainProbPct
 * @param {boolean} params.isRainbow
 * @returns {{ score: number, label: string, factors: RainbowScoreFactors }}
 */
export function scoreSkySnapshot({
	sunInBand,
	sunAltitudeDeg,
	effectiveMaxAltitudeDeg,
	direction,
	sunCorridor,
	rainCurtain,
	viewpoint,
	minRainProbPct,
	isRainbow,
}) {
	const roundedSun = Math.round(sunAltitudeDeg);
	let sunScore = 0;
	let sunStatus = 'Outside band';
	let sunHeadline = `${roundedSun}° · Too high`;
	if (sunAltitudeDeg < RAINBOW_SUN_ALT_MIN_DEG) {
		sunScore = 0;
		sunStatus = sunAltitudeDeg < 0 ? 'Night' : 'Too low';
		sunHeadline = sunAltitudeDeg < 0 ? `${roundedSun}° · Night` : `${roundedSun}° · Below 2°`;
	} else if (sunInBand) {
		if (sunAltitudeDeg <= 18) {
			sunScore = Math.round(82 + ((sunAltitudeDeg - RAINBOW_SUN_ALT_MIN_DEG) / 16) * 18);
		} else {
			const span = Math.max(1, effectiveMaxAltitudeDeg - 18);
			sunScore = Math.round(100 - ((sunAltitudeDeg - 18) / span) * 45);
		}
		sunScore = clamp(sunScore, 55, 100);
		sunStatus = sunScore >= 80 ? 'Prime' : 'Good';
		sunHeadline = `${roundedSun}° · ${sunStatus}`;
	}

	const radiationBoost = sunCorridor.directRadiationWm2 !== null
		? clamp((sunCorridor.directRadiationWm2 - 120) / 12, 0, 18)
		: 0;
	let skyScore = Math.round(clamp(100 - sunCorridor.blockingCloudPct + radiationBoost, 0, 100));
	if (!sunCorridor.isClear) {
		skyScore = Math.min(skyScore, 42);
	}
	let skyStatus = 'Blocked';
	if (sunCorridor.isClear) {
		skyStatus = skyScore >= 70 ? 'Clear' : 'Partly clear';
	}
	const skyHeadline = `${sunCorridor.blockingCloudPct}% clouds · ${skyStatus}`;

	let rainScore = 0;
	let rainStatus = 'Dry';
	let rainHeadline = 'Dry opposite sun';
	if (rainCurtain.hasVisibleRain) {
		const precipBoost = Math.min(100, rainCurtain.precipitationMm * 40);
		rainScore = Math.round(clamp(Math.max(rainCurtain.maxProbability, precipBoost, 48), 25, 100));
		rainStatus = 'Active';
		rainHeadline = rainCurtain.sourceRole === 'observer'
			? `Overhead · ${rainStatus}`
			: `${rainCurtain.distanceMi} mi ${direction.toUpperCase()} · ${rainStatus}`;
	} else if (rainCurtain.hiddenByCurvature) {
		rainScore = Math.min(35, Math.max(10, Math.round(rainCurtain.maxProbability * 0.4)));
		rainStatus = 'Too low';
		rainHeadline = `${rainCurtain.distanceMi} mi · Below curve`;
	} else if (rainCurtain.maxProbability > 0) {
		rainScore = Math.min(30, Math.round(rainCurtain.maxProbability * 0.6));
		rainStatus = 'Slight';
		rainHeadline = `${rainCurtain.maxProbability}% chance · Slight`;
	}

	let horizonScore;
	let horizonStatus = 'Open';
	let horizonHeadline = `${viewpoint.horizonMi} mi reach`;
	if (rainCurtain.hiddenByCurvature) {
		horizonScore = 10;
		horizonStatus = 'Blocked';
		horizonHeadline = 'Blocked by curve';
	} else if (rainCurtain.hasVisibleRain && rainCurtain.fullArcFits) {
		horizonScore = Math.round(clamp(85 + viewpoint.horizonMi / 4, 85, 100));
		horizonStatus = 'Full arc';
		horizonHeadline = `${viewpoint.horizonMi} mi reach`;
	} else if (rainCurtain.hasVisibleRain) {
		horizonScore = Math.round(clamp(40 + rainCurtain.visibleArcHeightDeg * 2.5, 40, 84));
		horizonStatus = 'Partial arc';
		horizonHeadline = `~${rainCurtain.visibleArcHeightDeg}° arc`;
	} else {
		horizonScore = Math.round(clamp(60 + viewpoint.horizonMi * 0.9, 60, 100));
	}

	const raw = sunScore * 0.22 + skyScore * 0.28 + rainScore * 0.35 + horizonScore * 0.15;
	let score = Math.round(clamp(raw, 0, 100));
	if (isRainbow) {
		score = Math.round(clamp(raw, 45, 100));
	} else if (rainCurtain.hiddenByCurvature) {
		score = Math.min(Math.round(raw * 0.3), 20);
	} else if (!sunCorridor.isClear) {
		score = Math.min(Math.round(raw * 0.5), 39);
	} else if (!rainCurtain.hasVisibleRain && rainCurtain.maxProbability < minRainProbPct) {
		score = Math.min(Math.round(raw * 0.35), 25);
	}

	let label = 'Low Rainbow Chance';
	if (score >= 80) { label = 'Vivid Rainbow Chance'; }
	else if (score >= 60) { label = 'High Rainbow Chance'; }
	else if (score >= 35) { label = 'Moderate Rainbow Chance'; }
	else if (score === 0) {
		label = sunAltitudeDeg < RAINBOW_SUN_ALT_MIN_DEG ? 'Sun Below Horizon' : 'Sun Too High';
	}

	return {
		score,
		label,
		factors: {
			sunAngle: { score: sunScore, headline: sunHeadline, status: sunStatus, tone: factorTone(sunScore) },
			sunSideSky: { score: skyScore, headline: skyHeadline, status: skyStatus, tone: factorTone(skyScore) },
			rainCurtain: { score: rainScore, headline: rainHeadline, status: rainStatus, tone: factorTone(rainScore) },
			horizonView: { score: horizonScore, headline: horizonHeadline, status: horizonStatus, tone: factorTone(horizonScore) },
		},
	};
}
