/**
 * Directional rainbow geometry, Earth-curvature visibility, cloud-base
 * estimation, and sky-tuning preference parsers.
 *
 * Pure, runtime-independent module shared by the Worker, browser UI, and tests.
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Mean spherical Earth radius (km). */
export const EARTH_RADIUS_KM = 6371;

/** Effective optical Earth radius (km) accounting for standard atmospheric refraction (k ≈ 0.13). */
export const EFFECTIVE_EARTH_RADIUS_KM = 7320;

/** Statute miles to kilometers conversion factor. */
export const MILES_TO_KM = 1.609344;

/** Meters to feet conversion factor. */
export const METERS_TO_FEET = 3.28084;

/** Fallback lifting condensation level (m) when temperature or dew point is unavailable. */
export const DEFAULT_CLOUD_BASE_M = 1200;

/** Lower bound for clamped cloud-base height (m). */
export const MIN_CLOUD_BASE_M = 300;

/** Upper bound for clamped cloud-base height (m). */
export const MAX_CLOUD_BASE_M = 4000;

/** Minimum angular arc height above the horizon/base required for a rainbow to look visible. */
export const MIN_VISIBLE_ARC_HEIGHT_DEG = 1.2;

/** Default antisolar rain scan radius (miles). */
export const RAIN_RADIUS_DEFAULT_MI = 15;
/** Minimum selectable antisolar rain scan radius (miles). */
export const RAIN_RADIUS_MIN_MI = 5;
/** Maximum selectable antisolar rain scan radius (miles). */
export const RAIN_RADIUS_MAX_MI = 25;

/** Default maximum blocking cloud cover (%) toward the sun. */
export const MAX_SUN_CLOUD_DEFAULT_PCT = 65;
/** Minimum selectable maximum blocking cloud cover (%) toward the sun. */
export const MAX_SUN_CLOUD_MIN_PCT = 20;
/** Maximum selectable maximum blocking cloud cover (%) toward the sun. */
export const MAX_SUN_CLOUD_MAX_PCT = 95;

/** Default minimum precipitation probability (%) for distant rain detection. */
export const MIN_RAIN_PROB_DEFAULT_PCT = 30;
/** Minimum selectable precipitation probability (%) threshold. */
export const MIN_RAIN_PROB_MIN_PCT = 10;
/** Maximum selectable precipitation probability (%) threshold. */
export const MIN_RAIN_PROB_MAX_PCT = 80;

/** Lowest accepted observer elevation override (m, below sea level). */
export const ALTITUDE_MIN_M = -500;
/** Highest accepted observer elevation override (m). */
export const ALTITUDE_MAX_M = 9000;

/** Minimum height (m) above rain ground before applying a horizon-dip sun-angle allowance. */
export const ALTITUDE_DIP_THRESHOLD_M = 30;
/** Conservative pre-filter allowance (degrees) when terrain elevation is auto-detected before DEM load. */
export const MAX_AUTO_TERRAIN_ALLOWANCE_DEG = 2;

const OCTANTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/**
 * Parse a strict integer within `[min, max]`, returning `null` if blank or invalid.
 * @param {number | string | null | undefined} raw
 * @param {number} min
 * @param {number} max
 * @returns {number | null}
 */
function parseBoundedInt(raw, min, max) {
	if (raw === null || raw === undefined) {
		return null;
	}
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (!trimmed) {
			return null;
		}
		const parsed = Number(trimmed);
		return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
	}
	return Number.isInteger(raw) && raw >= min && raw <= max ? raw : null;
}

/**
 * Parse rain scan radius (integer miles in [5, 25]).
 * @param {number | string | null | undefined} raw
 * @returns {number | null}
 */
export function parseRainRadiusMi(raw) {
	return parseBoundedInt(raw, RAIN_RADIUS_MIN_MI, RAIN_RADIUS_MAX_MI);
}

/**
 * Normalize an optional or persisted rain scan radius to [5, 25], falling back to the default.
 * @param {number | string | null | undefined} raw
 * @returns {number}
 */
