/**
 * Notification score threshold constants, validation, presets, and tier copy.
 */

/** Default minimum rainbow score (%) that triggers a push notification. */
export const SCORE_THRESHOLD_DEFAULT = 70;
/** Minimum selectable rainbow score threshold (%). */
export const SCORE_THRESHOLD_MIN = 0;
/** Maximum selectable rainbow score threshold (%). */
export const SCORE_THRESHOLD_MAX = 100;
/** Increment step (%) shared between the threshold slider and server validation. */
export const SCORE_THRESHOLD_STEP = 1;

/** Quick-select notification sensitivity presets shown beneath the score threshold slider. */
export const SCORE_THRESHOLD_PRESETS = /** @type {const} */ ([
	{ id: 'frequent', label: 'Frequent', value: 45 },
	{ id: 'balanced', label: 'Balanced', value: 70 },
	{ id: 'infrequent', label: 'Infrequent', value: 85 },
]);

/**
 * Parse a user-supplied rainbow score threshold matching `[MIN, MAX]` and `STEP`, returning `null` if blank or invalid.
 * @param {number | string | null | undefined} raw
 * @returns {number | null}
 */
export function parseScoreThreshold(raw) {
	if (raw === null || raw === undefined) {
		return null;
	}
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (!trimmed) {
			return null;
		}
		const parsed = Number(trimmed);
		return Number.isInteger(parsed)
			&& parsed >= SCORE_THRESHOLD_MIN
			&& parsed <= SCORE_THRESHOLD_MAX
			&& (parsed - SCORE_THRESHOLD_MIN) % SCORE_THRESHOLD_STEP === 0
			? parsed
			: null;
	}
	return Number.isInteger(raw)
		&& raw >= SCORE_THRESHOLD_MIN
		&& raw <= SCORE_THRESHOLD_MAX
		&& (raw - SCORE_THRESHOLD_MIN) % SCORE_THRESHOLD_STEP === 0
		? raw
		: null;
}

/**
 * Normalize an optional or persisted score threshold to `[MIN, MAX]`, falling back to the default.
 * @param {number | string | null | undefined} raw
 * @returns {number}
 */
export function normalizeScoreThreshold(raw) {
	return parseScoreThreshold(raw) ?? SCORE_THRESHOLD_DEFAULT;
}

/**
 * Clamp a score threshold and return its tier label and plain-English notification frequency hint.
 * @param {number} rawThreshold
 */
export function thresholdTier(rawThreshold) {
	const numeric = Number.isFinite(Number(rawThreshold)) ? Number(rawThreshold) : SCORE_THRESHOLD_DEFAULT;
	const threshold = Math.round(Math.max(SCORE_THRESHOLD_MIN, Math.min(SCORE_THRESHOLD_MAX, numeric)));

	let tierLabel = 'Any Hint';
	let frequencyHint = 'Sends frequent nudges for faint or borderline rainbow setups.';
	if (threshold >= 80) {
		tierLabel = 'Infrequent';
		frequencyHint = 'Infrequent notifications reserved for low-sun, bright, high-confidence rainbows.';
	} else if (threshold >= 60) {
		tierLabel = 'Balanced';
		frequencyHint = 'Only notifies when sunlight breaks through and nearby rain aligns well.';
	} else if (threshold >= 35) {
		tierLabel = 'Frequent';
		frequencyHint = 'Notifies for moderate chances, including partly cloudy or distant showers.';
	}

	return { threshold, tierLabel, frequencyHint };
}
