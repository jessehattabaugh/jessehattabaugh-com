/** Shared authoritative list of Rainbow Hour forecast query parameters and serializers. */
import {
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAIN_RADIUS_DEFAULT_MI,
	MAX_SUN_CLOUD_DEFAULT_PCT,
	MIN_RAIN_PROB_DEFAULT_PCT,
} from './rainbow.js';
import { SCORE_THRESHOLD_DEFAULT } from './threshold.js';

export const FORECAST_SETTING_FIELDS = /** @type {const} */ ([
	{ param: 'maxAngle', prop: 'maxSunAngle', defaultValue: RAINBOW_SUN_ALT_DEFAULT_MAX_DEG },
	{ param: 'alt', prop: 'altitudeM', defaultValue: null },
	{ param: 'rainRadius', prop: 'rainRadiusMi', defaultValue: RAIN_RADIUS_DEFAULT_MI },
	{ param: 'maxCloud', prop: 'maxSunCloudPct', defaultValue: MAX_SUN_CLOUD_DEFAULT_PCT },
	{ param: 'minRainProb', prop: 'minRainProbPct', defaultValue: MIN_RAIN_PROB_DEFAULT_PCT },
	{ param: 'threshold', prop: 'scoreThreshold', defaultValue: SCORE_THRESHOLD_DEFAULT },
]);

/** @typedef {typeof FORECAST_SETTING_FIELDS[number]['param']} ForecastSettingParam */
/** @typedef {'lat' | 'lon' | ForecastSettingParam | 'feed'} ForecastParamKey */
/** @typedef {Partial<Record<ForecastParamKey, string>>} ForecastValues */

/**
 * @typedef {object} ForecastState
 * @property {number} latitude
 * @property {number} longitude
 * @property {number | null} [maxSunAngle]
 * @property {number | null} [altitudeM]
 * @property {number | null} [rainRadiusMi]
 * @property {number | null} [maxSunCloudPct]
 * @property {number | null} [minRainProbPct]
 * @property {number | null} [scoreThreshold]
 * @property {string | null} [feed]
 */

/** @type {readonly ForecastParamKey[]} */
export const FORECAST_PARAM_KEYS = [
	'lat',
	'lon',
	...FORECAST_SETTING_FIELDS.map((field) => { return field.param; }),
	'feed',
];

/** @returns {ForecastValues} */
export function emptyForecastValues() {
	/** @type {ForecastValues} */
	const values = { lat: '', lon: '' };
	for (const field of FORECAST_SETTING_FIELDS) {
		values[field.param] = '';
	}
	return values;
}

/**
 * Read forecast query parameters into a `ForecastValues` object.
 * Only `'nearby'` and `'recent'` are accepted for `feed`.
 * @param {URLSearchParams} searchParams
 * @param {{ trim?: boolean }} [options]
 * @returns {ForecastValues}
 */
export function readForecastValues(searchParams, { trim = false } = {}) {
	/** @param {string} key */
	const read = (key) => {
		const raw = searchParams.get(key) ?? '';
		return trim ? raw.trim() : raw;
	};
	/** @type {ForecastValues} */
	const values = {
		lat: read('lat'),
		lon: read('lon'),
	};
	for (const field of FORECAST_SETTING_FIELDS) {
		values[field.param] = read(field.param);
	}
	const rawFeed = (searchParams.get('feed') ?? '').trim();
	if (rawFeed === 'nearby' || rawFeed === 'recent') {
		values.feed = rawFeed;
	}
	return values;
}

/**
 * Serialize raw string forecast values (preserving invalid or unrounded inputs for 422 re-renders).
 * Passing `undefined` for a key in `extra` deletes it from the resulting query string.
 * @param {ForecastValues} [values]
 * @param {Record<string, string | undefined>} [extra]
 * @returns {URLSearchParams}
 */
export function forecastValuesToParams(values = {}, extra = {}) {
	const params = new URLSearchParams();
	for (const key of FORECAST_PARAM_KEYS) {
		const val = values[key];
		if (val) { params.set(key, val); }
	}
	for (const [key, val] of Object.entries(extra)) {
		if (val !== undefined && val !== '') { params.set(key, val); }
		else if (val === undefined && key in extra) { params.delete(key); }
	}
	return params;
}

/**
 * Serialize typed forecast state, omitting tuning settings that are null, undefined, or equal to their default.
 * Preserves numeric zero values such as `altitudeM: 0` and `scoreThreshold: 0`.
 * @param {ForecastState} state
 * @param {Record<string, string | null | undefined>} [extra]
 * @returns {URLSearchParams}
 */
export function serializeForecastParams(state, extra = {}) {
	const params = new URLSearchParams({
		lat: String(state.latitude),
		lon: String(state.longitude),
	});
	for (const field of FORECAST_SETTING_FIELDS) {
		const val = state[field.prop];
		if (val !== null && val !== undefined && val !== field.defaultValue) {
			params.set(field.param, String(val));
		}
	}
	if (state.feed === 'nearby' || state.feed === 'recent') {
		params.set('feed', state.feed);
	}
	for (const [key, val] of Object.entries(extra)) {
		if (val !== null && val !== undefined && val !== '') { params.set(key, val); }
		else if (val === undefined && key in extra) { params.delete(key); }
	}
	return params;
}