export function normalizeRainRadiusMi(raw) {
	return parseRainRadiusMi(raw) ?? RAIN_RADIUS_DEFAULT_MI;
}

/**
 * Parse max sun-side blocking cloud cover (integer percent in [20, 95]).
 * @param {number | string | null | undefined} raw
 * @returns {number | null}
 */
export function parseMaxSunCloudPct(raw) {
	return parseBoundedInt(raw, MAX_SUN_CLOUD_MIN_PCT, MAX_SUN_CLOUD_MAX_PCT);
}

/**
 * Normalize an optional or persisted max sun-side cloud cover to [20, 95].
 * @param {number | string | null | undefined} raw
 * @returns {number}
 */
export function normalizeMaxSunCloudPct(raw) {
	return parseMaxSunCloudPct(raw) ?? MAX_SUN_CLOUD_DEFAULT_PCT;
}

/**
 * Parse minimum precipitation probability (integer percent in [10, 80]).
 * @param {number | string | null | undefined} raw
 * @returns {number | null}
 */
export function parseMinRainProbPct(raw) {
	return parseBoundedInt(raw, MIN_RAIN_PROB_MIN_PCT, MIN_RAIN_PROB_MAX_PCT);
}

/**
 * Normalize an optional or persisted minimum precipitation probability to [10, 80].
 * @param {number | string | null | undefined} raw
 * @returns {number}
 */
export function normalizeMinRainProbPct(raw) {
	return parseMinRainProbPct(raw) ?? MIN_RAIN_PROB_DEFAULT_PCT;
}

/**
 * Parse an optional observer altitude override (integer meters in [-500, 9000]).
 * Returns `null` when omitted/empty (auto-detect via DEM), a valid integer when
 * accepted, or `NaN` when a non-empty value is out of range or non-integer.
 * @param {number | string | null | undefined} raw
 * @returns {number | null}
 */
export function parseOptionalAltitudeM(raw) {
	if (raw === null || raw === undefined) {
		return null;
	}
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (!trimmed) {
			return null;
		}
		const parsed = Number(trimmed);
		return Number.isInteger(parsed) && parsed >= ALTITUDE_MIN_M && parsed <= ALTITUDE_MAX_M
			? parsed
			: Number.NaN;
	}
	return Number.isInteger(raw) && raw >= ALTITUDE_MIN_M && raw <= ALTITUDE_MAX_M
		? raw
		: Number.NaN;
}

/**
 * Normalize an optional or persisted altitude override, returning `null` if unset or invalid.
 * @param {number | string | null | undefined} raw
 * @returns {number | null}
 */
export function normalizeAltitudeM(raw) {
	const parsed = parseOptionalAltitudeM(raw);
	return parsed === null || Number.isNaN(parsed) ? null : parsed;
}

/**
 * Map a compass bearing clockwise from true North to an 8-point octant label.
 * @param {number} azimuthDeg
 * @returns {string}
 */
export function compassOctant(azimuthDeg) {
	const normalized = ((azimuthDeg % 360) + 360) % 360;
	const index = Math.round(normalized / 45) % 8;
	return OCTANTS[index] ?? 'north';
}

/**
 * Forward spherical great-circle destination from a starting coordinate, bearing, and distance.
 * Coordinates are rounded to 4 decimal places (~11 m) to keep Open-Meteo queries compact.
 * @param {number} latitudeDeg
 * @param {number} longitudeDeg
 * @param {number} bearingDeg  clockwise from true North
 * @param {number} distanceKm
 * @returns {{ latitude: number, longitude: number }}
 */
export function destinationPoint(latitudeDeg, longitudeDeg, bearingDeg, distanceKm) {
	if (distanceKm <= 0) {
		return {
			latitude: Math.round(latitudeDeg * 10000) / 10000,
			longitude: Math.round(longitudeDeg * 10000) / 10000,
		};
	}
	const angularDist = distanceKm / EARTH_RADIUS_KM;
	const bearing = bearingDeg * RAD;
	const phi1 = latitudeDeg * RAD;
	const lambda1 = longitudeDeg * RAD;

	const sinPhi1 = Math.sin(phi1);
	const cosPhi1 = Math.cos(phi1);
	const sinDist = Math.sin(angularDist);
	const cosDist = Math.cos(angularDist);

	const sinPhi2 = Math.min(1, Math.max(-1, sinPhi1 * cosDist + cosPhi1 * sinDist * Math.cos(bearing)));
	const phi2 = Math.asin(sinPhi2);
	const y = Math.sin(bearing) * sinDist * cosPhi1;
	const x = cosDist - sinPhi1 * sinPhi2;
	const lambda2 = lambda1 + Math.atan2(y, x);

	const destLat = Math.max(-90, Math.min(90, phi2 * DEG));
	const wrappedLon = ((((lambda2 * DEG) + 540) % 360) + 360) % 360 - 180;
	return {
		latitude: Math.round(destLat * 10000) / 10000,
		longitude: Math.round(wrappedLon * 10000) / 10000,
	};
}

/**
 * Estimate cloud-base height (LCL) in meters above ground using Espy's approximation:
 * `height ≈ 125 * (T - Td)`. Falls back to 1,200 m when inputs are missing.
 * @param {number | null | undefined} temperatureC
 * @param {number | null | undefined} dewPointC
 * @returns {number}
 */
export function estimateCloudBaseMeters(temperatureC, dewPointC) {
	if (typeof temperatureC !== 'number' || typeof dewPointC !== 'number' || !Number.isFinite(temperatureC) || !Number.isFinite(dewPointC)) {
		return DEFAULT_CLOUD_BASE_M;
	}
	const rawM = 125 * Math.max(0, temperatureC - dewPointC);
	return Math.round(Math.max(MIN_CLOUD_BASE_M, Math.min(MAX_CLOUD_BASE_M, rawM)));
}

/**
 * Combined refracted optical horizon distance (km) between an observer and a target height.
 * @param {number} observerHeightM
 * @param {number} [targetHeightM]
 * @returns {number}
 */
export function horizonDistanceKm(observerHeightM, targetHeightM = 0) {
	const obsTerm = Math.sqrt((2 * EFFECTIVE_EARTH_RADIUS_KM * Math.max(0, observerHeightM)) / 1000);
	const targetTerm = Math.sqrt((2 * EFFECTIVE_EARTH_RADIUS_KM * Math.max(0, targetHeightM)) / 1000);
	return obsTerm + targetTerm;
}

/**
 * Distance toward the sun (km) where cloud breaks allow low sunbeams to pass beneath
 * the cloud deck and reach the observer, clamped to Open-Meteo's useful grid span.
 * @param {number} sunAltitudeDeg
 * @param {number} [cloudBaseM]
 * @returns {number}
 */
export function computeSunCorridorDistanceKm(sunAltitudeDeg, cloudBaseM = DEFAULT_CLOUD_BASE_M) {
	const effAlt = Math.max(3, Math.min(42, sunAltitudeDeg));
	const rawKm = (cloudBaseM / 1000) / Math.tan(effAlt * RAD);
	return Math.max(6, Math.min(28, rawKm));
}

/**
 * @typedef {'observer' | 'rain-near' | 'rain-far' | 'sun-near' | 'sun-far'} SamplePointRole
 */

/**
 * @typedef {object} SamplePointDescriptor
 * @property {SamplePointRole} role
 * @property {number} distanceKm
 * @property {number} distanceMi
 * @property {number} bearingDeg
 * @property {number} latitude
 * @property {number} longitude
 */

/**
 * Build the 5-point directional constellation queried in one batched Open-Meteo call:
 * observer, two antisolar rain-curtain points, and two solar-corridor cloud points.
 * @param {number} latitudeDeg
 * @param {number} longitudeDeg
 * @param {number} sunAzimuthDeg
 * @param {number} sunAltitudeDeg
 * @param {{ rainRadiusMi?: number }} [opts]
 * @returns {SamplePointDescriptor[]}
 */
export function buildDirectionalSamplePoints(latitudeDeg, longitudeDeg, sunAzimuthDeg, sunAltitudeDeg, opts = {}) {
	const rainRadiusMi = normalizeRainRadiusMi(opts.rainRadiusMi);
	const rainRadiusKm = rainRadiusMi * MILES_TO_KM;
	const sunAzimuth = ((sunAzimuthDeg % 360) + 360) % 360;
	const antiAzimuth = (sunAzimuth + 180) % 360;

	let rainNearKm;
	let rainFarKm;
	if (rainRadiusKm <= 8.5) {
		rainNearKm = 4;
		rainFarKm = Math.round(rainRadiusKm);
	} else {
		rainNearKm = Math.max(5, Math.round(rainRadiusKm * 0.45));
		rainFarKm = Math.max(rainNearKm + 3, Math.round(rainRadiusKm * 0.95));
	}

	const sunTargetKm = computeSunCorridorDistanceKm(sunAltitudeDeg);
	const sunNearKm = Math.max(6, Math.round(sunTargetKm * 0.65));
	const sunFarKm = Math.max(sunNearKm + 6, Math.min(32, Math.round(sunTargetKm * 1.4)));

	/** @type {Array<{ role: SamplePointRole, bearingDeg: number, distanceKm: number }>} */
	const specs = [
		{ role: 'observer', bearingDeg: 0, distanceKm: 0 },
		{ role: 'rain-near', bearingDeg: antiAzimuth, distanceKm: rainNearKm },
		{ role: 'rain-far', bearingDeg: antiAzimuth, distanceKm: rainFarKm },
		{ role: 'sun-near', bearingDeg: sunAzimuth, distanceKm: sunNearKm },
		{ role: 'sun-far', bearingDeg: sunAzimuth, distanceKm: sunFarKm },
	];

	return specs.map((spec) => {
		const dest = destinationPoint(latitudeDeg, longitudeDeg, spec.bearingDeg, spec.distanceKm);
		return {
			role: spec.role,
			distanceKm: spec.distanceKm,
			distanceMi: Math.round((spec.distanceKm / MILES_TO_KM) * 10) / 10,
			bearingDeg: Math.round(spec.bearingDeg),
			latitude: dest.latitude,
			longitude: dest.longitude,
		};
	});
}

/**
 * @typedef {object} RainShaftGeometry
 * @property {number} distanceKm
 * @property {number} distanceMi
 * @property {number} curvatureDropM
 * @property {number} horizonDipDeg
 * @property {number} maxLineOfSightKm
 * @property {number} cloudTopAngleDeg
 * @property {number} shaftBottomAngleDeg
 * @property {number} effectiveSunAltDeg
 * @property {number} rainbowApexDeg
 * @property {number} visibleArcHeightDeg
 * @property {boolean} shaftVisible
 * @property {boolean} rainbowPossible
 * @property {boolean} fullArcFits
 * @property {number} minSunForFullArchDeg
 */

/**
 * Refracted optical horizon-dip angle (degrees) for an observer standing `relativeHeightM`
 * above the rain ground surface (accounting for 2 m eye height).
 * @param {number} relativeHeightM
 * @returns {number}
 */
export function horizonDipAngleDeg(relativeHeightM) {
	const eyeHeightM = Math.max(2, relativeHeightM + 2);
	const rEffM = EFFECTIVE_EARTH_RADIUS_KM * 1000;
	return Math.atan(Math.sqrt((2 * eyeHeightM) / rEffM)) * DEG;
}

/**
 * Extra sun-altitude allowance (degrees) gained when an observer sits meaningfully higher
 * than the rain ground beneath them and can see the rainbow arc dip below the geometric horizon.
 * @param {number} observerElevationM
 * @param {number} [referenceElevationM]
 * @returns {number}
 */
export function altitudeSunAllowanceDeg(observerElevationM, referenceElevationM = 0) {
	return observerElevationM > referenceElevationM + ALTITUDE_DIP_THRESHOLD_M
		? horizonDipAngleDeg(observerElevationM - referenceElevationM)
		: 0;
}

/**
 * Compute whether a rain curtain at a given distance, ground elevation, and cloud-base height
 * is visible above Earth's curved horizon and whether the 42° rainbow cone intersects that rain.
 * @param {{ distanceKm: number, observerElevationM: number, rainGroundElevationM: number, cloudBaseM: number, sunAltitudeDeg: number }} params
 * @returns {RainShaftGeometry}
 */
export function evaluateRainShaftGeometry({ distanceKm, observerElevationM, rainGroundElevationM, cloudBaseM, sunAltitudeDeg }) {
	const relativeObsHeightM = observerElevationM - rainGroundElevationM;
	const eyeHeightAboveRainGroundM = Math.max(2, relativeObsHeightM + 2);
	const rEffM = EFFECTIVE_EARTH_RADIUS_KM * 1000;
	const horizonDipDeg = horizonDipAngleDeg(relativeObsHeightM);
	const maxLineOfSightKm = horizonDistanceKm(eyeHeightAboveRainGroundM, cloudBaseM);

	if (distanceKm <= 0) {
		const rainbowApexDeg = 42 - sunAltitudeDeg;
		return {
			distanceKm: 0,
			distanceMi: 0,
			curvatureDropM: 0,
			horizonDipDeg,
			maxLineOfSightKm,
			cloudTopAngleDeg: 90,
			shaftBottomAngleDeg: -horizonDipDeg,
			effectiveSunAltDeg: sunAltitudeDeg,
			rainbowApexDeg,
			visibleArcHeightDeg: Math.max(0, rainbowApexDeg + horizonDipDeg),
			shaftVisible: true,
			rainbowPossible: sunAltitudeDeg >= 1 && rainbowApexDeg > -horizonDipDeg,
			fullArcFits: rainbowApexDeg > -horizonDipDeg,
			minSunForFullArchDeg: 2,
		};
	}

	const dM = distanceKm * 1000;
	const curvatureDropM = (dM * dM) / (2 * rEffM);
	const topOffsetM = (rainGroundElevationM + cloudBaseM - observerElevationM) - curvatureDropM;
	const bottomOffsetM = (rainGroundElevationM - observerElevationM) - curvatureDropM;
	const cloudTopAngleDeg = Math.atan(topOffsetM / dM) * DEG;
	const groundAngleDeg = Math.atan(bottomOffsetM / dM) * DEG;
	const shaftBottomAngleDeg = Math.max(-horizonDipDeg, groundAngleDeg);
	const curvatureSunShiftDeg = (distanceKm / EARTH_RADIUS_KM) * DEG;
	const effectiveSunAltDeg = sunAltitudeDeg - curvatureSunShiftDeg;
	const rainbowApexDeg = 42 - effectiveSunAltDeg;
	const shaftVisible = cloudTopAngleDeg > shaftBottomAngleDeg + 0.3;
	const visibleArcTopDeg = Math.min(rainbowApexDeg, cloudTopAngleDeg);
	const visibleArcHeightDeg = shaftVisible ? Math.max(0, visibleArcTopDeg - shaftBottomAngleDeg) : 0;
	const rainbowPossible =
		shaftVisible &&
		effectiveSunAltDeg >= 1 &&
		rainbowApexDeg > shaftBottomAngleDeg &&
		visibleArcHeightDeg >= MIN_VISIBLE_ARC_HEIGHT_DEG;
	const fullArcFits = rainbowPossible && rainbowApexDeg <= cloudTopAngleDeg;
	const minSunForFullArchDeg = Math.max(2, Math.min(42, Math.ceil(42 - cloudTopAngleDeg + curvatureSunShiftDeg)));

	return {
		distanceKm,
		distanceMi: Math.round((distanceKm / MILES_TO_KM) * 10) / 10,
		curvatureDropM: Math.round(curvatureDropM),
		horizonDipDeg,
		maxLineOfSightKm,
		cloudTopAngleDeg,
		shaftBottomAngleDeg,
		effectiveSunAltDeg,
		rainbowApexDeg,
		visibleArcHeightDeg,
		shaftVisible,
		rainbowPossible,
		fullArcFits,
		minSunForFullArchDeg,
	};
}
