import { html } from '../../../shared/html.js';
import { layout } from '../../../shared/templates/layout.js';
import { paths } from '../../../shared/routes.js';
import { pushSubscription } from '../../../shared/templates/push-subscription.js';
import { postLike } from '../../../shared/templates/post-like.js';
import { mediaPicker, uploadFeedback } from '../../../shared/templates/post-composer.js';
import {
	composeDialog,
	linkify,
	postAvatar,
	postAuthor,
	postTime,
	replyControl,
} from '../../../shared/templates/compose-dialog.js';
import { imageLightbox, imageLightboxFigure } from '../../../shared/templates/image-lightbox.js';
import { geoLocation } from '../../../shared/templates/geo-location.js';
import { geocodeCoordKey, parseCoordinate } from '../../../shared/geo-location.js';
import {
	RAINBOW_MAX_MESSAGE_LENGTH,
	RAINBOW_MAX_ALT_LENGTH,
	RAINBOW_PHOTO_TYPES,
	assessPhotoSunAngle,
} from '../../../shared/rainbow-hour/posts.js';
import {
	formatTakenAtDisplay,
	hasTimezoneOffset,
} from '../../../shared/media/exif.js';
import {
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAINBOW_SUN_ALT_MIN_DEG,
	RAINBOW_SUN_ALT_MIN_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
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
} from '../../../shared/rainbow-hour/rainbow.js';
import {
	SCORE_THRESHOLD_DEFAULT,
	SCORE_THRESHOLD_MIN,
	SCORE_THRESHOLD_MAX,
	SCORE_THRESHOLD_STEP,
	SCORE_THRESHOLD_PRESETS,
} from '../../../shared/rainbow-hour/threshold.js';
import {
	FORECAST_SETTING_FIELDS,
	forecastValuesToParams,
} from '../../../shared/rainbow-hour/params.js';
import {
	describeScoreThreshold,
	describeLiveSkyDiagram,
	formatMaxAngleHint,
	formatRainRadiusHint,
	formatMaxSunCloudHint,
	formatMinRainProbHint,
	formatAltitudeHint,
} from '../../../shared/rainbow-hour/diagram.js';
/** @import { RainbowPost } from './data.js' */

/** @typedef {import('../../../shared/rainbow-hour/params.js').ForecastValues} RainbowValues */

/**
 * @typedef {object} RainbowPostValues
 * @property {string} [content]
 * @property {string} [alt]
 * @property {string} [latitude]
 * @property {string} [longitude]
 * @property {string} [takenAt]
 * @property {string} [takenAtOffset]
 * @property {string} [metadataMode]
 * @property {boolean} [usePhotoLocation]
 * @property {boolean} [usePhotoDate]
 * @property {boolean} [includeExif]
 */

/**
 * @typedef {object} RainbowData
 * @property {{ id?: string, display_name: string, email?: string | null, email_verified?: number, is_owner?: number, avatar?: string } | null} [user]
 * @property {string} [error]
 * @property {string} [notice]
 * @property {string} [postError]
 * @property {RainbowValues} [values]
 * @property {RainbowPostValues} [postValues]
 * @property {{ latitude: number, longitude: number }} [coords]
 * @property {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} [assessment]
 * @property {number} [maxAngle]
 * @property {number | null} [altitudeM]
 * @property {number} [rainRadiusMi]
 * @property {number} [maxSunCloudPct]
 * @property {number} [minRainProbPct]
 * @property {number} [scoreThreshold]
 * @property {boolean} [advancedError]
 * @property {'nearby' | 'recent'} [feedFilter]
 * @property {boolean} [openManual]
 * @property {boolean} [openCompose]
 * @property {string} [vapidPublicKey]
 * @property {Map<string, { label: string | null, resolved: boolean }>} [locations]
 * @property {string} [timeZone]
 * @property {number} [nowMs]
 * @property {RainbowPost[]} [posts]
 * @property {RainbowPost[]} [nearbyPosts]
 * @property {number} [nearbyRadiusMi]
 * @property {{ olderHref?: string, newestHref?: string }} [photosPagination]
 * @property {string} [feedBefore]
 * @property {string} [feedPageSize]
 * @property {RainbowPost} [selectedPost]
 * @property {RainbowPost[]} [selectedPostReplies]
 * @property {RainbowPost[]} [replyAncestors]
 * @property {RainbowPost | null} [replyToPost]
 * @property {string} [replyToId]
 * @property {'feed' | 'post'} [replyReturnTo]
 * @property {string} [replyReturnPostId]
 */

const rainbowPhotoAccept = [...RAINBOW_PHOTO_TYPES].join(',');
const rainbowPhotoHint = 'JPEG, PNG, WebP, or GIF photo up to 20 MB. Location and date/time are read from photo metadata before the server strips EXIF tags from the published image.';

/**
 * @param {string} name
 * @param {number} size
 * @param {string} [viewBox]
 */
function rainbowIcon(name, size, viewBox = '0 0 24 24') {
	return html`<svg viewBox="${viewBox}" width="${size}" height="${size}" aria-hidden="true" focusable="false"><use href="${paths.rainbow}icons.svg#${name}" /></svg>`;
}

const miniRainbowIcon = rainbowIcon('mini-rainbow', 16);
const compassIcon = rainbowIcon('compass', 18);
const pinIcon = rainbowIcon('pin', 16);
const arrowIcon = rainbowIcon('arrow', 16);
const bellIcon = rainbowIcon('bell', 20);
const cameraIcon = rainbowIcon('camera', 18);
const sunFactorIcon = rainbowIcon('factor-sun', 24);
const skyFactorIcon = rainbowIcon('factor-sky', 24);
const rainFactorIcon = rainbowIcon('factor-rain', 24);
const horizonFactorIcon = rainbowIcon('factor-horizon', 24);
const sparkleIcon = rainbowIcon('sparkle', 13, '0 0 16 16');
const sightingsIcon = rainbowIcon('sightings', 18, '0 0 20 20');

function skyDiagramLayers() {
	return html`<img src="./diagram/sky.webp" width="1120" height="480" alt="" loading="lazy" decoding="async" data-sim-layer="sky" />
		<img src="./diagram/sun.webp" width="400" height="400" alt="" loading="lazy" decoding="async" data-sim-layer="sun" />
		<img src="./diagram/sun-clouds.webp" width="720" height="405" alt="" loading="lazy" decoding="async" data-sim-layer="clouds" />
		<img src="./diagram/landscape.webp" width="1120" height="480" alt="" loading="lazy" decoding="async" data-sim-layer="landscape" />
		<div data-sim-layer="rain" aria-hidden="true"><img src="./diagram/rain-curtain.webp" width="640" height="640" alt="" loading="lazy" decoding="async" /></div>
		<img src="./diagram/rainbow-arc.webp" width="960" height="540" alt="" loading="lazy" decoding="async" data-sim-layer="arc" />
		<img src="./diagram/storm-cloud.webp" width="720" height="405" alt="" loading="lazy" decoding="async" data-sim-layer="storm" />`;
}

/** @param {string} direction */
function formatCompassLabel(direction) {
	const cleaned = direction.replace(/-/g, '').toLowerCase();
	if (!cleaned) { return ''; }
	return cleaned[0].toUpperCase() + cleaned.slice(1);
}

/**
 * Look up a pre-resolved server location label for a coordinate pair.
 * @param {number} latitude
 * @param {number} longitude
 * @param {RainbowData['locations']} locations
 * @param {number} [precision]
 */
function lookupGeoLocation(latitude, longitude, locations, precision) {
	const entry = locations?.get(geocodeCoordKey(latitude, longitude));
	return {
		latitude,
		longitude,
		label: entry?.label ?? null,
		resolved: Boolean(entry?.resolved),
		endpoint: paths.geocode,
		...(precision !== undefined ? { precision } : {}),
	};
}

/**
 * Render a `<geo-location>` element using pre-resolved server geocoding data.
 * @param {number} latitude
 * @param {number} longitude
 * @param {RainbowData['locations']} locations
 * @param {number} [precision]
 */
function renderRainbowLocation(latitude, longitude, locations, precision) {
	return geoLocation(lookupGeoLocation(latitude, longitude, locations, precision));
}

/**
 * Build a Rainbow Hour URL preserving any active forecast query parameters.
 * @param {RainbowValues} [values]
 * @param {Record<string, string | undefined>} [extra]
 */
export function rainbowHref(values = {}, extra = {}) {
	const params = forecastValuesToParams(values, extra);
	return params.size ? `${paths.rainbow}?${params}` : paths.rainbow;
}

/**
 * Render hidden inputs for active non-excluded forecast settings.
 * @param {RainbowValues} values
 * @param {Record<string, number | null | undefined>} resolved
 * @param {readonly string[]} [exclude]
 */
function hiddenForecastSettings(values, resolved, exclude = []) {
	const excluded = new Set(exclude);
	const inputs = FORECAST_SETTING_FIELDS
		.filter((field) => {
			if (excluded.has(field.param)) { return false; }
			const val = resolved[field.prop];
			return Boolean(values[field.param]) && val !== null && val !== undefined;
		})
		.map((field) => {
			return html`<input type="hidden" name="${field.param}" value="${String(resolved[field.prop])}" />`;
		});
	if (values.feed && !excluded.has('feed')) {
		inputs.push(html`<input type="hidden" name="feed" value="${values.feed}" />`);
	}
	return inputs;
}

/** @param {string} id */
function rainbowMediaSrc(id) {
	return `${paths.rainbowMedia}?id=${encodeURIComponent(id)}`;
}

/**
 * Render the `<post-like>` control for a signed-in Rainbow Hour user.
 * @param {{ id: string, likeCount?: number, likedByViewer?: boolean }} post
 * @param {{ returnHref?: string }} [options]
 */
export function rainbowLikeControl(post, { returnHref = paths.rainbow } = {}) {
	return postLike({
		action: paths.rainbowLike,
		fieldName: 'postId',
		postId: post.id,
		likeCount: post.likeCount,
		likedByViewer: post.likedByViewer,
		returnTo: returnHref,
	});
}

/**
 * Render a progressive-enhancement confirmation control for deleting a rainbow post or reply.
 * @param {{ id: string }} post
 * @param {{ returnHref?: string }} [options]
 */
function rainbowDeleteControl(post, { returnHref = paths.rainbow } = {}) {
	return html`<details data-delete-post>
		<summary>Delete</summary>
		<form method="post" action="${paths.rainbowDelete}" data-target="#main" aria-label="Confirm deleting post">
			<input type="hidden" name="postId" value="${post.id}" />
			<input type="hidden" name="returnTo" value="${returnHref}" />
			<button type="submit" class="btn" data-confirm-delete>Confirm delete</button>
		</form>
	</details>`;
}

/** @param {number} ms */
const utcTime = (ms) => {
	return new Intl.DateTimeFormat('en-GB', {
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'UTC',
	}).format(new Date(ms));
};

/** @param {number} ms */
const utcDateTime = (ms) => {
	return new Intl.DateTimeFormat('en-US', {
		dateStyle: 'medium',
		timeStyle: 'short',
		timeZone: 'UTC',
	}).format(new Date(ms));
};

/** @param {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment['state']} state */
function skyTheme(state) {
	if (state === 'rainbow') { return 'rainbow'; }
	if (state === 'too-cloudy') { return 'too-cloudy'; }
	if (state === 'rain-soon') { return 'rain-soon'; }
	return 'clear-sky';
}

/** @param {{ startMs: number, endMs: number }} win */
function timeRange(win) {
	return html`<time data-local-time="time" datetime="${new Date(win.startMs).toISOString()}">${utcTime(win.startMs)}</time> – <time data-local-time="time" datetime="${new Date(win.endMs).toISOString()}">${utcTime(win.endMs)}</time><span data-utc-label> UTC</span>`;
}

/** @param {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} assessment */
function solarWindowNote(assessment) {
	const peak = Math.round(assessment.peakAltitudeDeg);
	const max = assessment.maxAltitudeDeg;
	const bonus = assessment.altitudeAllowanceDeg >= 0.05
		? ` (plus ~${assessment.altitudeAllowanceDeg.toFixed(1)}° from your elevation)`
		: '';
	if (assessment.isMergedAllDay) {
		return html`Today’s sun peaks at ${peak}° — at or below your ${max}° maximum${bonus}, so morning and evening merge into one all-day window. Lower the maximum sun angle for shorter windows and fewer alerts.`;
	}
	if (assessment.dayWindows.length >= 2) {
		return html`Today’s sun peaks at ${peak}° — above your ${max}° maximum${bonus}, so midday is excluded and Rainbow Hour splits into morning (${timeRange(assessment.dayWindows[0])}) and evening (${timeRange(assessment.dayWindows[1])}) windows.`;
	}
	if (assessment.dayWindows.length === 0) {
		if (assessment.troughAltitudeDeg >= assessment.effectiveMaxAltitudeDeg) {
			const low = Math.round(assessment.troughAltitudeDeg);
			return low === peak
				? html`Today’s sun stays near ${peak}° — above your ${max}° maximum${bonus} all day. Increase the maximum sun angle (above ${low}°, up to ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°) to restore a Rainbow Hour window.`
				: html`Today’s sun stays between ${low}° and ${peak}° — above your ${max}° maximum${bonus} all day. Increase the maximum sun angle (above ${low}°, up to ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°) to restore a Rainbow Hour window.`;
		}
		return html`Today’s sun peaks at ${peak}° and stays below the ${RAINBOW_SUN_ALT_MIN_DEG}° horizon threshold.`;
	}
	return html`Today’s sun peaks at ${peak}°, giving one Rainbow Hour window under your ${max}° maximum${bonus}.`;
}

/** @param {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} assessment */
function skyCrossSectionSvg(assessment) {
	const d = describeLiveSkyDiagram(assessment);
	return html`<figure data-sky-diagram style="--sim-sun-y: ${d.sunY}; --sim-cloud-x: ${d.cloudX}; --sim-cloud-y: ${d.cloudY}; --sim-cloud-opacity: ${d.cloudOpacity}; --sim-rain-x: ${d.rainX}; --sim-storm-scale: ${d.stormScale}; --sim-rain-opacity: ${d.rainOpacity}; --sim-rainbow-x: ${d.rainbowX}; --sim-rainbow-y: ${d.rainbowY}; --sim-rainbow-scale: ${d.rainbowScale}; --sim-arc-opacity: ${d.arcOpacity};">
		${skyDiagramLayers()}
		<svg viewBox="0 0 560 240" width="560" height="240" role="img" aria-label="${d.ariaLabel}" data-sky-overlay>
			<text x="24" y="32" fill="#1e293b" font-size="15" font-weight="700">Sun (${d.sunDeg}°)</text>
			<text x="280" y="160" fill="#1e293b" font-size="14.5" font-weight="700" text-anchor="middle">Rainbow arc</text>
			<text x="476" y="30" fill="#1e293b" font-size="14" font-weight="700" text-anchor="middle">Rain curtain</text>
			<text x="476" y="49" fill="#334155" font-size="13" font-weight="600" text-anchor="middle">(${d.rainLabel})</text>
		</svg>
	</figure>`;
}

/** @param {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} assessment */
function skyChecksSummary(assessment) {
	const { factors, sunCorridor, rainCurtain, viewpoint } = assessment;
	if (!factors) {
		return html``;
	}
	const rows = [
		{
			key: 'sun',
			icon: sunFactorIcon,
			title: 'Sun Angle',
			factor: factors.sunAngle,
			detail: factors.sunAngle.headline,
		},
		{
			key: 'sky',
			icon: skyFactorIcon,
			title: 'Sun-Side Sky',
			factor: factors.sunSideSky,
			detail: sunCorridor ? `${sunCorridor.blockingCloudPct}% clouds · ${factors.sunSideSky.status}` : factors.sunSideSky.headline,
		},
		{
			key: 'rain',
			icon: rainFactorIcon,
			title: 'Rain Curtain',
			factor: factors.rainCurtain,
			detail: rainCurtain && rainCurtain.hasVisibleRain
				? `${rainCurtain.sourceRole === 'observer' ? 'Overhead' : `${rainCurtain.distanceMi} mi ${assessment.direction.split('-').map((p) => { return p[0]?.toUpperCase() ?? ''; }).join('')}`} · ${factors.rainCurtain.status}`
				: factors.rainCurtain.headline,
		},
		{
			key: 'horizon',
			icon: horizonFactorIcon,
			title: 'Horizon View',
			factor: factors.horizonView,
			detail: viewpoint && !rainCurtain?.hiddenByCurvature
				? `${viewpoint.horizonMi} mi reach`
				: factors.horizonView.headline,
		},
	];

	return html`<dl data-sky-checks aria-label="Sky factor breakdown">
		${rows.map((row) => {
		return html`<div data-factor="${row.key}" data-tone="${row.factor.tone}">
			<span data-factor-icon>${row.icon}</span>
			<div>
				<dt>${row.title}</dt>
				<dd>${row.detail}</dd>
			</div>
			<span data-factor-bar style="--pct: ${row.factor.score}%;" aria-hidden="true"></span>
			<meter class="sr-only" min="0" max="100" value="${row.factor.score}" aria-label="${row.title} score">${row.factor.score}%</meter>
		</div>`;
	})}
	</dl>`;
}

/** @param {RainbowData} data @param {string} submitLabel */
function manualLocationForm({ values = {}, openManual = false, maxAngle, altitudeM, rainRadiusMi, maxSunCloudPct, minRainProbPct, scoreThreshold }, submitLabel) {
	return html`<div id="manual-location" data-manual-form${openManual ? html` data-open="true"` : html``}>
		<search><form method="get" action="${paths.rainbow}" data-target="#main" aria-label="Manual location">
			<label for="lat">Latitude</label>
			<input id="lat" name="lat" type="number" step="any" min="-90" max="90" enterkeyhint="next" required value="${values.lat ?? ''}" />
			<label for="lon">Longitude</label>
			<input id="lon" name="lon" type="number" step="any" min="-180" max="180" enterkeyhint="done" required value="${values.lon ?? ''}" />
			${hiddenForecastSettings(values, {
		maxSunAngle: maxAngle,
		altitudeM,
		rainRadiusMi,
		maxSunCloudPct,
		minRainProbPct,
		scoreThreshold,
	})}
			<button type="submit" class="btn">${submitLabel}</button>
		</form></search>
	</div>`;
}

/** @param {RainbowData & { coords: { latitude: number, longitude: number } }} data */
function tuningForm({ coords, values = {}, maxAngle, altitudeM, rainRadiusMi, maxSunCloudPct, minRainProbPct, scoreThreshold, assessment }) {
	const autoElevationM = assessment?.viewpoint?.autoElevationM ?? null;
	const resolvedAngle = maxAngle ?? assessment?.maxAltitudeDeg;
	const resolvedRadius = rainRadiusMi ?? assessment?.preferences?.rainRadiusMi;
	const resolvedCloud = maxSunCloudPct ?? assessment?.preferences?.maxSunCloudPct;
	const resolvedRainProb = minRainProbPct ?? assessment?.preferences?.minRainProbPct;
	const resolvedAlt = altitudeM !== undefined ? altitudeM : (assessment?.preferences?.altitudeM ?? null);
	let altValue = '';
	if (values.alt !== undefined && values.alt !== '') {
		altValue = values.alt;
	} else if (resolvedAlt !== null) {
		altValue = String(resolvedAlt);
	}

	return html`<search><form method="get" action="${paths.rainbow}" data-target="#main" aria-label="Rainbow forecast settings" data-tuning-form>
		<input type="hidden" name="lat" value="${values.lat || String(coords.latitude)}" />
		<input type="hidden" name="lon" value="${values.lon || String(coords.longitude)}" />
		${hiddenForecastSettings(values, { scoreThreshold }, ['maxAngle', 'alt', 'rainRadius', 'maxCloud', 'minRainProb'])}
		<fieldset><legend>Tune your rainbow radar</legend>
		<div data-tuning-grid>
			<div data-tuning-field>
				<label for="max-angle">Maximum sun angle (°)</label>
				<input id="max-angle" name="maxAngle" type="number" inputmode="numeric" min="${RAINBOW_SUN_ALT_MIN_MAX_DEG}" max="${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}" step="1" required value="${values.maxAngle || String(resolvedAngle ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG)}" list="max-angle-presets" aria-describedby="max-angle-hint" />
				<datalist id="max-angle-presets"><option value="10"></option><option value="15"></option><option value="20"></option><option value="25"></option><option value="30"></option><option value="42"></option></datalist>
				<p id="max-angle-hint" data-angle-hint>${formatMaxAngleHint(resolvedAngle)}</p>
			</div>
			<div data-tuning-field>
				<label for="rain-radius">Rain search radius (miles)</label>
				<input id="rain-radius" name="rainRadius" type="number" inputmode="numeric" min="${RAIN_RADIUS_MIN_MI}" max="${RAIN_RADIUS_MAX_MI}" step="1" required value="${values.rainRadius || String(resolvedRadius ?? RAIN_RADIUS_DEFAULT_MI)}" aria-describedby="rain-radius-hint" />
				<p id="rain-radius-hint" data-radius-hint>${formatRainRadiusHint(resolvedRadius)}</p>
			</div>
			<div data-tuning-field>
				<label for="max-cloud">Max sun-side clouds (%)</label>
				<input id="max-cloud" name="maxCloud" type="number" inputmode="numeric" min="${MAX_SUN_CLOUD_MIN_PCT}" max="${MAX_SUN_CLOUD_MAX_PCT}" step="5" required value="${values.maxCloud || String(resolvedCloud ?? MAX_SUN_CLOUD_DEFAULT_PCT)}" aria-describedby="max-cloud-hint" />
				<p id="max-cloud-hint" data-cloud-hint>${formatMaxSunCloudHint(resolvedCloud)}</p>
			</div>
			<div data-tuning-field>
				<label for="min-rain-prob">Minimum rain chance (%)</label>
				<input id="min-rain-prob" name="minRainProb" type="number" inputmode="numeric" min="${MIN_RAIN_PROB_MIN_PCT}" max="${MIN_RAIN_PROB_MAX_PCT}" step="5" required value="${values.minRainProb || String(resolvedRainProb ?? MIN_RAIN_PROB_DEFAULT_PCT)}" aria-describedby="min-rain-prob-hint" />
				<p id="min-rain-prob-hint" data-rain-prob-hint>${formatMinRainProbHint(resolvedRainProb)}</p>
			</div>
			<div data-tuning-field>
				<label for="altitude">Your altitude (m, optional)</label>
				<input id="altitude" name="alt" type="number" min="${ALTITUDE_MIN_M}" max="${ALTITUDE_MAX_M}" step="1" placeholder="Auto" value="${altValue}" aria-describedby="altitude-hint" />
				<p id="altitude-hint" data-altitude-hint>${formatAltitudeHint(resolvedAlt, autoElevationM)}</p>
			</div>
		</div>
		</fieldset>
		<button type="submit" class="btn btn--outline">Apply settings</button>
	</form></search>`;
}

/** @param {RainbowData & { coords: { latitude: number, longitude: number } }} data */
function locationControls(data) {
	const { coords, locations, advancedError = false, assessment } = data;
	return html`<div id="location-controls" data-location-controls>
		<div data-location-row>
			<p data-location-summary>${pinIcon} <span>${renderRainbowLocation(coords.latitude, coords.longitude, locations)}</span></p>
			<div data-location-actions>
				<button type="button" class="btn btn--outline" data-update-location>Update from my location</button>
				<a href="#manual-location" data-manual-toggle>Manually input latitude/longitude</a>
			</div>
		</div>
		<p role="status" aria-label="Location" data-location></p>
		${manualLocationForm(data, 'Update location')}
		<details data-advanced-tuning${advancedError || !assessment ? html` open` : html``}>
			<summary>Advanced radar settings</summary>
			${tuningForm(data)}
		</details>
	</div>`;
}

/** @param {RainbowData} data */
function sectionNav({ coords, assessment, vapidPublicKey }) {
	if (!coords || !assessment) {
		return html``;
	}
	return html`<nav aria-label="Rainbow Hour sections" data-section-nav>
		<a href="#forecast" aria-current="true">Forecast</a>
		${vapidPublicKey ? html`<a href="#notifications">Notifications</a>` : html``}
		<a href="#photos">Sightings</a>
	</nav>`;
}

/** @param {number} score */
function heroGaugeSvg(score) {
	const clamped = Math.max(0, Math.min(100, score));
	return html`<svg viewBox="0 0 300 175" width="300" height="175" aria-hidden="true" focusable="false" data-score-gauge style="--score-pct: ${clamped};">
		<defs>
			<linearGradient id="rh-gauge-grad" x1="0%" y1="100%" x2="100%" y2="0%">
				<stop offset="0%" stop-color="#ff5e62"/>
				<stop offset="28%" stop-color="#ffb800"/>
				<stop offset="56%" stop-color="#22c55e"/>
				<stop offset="78%" stop-color="#0ea5e9"/>
				<stop offset="100%" stop-color="#8b5cf6"/>
			</linearGradient>
			<filter id="rh-gauge-glow" x="-15%" y="-15%" width="130%" height="130%">
				<feGaussianBlur stdDeviation="5" result="blur"/>
				<feMerge>
					<feMergeNode in="blur"/>
					<feMergeNode in="SourceGraphic"/>
				</feMerge>
			</filter>
		</defs>
		<path d="M 32 152 A 118 118 0 0 1 268 152" fill="none" stroke="rgb(15 23 42 / 0.1)" stroke-width="18" stroke-linecap="round"/>
		<path d="M 32 152 A 118 118 0 0 1 268 152" fill="none" stroke="url(#rh-gauge-grad)" stroke-width="18" stroke-linecap="round" pathLength="100" filter="url(#rh-gauge-glow)" opacity="0.45" data-gauge-arc/>
		<path d="M 32 152 A 118 118 0 0 1 268 152" fill="none" stroke="url(#rh-gauge-grad)" stroke-width="16" stroke-linecap="round" pathLength="100" data-gauge-arc/>
	</svg>`;
}

/** @param {RainbowData} data */
function forecastSection(data) {
	const { assessment, coords, values = {}, error, openManual = false, user } = data;
	if (!coords) {
		return html`<section id="forecast" tabindex="-1" aria-labelledby="forecast-heading" data-forecast data-mode="onboarding">
			<div data-hero-intro>
				<h2 id="forecast-heading">Never miss a rainbow.</h2>
				<p data-hero-lead>Real-time alerts when sunlight and distant rain align in your sky.</p>
			</div>
			<div class="card" data-onboarding-card>
				<p data-eyebrow>${miniRainbowIcon} <span>Rainbow Alert System</span></p>
				${error && html`<p role="alert">${error}</p>`}
				<button type="button" class="btn" data-primary-cta data-check-rainbow>${pinIcon} <span>Check My Sky</span></button>
				<p data-manual-link><a href="#manual-location" data-manual-toggle>Manually input latitude/longitude</a></p>
				${!user && html`<p data-signin-link><a href="${paths.login}?returnTo=${encodeURIComponent(paths.rainbow)}" class="btn" data-primary-cta data-onboarding-signin>Sign in for alerts &amp; photos</a></p>`}
				<p data-helper-copy>Requires location access to calculate sun angle &amp; rain direction.</p>
				<p role="status" aria-label="Location" data-location></p>
				${manualLocationForm({ ...data, values, openManual }, 'Check this location')}
			</div>
		</section>`;
	}

	if (!assessment) {
		return html`<section id="forecast" tabindex="-1" aria-labelledby="forecast-heading" data-forecast data-mode="error">
			<div data-hero-intro>
				<h2 id="forecast-heading">Live Sky Forecast</h2>
				<p data-hero-lead>Real-time alignment of sunlight and rain in your sky</p>
			</div>
			<div class="card" data-forecast-card>
				${error && html`<p id="rainbow-error" role="alert">${error}</p>`}
				${locationControls({ ...data, coords })}
			</div>
		</section>`;
	}

	const calculatedIso = new Date(assessment.calculatedAtMs).toISOString();
	if (!assessment.isActive) {
		return html`<section id="forecast" tabindex="-1" aria-labelledby="forecast-heading" data-forecast data-mode="compact">
			<div data-hero-intro>
				<h2 id="forecast-heading">Live Sky Forecast</h2>
				<p data-hero-lead>Next Rainbow Hour window &amp; current sky conditions</p>
			</div>
			<div class="card" data-forecast-card>
				${error && html`<p id="rainbow-error" role="alert">${error}</p>`}
				<div data-compact-strip>
					<div data-mini-gauge>
						<strong data-score-value>${assessment.score}%</strong>
						<span data-score-label>${assessment.scoreLabel}</span>
					</div>
					<div data-compact-copy>
						<p role="status" data-verdict>${assessment.message}</p>
						${assessment.window && html`<p data-window>
							Next Rainbow Hour: ${timeRange(assessment.window)}
						</p>`}
						<div data-compact-badges>
							<span data-compass-cue>${arrowIcon} <span>Look ${formatCompassLabel(assessment.direction)}</span></span>
							${assessment.upcomingScore !== null && html`<span data-upcoming-badge>Next window up to ${assessment.upcomingScore}%</span>`}
						</div>
					</div>
				</div>
				<p role="status" aria-label="Sun position" data-sun></p>
				<details data-sky-details>
					<summary>Inspect sky diagram &amp; factor breakdown</summary>
					<div data-sky-details-body>
						${assessment.factors && skyCrossSectionSvg(assessment)}
						${skyChecksSummary(assessment)}
						<p data-solar-note>${solarWindowNote(assessment)}</p>
						<p data-calculated-at>
							Calculated for <time data-local-time="datetime" datetime="${calculatedIso}">${utcDateTime(assessment.calculatedAtMs)} UTC</time> — sun height shifts daily with your latitude and the seasons.
						</p>
					</div>
				</details>
				${locationControls({ ...data, coords, assessment })}
			</div>
		</section>`;
	}

	return html`<section id="forecast" tabindex="-1" aria-labelledby="forecast-heading" data-forecast data-mode="live">
		<div data-hero-intro>
			<h2 id="forecast-heading">Live Sky Forecast</h2>
			<p data-hero-lead>Real-time alignment of sunlight and rain in your sky</p>
		</div>
		<div class="card" data-forecast-card>
			<p data-eyebrow>${miniRainbowIcon} <span>Rainbow Alert System</span></p>
			${error && html`<p id="rainbow-error" role="alert">${error}</p>`}
			<div data-score-hero>
				${heroGaugeSvg(assessment.score)}
				<div data-score-readout>
					<strong data-score-value>${assessment.score}%</strong>
					<span data-score-label>${assessment.scoreLabel}</span>
				</div>
			</div>
			<p data-compass-cue>${arrowIcon} <span>Look ${formatCompassLabel(assessment.direction)}${assessment.window ? html` · Until <time data-local-time="time" datetime="${new Date(assessment.window.endMs).toISOString()}">${utcTime(assessment.window.endMs)}</time><span data-utc-label> UTC</span>` : html``}</span></p>
			${assessment.upcomingScore !== null && html`<p data-upcoming-badge>Later in this window: up to ${assessment.upcomingScore}%${assessment.bestMomentMs ? html` around <time data-local-time="time" datetime="${new Date(assessment.bestMomentMs).toISOString()}">${utcTime(assessment.bestMomentMs)}</time><span data-utc-label> UTC</span>` : html``}${assessment.upcomingDirection && assessment.upcomingDirection !== assessment.direction ? html` · Look ${formatCompassLabel(assessment.upcomingDirection)}` : html``}</p>`}
			<p role="status" data-verdict>${assessment.message}</p>
			${assessment.factors && skyCrossSectionSvg(assessment)}
			${skyChecksSummary(assessment)}
			<p role="status" aria-label="Sun position" data-sun></p>
			<details data-sky-details>
				<summary>Sky timing &amp; solar details</summary>
				<div data-sky-details-body>
					${assessment.window && html`<p data-window>
						${assessment.isActive ? 'Current' : 'Next'} Rainbow Hour:
						${timeRange(assessment.window)}
					</p>`}
					<p data-solar-note>${solarWindowNote(assessment)}</p>
					<p data-calculated-at>
						Calculated for <time data-local-time="datetime" datetime="${calculatedIso}">${utcDateTime(assessment.calculatedAtMs)} UTC</time> — sun height shifts daily with your latitude and the seasons.
					</p>
				</div>
			</details>
			${locationControls({ ...data, coords, assessment })}
		</div>
	</section>`;
}

/** @param {ReturnType<typeof describeScoreThreshold>} desc */
function thresholdDiagramSvg(desc) {
	const d = desc.diagram;
	return html`<div data-threshold-frame>
		<div data-threshold-diagram style="--sim-sun-y: ${d.sunY}; --sim-cloud-x: ${d.cloudX}; --sim-cloud-y: ${d.cloudY}; --sim-cloud-opacity: ${d.cloudOpacity}; --sim-rain-x: ${d.rainX}; --sim-storm-scale: ${d.stormScale}; --sim-rainbow-x: ${d.rainbowX}; --sim-rainbow-y: ${d.rainbowY}; --sim-rainbow-scale: ${d.rainbowScale}; --sim-arc-opacity: ${d.arcOpacity};">
			${skyDiagramLayers()}
			<svg viewBox="0 0 560 240" width="560" height="240" aria-hidden="true" data-sim-layer="cone">
				<defs>
					<linearGradient id="rh-sim-beams" x1="0%" y1="0%" x2="100%" y2="100%">
						<stop offset="0%" stop-color="#fde68a" stop-opacity="0.52"/>
						<stop offset="65%" stop-color="#fef3c7" stop-opacity="0.22"/>
						<stop offset="100%" stop-color="#fef3c7" stop-opacity="0"/>
					</linearGradient>
					<filter id="rh-cone-blur" x="-30%" y="-30%" width="160%" height="160%">
						<feGaussianBlur stdDeviation="10" />
					</filter>
				</defs>
				<polygon points="${d.conePoints}" fill="url(#rh-sim-beams)" filter="url(#rh-cone-blur)" data-sim-cone />
			</svg>
			<svg viewBox="0 0 560 240" width="560" height="240" role="img" aria-label="Preview of minimum conditions for a ${desc.threshold}% notification threshold: sun angle ${desc.maxSunAngleDeg} degrees, ${desc.clearSkyMinPct}% sun-side clear sky, rain within ${desc.rainDistanceMi} miles" data-sim-overlay>
				<line x1="${d.rayStartX}" y1="${d.rayStartY}" x2="${d.rayEndX}" y2="${d.rayEndY}" stroke="#d97706" stroke-width="2" stroke-dasharray="7 6" opacity="0.86" data-sim-ray />
				<line x1="${d.rayEndX}" y1="${d.rayEndY}" x2="${d.reflectEndX}" y2="${d.reflectEndY}" stroke="#0284c7" stroke-width="2" stroke-dasharray="6 5" opacity="0.78" data-sim-reflect />
				<line x1="${d.refX1}" y1="${d.refY}" x2="${d.refX2}" y2="${d.refY}" stroke="#b45309" stroke-width="1.4" stroke-dasharray="4 4" opacity="0.55" data-sim-ref />
				<path d="${d.arcPath}" fill="none" stroke="#ea580c" stroke-width="2" stroke-linecap="round" opacity="0.92" data-sim-angle-arc />
				<circle cx="${d.rayEndX}" cy="${d.rayEndY}" r="4" fill="#ffffff" stroke="#c2410c" stroke-width="2" data-sim-viewer />
				<text x="${d.rayEndX}" y="${d.rayEndY + 17}" fill="#7c2d12" font-size="11.5" font-weight="700" text-anchor="middle">You</text>
				<circle cx="${d.reflectEndX}" cy="${d.reflectEndY}" r="3.5" fill="#0284c7" stroke="#ffffff" stroke-width="1.5" data-sim-rain-hit />
				<text x="${d.angleTextX}" y="${d.angleTextY}" fill="#9a3412" font-size="15.5" font-weight="800" text-anchor="end" data-sim-angle-text>${desc.maxSunAngleDeg}°</text>
			</svg>
		</div>
		<dl data-threshold-bars>
			<div style="--bar-pct: ${desc.cloudBarPct}%; --bar-color: #d99b38;">
				<dt>Sun Clear</dt>
				<dd data-sim-cloud-label>${desc.cloudLabel}</dd>
			</div>
			<div style="--bar-pct: ${desc.sunBarPct}%; --bar-color: #f59e0b;">
				<dt>Sun Angle</dt>
				<dd data-sim-sun-label>${desc.sunLabel}</dd>
			</div>
			<div style="--bar-pct: ${desc.rainBarPct}%; --bar-color: #0ea5e9;">
				<dt>Rain Range</dt>
				<dd data-sim-rain-label>${desc.rainLabel}</dd>
			</div>
		</dl>
	</div>`;
}

/** @param {RainbowData} data */
function notificationsSection({ coords, assessment, user, vapidPublicKey, values = {}, scoreThreshold = SCORE_THRESHOLD_DEFAULT, maxAngle, altitudeM, rainRadiusMi, maxSunCloudPct, minRainProbPct }) {
	if (!coords || !assessment || !vapidPublicKey) {
		return html``;
	}
	const desc = describeScoreThreshold(scoreThreshold);
	return html`<section id="notifications" tabindex="-1" aria-labelledby="rainbow-notifications-heading" data-notifications>
		<div class="card" data-notifications-card>
			<div data-notifications-header>
				<div data-notifications-copy>
					<span data-notifications-icon>${bellIcon}</span>
					<div>
						<h2 id="rainbow-notifications-heading">Notifications</h2>
						<p>Scanning your sky every 5 min during Rainbow Hour</p>
					</div>
				</div>
				${user
		? pushSubscription({
			action: paths.rainbowPush,
			returnTo: paths.rainbow,
			vapidPublicKey,
			label: 'Enable Rainbow Hour Notifications',
		})
		: html`<a href="${paths.login}?returnTo=${encodeURIComponent(paths.rainbow)}" class="btn" data-primary-cta>Enable Rainbow Hour Notifications</a>`}
			</div>
			${user && html`<p role="status" aria-label="Browser features" data-browser-status></p>`}
			<rainbow-threshold>
				<form method="get" action="${paths.rainbow}" data-target="#main" data-threshold-form aria-label="Notification sensitivity">
				<input type="hidden" name="lat" value="${values.lat || String(coords.latitude)}" />
				<input type="hidden" name="lon" value="${values.lon || String(coords.longitude)}" />
				${hiddenForecastSettings(values, {
		maxSunAngle: maxAngle,
		altitudeM,
		rainRadiusMi,
		maxSunCloudPct,
		minRainProbPct,
	}, ['threshold'])}
				<h3>Notify me at Rainbow Score</h3>
				<div data-threshold-readout>
					<output for="score-threshold" data-threshold-output>${scoreThreshold}%+</output>
					<span data-threshold-tier>${sparkleIcon} <span>${desc.tierLabel}</span></span>
				</div>
				<p data-threshold-hint>${desc.frequencyHint}</p>
				${thresholdDiagramSvg(desc)}
				<div data-slider-wrap>
					<label for="score-threshold" class="sr-only">Minimum rainbow score for notifications</label>
					<input id="score-threshold" name="threshold" type="range" min="${SCORE_THRESHOLD_MIN}" max="${SCORE_THRESHOLD_MAX}" step="${SCORE_THRESHOLD_STEP}" value="${scoreThreshold}" aria-valuetext="${scoreThreshold}% — ${desc.tierLabel}" />
					<div data-slider-scale aria-hidden="true"><span>0%</span><span>100%</span></div>
				</div>
				<div data-threshold-presets role="group" aria-label="Score presets">
					${SCORE_THRESHOLD_PRESETS.map((preset) => {
		const isCurrent = scoreThreshold === preset.value;
		return html`<a href="${rainbowHref(values, { threshold: String(preset.value) })}" data-preset="${preset.value}" data-target="#main"${isCurrent ? html` aria-current="true"` : html``}>${preset.label} ${preset.value}%</a>`;
	})}
				</div>
				<button type="submit" class="btn btn--outline" data-nojs-only>Save notification threshold</button>
				</form>
			</rainbow-threshold>
		</div>
	</section>`;
}

/** @param {number} distanceMi */
function formatDistanceLabel(distanceMi) {
	if (distanceMi < 0.5) { return 'Within 1 mi'; }
	const rounded = distanceMi < 10 ? distanceMi.toFixed(1) : String(Math.round(distanceMi));
	return `~${rounded} mi away`;
}

/** @param {RainbowPost} post @param {RainbowData['locations']} locations */
function photoMetadataList(post, locations) {
	const hasLocation = post.latitude !== null && post.longitude !== null;
	const hasTakenAt = Boolean(post.takenAt);
	if (!hasLocation && !hasTakenAt) { return html``; }
	const lat = post.latitude ?? 0;
	const lon = post.longitude ?? 0;
	const coordsHref = `${paths.rainbow}?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`;
	return html`<ul class="list-plain" data-photo-meta aria-label="Photo details">
		${hasLocation && html`<li>Location: <a href="${coordsHref}" data-target="#main">${renderRainbowLocation(lat, lon, locations, 4)}</a></li>`}
		${hasTakenAt && post.takenAt && html`<li>Taken <time${hasTimezoneOffset(post.takenAt) && html` data-local-time="datetime"`} datetime="${post.takenAt}">${formatTakenAtDisplay(post.takenAt)}</time></li>`}
	</ul>`;
}

/**
 * @param {RainbowPost} post
 * @param {{ values: RainbowValues, viewer: RainbowData['user'], locations?: RainbowData['locations'], single?: boolean, returnTo?: 'feed' | 'post', returnPostId?: string, feedBefore?: string, feedPageSize?: string, threadPrev?: boolean, threadNext?: boolean, masonryCard?: boolean, timeOptions?: import('../../../shared/templates/relative-time.js').RelativeTimeOptions }} options
 */
function rainbowPostCard(post, { values, viewer, locations, single = false, returnTo = 'feed', returnPostId, feedBefore, feedPageSize, threadPrev = false, threadNext = false, masonryCard = false, timeOptions }) {
	const isSignedIn = Boolean(viewer);
	const canDelete = Boolean(viewer && (viewer.id === post.userId || viewer.is_owner === 1));
	const actionReturnTo = single ? 'post' : returnTo;
	const actionReturnPostId = single ? post.id : returnPostId;
	const permalink = rainbowHref(values, { post: post.id });
	const replyParams = new URLSearchParams();
	if (actionReturnTo === 'post' && actionReturnPostId) {
		replyParams.set('post', actionReturnPostId);
	} else {
		if (feedBefore) { replyParams.set('before', feedBefore); }
		if (feedPageSize) { replyParams.set('pageSize', feedPageSize); }
	}
	replyParams.set('replyTo', post.id);
	const replyHref = rainbowHref(values, Object.fromEntries(replyParams));
	const sunBadge = assessPhotoSunAngle(post);
	const hasDistance = typeof post.distanceMi === 'number';
	const lightboxExif = post.photoExif || post.takenAt
		? { ...post.photoExif, ...(post.takenAt ? { takenAt: post.takenAt } : {}) }
		: null;
	const lightboxLocation = post.latitude !== null && post.longitude !== null
		? lookupGeoLocation(post.latitude, post.longitude, locations, 4)
		: null;
	let returnHref = rainbowHref(values, {
		...(feedBefore ? { before: feedBefore } : {}),
		...(feedPageSize ? { pageSize: feedPageSize } : {}),
	});
	if (actionReturnTo === 'post' && actionReturnPostId) {
		returnHref = rainbowHref(values, { post: actionReturnPostId });
	}
	return html`<article id="post-${post.id}" data-post="${post.id}"${threadPrev && html` data-thread-prev`}${threadNext && html` data-thread-next`}${masonryCard && html` data-masonry-card`}>
		<div data-post-avatar>
			${postAvatar({ senderName: post.senderName, senderIsOwner: post.senderIsOwner, lazy: true })}
			${threadNext && html`<span data-thread-line aria-hidden="true"></span>`}
		</div>
		<div data-post-content>
			<header>
				<div data-post-byline>
					${postAuthor({ senderName: post.senderName, senderIsOwner: post.senderIsOwner })}
					<div data-post-submeta>
						<a href="${permalink}" data-target="#main">${postTime(post.createdAt, timeOptions)}</a>
						${hasDistance && post.distanceMi !== undefined && html`<span data-distance>${formatDistanceLabel(post.distanceMi)}</span>`}
					</div>
				</div>
				${canDelete && rainbowDeleteControl(post, { returnHref })}
			</header>
			${post.content && html`<p data-post-body>${linkify(post.content)}</p>`}
			${post.photoMime && html`<div data-photo-stage>
				${imageLightboxFigure({
		id: post.id,
		src: rainbowMediaSrc(post.id),
		alt: post.photoAlt,
		width: post.photoWidth,
		height: post.photoHeight,
		exif: lightboxExif,
		location: lightboxLocation,
		closeHref: `#post-${post.id}`,
	})}
				${sunBadge && html`<p data-rainbow-badge>
					<strong>${sunBadge.label}</strong>
					<span>${sunBadge.detail}</span>
				</p>`}
			</div>`}
			${!post.photoMime && sunBadge && html`<p data-rainbow-badge>
				<strong>${sunBadge.label}</strong>
				<span>${sunBadge.detail}</span>
			</p>`}
			${photoMetadataList(post, locations)}
			<footer>
				${replyControl({
		href: replyHref,
		postId: post.id,
		replyCount: post.replyCount,
		returnTo: actionReturnTo,
		returnPostId: actionReturnPostId,
	})}
				${isSignedIn && rainbowLikeControl(post, { returnHref })}
			</footer>
		</div>
	</article>`;
}

/**
 * @param {RainbowPost} post
 * @param {{ values: RainbowValues, viewer: RainbowData['user'], locations?: RainbowData['locations'], isReply?: boolean, returnTo?: 'feed' | 'post', returnPostId?: string, feedBefore?: string, feedPageSize?: string, hasNextSibling?: boolean, masonryCard?: boolean, timeOptions?: import('../../../shared/templates/relative-time.js').RelativeTimeOptions }} options
 * @returns {import('../../../shared/html.js').Raw}
 */
function rainbowThreadItem(post, options) {
	const replies = post.replies ?? [];
	const hasMoreReplies = Boolean(post.hasMoreReplies) && replies.length === 0;
	const threadPrev = Boolean(options.isReply);
	const threadNext = replies.length > 0 || hasMoreReplies || Boolean(options.hasNextSibling);
	const isThreaded = Boolean((post.replies?.length ?? 0) > 0 || post.hasMoreReplies);
	const useMasonryCard = Boolean(options.masonryCard && !isThreaded);
	return html`<li>
		${rainbowPostCard(post, { ...options, masonryCard: useMasonryCard, threadPrev, threadNext })}
		${replies.length ? html`<ol class="list-plain" aria-label="Replies to ${post.senderName}" data-post-replies>
			${replies.map((reply, index) => {
		return rainbowThreadItem(reply, {
			...options,
			isReply: true,
			masonryCard: false,
			hasNextSibling: index < replies.length - 1 || Boolean(options.hasNextSibling),
		});
	})}
		</ol>` : html``}
		${hasMoreReplies && html`<div data-thread-continue${options.hasNextSibling && html` data-thread-next`}>
			<div data-thread-continue-rail aria-hidden="true"><span data-thread-line></span></div>
			<a href="${rainbowHref(options.values, { post: post.id })}" data-target="#main">Continue this thread</a>
		</div>`}
	</li>`;
}

/** @param {RainbowData} data */
function photoComposeForm(data) {
	const values = data.values ?? {};
	const postValues = data.postValues ?? {};
	const isReplying = Boolean(data.replyToPost);
	const defaultReturnTo = data.selectedPost ? 'post' : 'feed';
	const defaultReturnPostId = data.selectedPost?.id ?? '';
	const returnTo = isReplying
		? (data.replyReturnTo ?? defaultReturnTo)
		: defaultReturnTo;
	const returnPostId = isReplying
		? (data.replyReturnPostId ?? defaultReturnPostId)
		: defaultReturnPostId;
	const hasLocation = Boolean(postValues.latitude || postValues.longitude);
	const postLat = parseCoordinate(postValues.latitude, 90);
	const postLon = parseCoordinate(postValues.longitude, 180);
	const hasValidPostCoords = postLat !== null && postLon !== null;
	const hasTakenAt = Boolean(postValues.takenAt);
	const usePhotoLocationChecked = Boolean(postValues.usePhotoLocation);
	const usePhotoDateChecked = postValues.usePhotoDate ?? true;
	const includeExifChecked = postValues.includeExif ?? true;
	let formLabel = 'Post a Rainbow Photo';
	if (isReplying) {
		formLabel = data.replyToPost?.senderName ? `Reply to ${data.replyToPost.senderName}` : 'Reply';
	}
	const messageLabel = isReplying ? 'Write your reply' : 'Short message';
	const submitLabel = isReplying ? 'Reply' : 'Post rainbow photo';
	const mediaLabel = isReplying ? 'Photo (optional)' : 'Rainbow photo';
	const hasError = Boolean(data.postError && data.openCompose);
	const prefix = 'rainbow-photo';

	return html`<post-composer accept-types="${rainbowPhotoAccept}" error-selector="#compose-error, #rainbow-photos-error, [data-form-error]">
		<form method="post" action="${paths.rainbow}" enctype="multipart/form-data" data-target="#main" data-no-enhance data-composer aria-label="${formLabel}">
			<input type="hidden" name="composer" value="modal" />
			<input type="hidden" name="replyTo" value="${isReplying ? (data.replyToPost?.id ?? '') : ''}" />
			<input type="hidden" name="returnTo" value="${returnTo}" />
			<input type="hidden" name="returnPostId" value="${returnPostId}" />
			<input type="hidden" name="metadataMode" value="${postValues.metadataMode ?? 'server'}" />
			<input type="hidden" name="forecastUrl" value="${rainbowHref(values, {
		...(!data.selectedPost && data.feedBefore ? { before: data.feedBefore } : {}),
		...(data.feedPageSize ? { pageSize: data.feedPageSize } : {}),
	})}" />

			${mediaPicker({ prefix, label: mediaLabel, accept: rainbowPhotoAccept, hint: rainbowPhotoHint })}
			<div data-composer-fields data-media-alt>
				<label for="${prefix}-alt">Alt text</label>
				<input id="${prefix}-alt" name="alt" type="text" maxlength="${RAINBOW_MAX_ALT_LENGTH}" placeholder="Describe the rainbow photo" value="${postValues.alt ?? ''}" />
			</div>
			<div data-composer-fields data-media-image-options>
				<label data-exif-option>
					<input id="${prefix}-include-exif" type="checkbox" name="includeExif" value="1"${includeExifChecked && html` checked`} />
					<span>Include camera &amp; exposure details in photo viewer</span>
				</label>
				<p data-hint>Shows camera, lens, focal length, aperture, shutter speed, and ISO when available. Uncheck to exclude them.</p>
			</div>
			${uploadFeedback(prefix, true)}

			<div data-composer-fields>
				<label for="${prefix}-message">${messageLabel}</label>
				<textarea id="${prefix}-message" name="content" rows="3" maxlength="${RAINBOW_MAX_MESSAGE_LENGTH}" placeholder="${isReplying ? 'Write your reply…' : 'Where and how bright was it?'}"${hasError && html` aria-describedby="compose-error" aria-invalid="true"`}>${postValues.content ?? ''}</textarea>
			</div>

			<div data-photo-metadata${isReplying && html` hidden`}>
				<p role="status" data-exif-status></p>
				<fieldset data-post-location>
					<legend>Location (optional)</legend>
					<p data-hint data-js-only>Auto-filled from your photo’s metadata when available. Edit either coordinate or remove location below.</p>
					<p data-hint data-nojs-only>Enter coordinates manually, or opt in below to attach your photo’s GPS location.</p>
					<div data-coord-inputs>
						<div>
							<label for="rainbow-post-lat">Photo latitude</label>
							<input id="rainbow-post-lat" name="latitude" type="number" step="any" min="-90" max="90" inputmode="decimal" value="${postValues.latitude ?? ''}" />
						</div>
						<div>
							<label for="rainbow-post-lon">Photo longitude</label>
							<input id="rainbow-post-lon" name="longitude" type="number" step="any" min="-180" max="180" inputmode="decimal" value="${postValues.longitude ?? ''}" />
						</div>
					</div>
					<p data-post-location-preview${!hasValidPostCoords && html` hidden`}>Place: <geo-location endpoint="${paths.geocode}" precision="4"${hasValidPostCoords ? html` latitude="${String(postLat)}" longitude="${String(postLon)}"` : html``}></geo-location></p>
					<div data-metadata-actions data-js-only>
						<button type="button" class="btn btn--outline" data-use-current-location>Use my location</button>
						<button type="button" class="btn btn--outline" data-remove-location${!hasLocation && html` hidden`}>Remove location</button>
					</div>
					<label data-nojs-only data-nojs-metadata-option>
						<input type="checkbox" name="usePhotoLocation" value="1"${usePhotoLocationChecked && html` checked`} />
						Attach location from photo metadata
					</label>
				</fieldset>

				<div data-post-datetime>
					<label for="rainbow-post-taken">Date and time taken (optional)</label>
					<input id="rainbow-post-taken" name="takenAt" type="datetime-local" value="${postValues.takenAt ?? ''}" />
					<input type="hidden" name="takenAtOffset" value="${postValues.takenAtOffset ?? ''}" />
					<button type="button" class="btn btn--outline" data-clear-taken-at data-js-only${!hasTakenAt && html` hidden`}>Clear date and time</button>
					<label data-nojs-only data-nojs-metadata-option>
						<input type="checkbox" name="usePhotoDate" value="1"${usePhotoDateChecked && html` checked`} />
						Attach date and time from photo metadata
					</label>
				</div>
			</div>

			<button type="submit" class="btn" data-composer-submit>${submitLabel}</button>
		</form>
	</post-composer>`;
}

/** @param {RainbowData} data */
function photosSection(data) {
	const { user, values = {}, coords, locations, notice, postError, feedFilter } = data;
	const timeOptions = { timeZone: data.timeZone, nowMs: data.nowMs };
	const isSignedIn = Boolean(user);
	const canPost = Boolean(user && user.email_verified === 1);
	const backHref = rainbowHref(values);
	const composeHref = rainbowHref(values, {
		...(data.selectedPost ? { post: data.selectedPost.id } : {}),
		...(!data.selectedPost && data.feedBefore ? { before: data.feedBefore } : {}),
		...(data.feedPageSize ? { pageSize: data.feedPageSize } : {}),
		compose: '1',
	});

	if (data.selectedPost) {
		const selected = data.selectedPost;
		const ancestors = data.replyAncestors ?? [];
		const replies = data.selectedPostReplies ?? [];
		return html`<section id="photos" tabindex="-1" aria-labelledby="rainbow-photos-heading" data-rainbow-photos>
			<div class="card" data-photos-header>
				<div>
					<h2 id="rainbow-photos-heading">Rainbow Photo Thread</h2>
					<p><a href="${backHref}" data-target="#main">Back to Rainbow Hour</a></p>
				</div>
				${canPost && html`<a href="${composeHref}" class="btn" data-primary-cta data-compose-trigger>${cameraIcon} <span>Post a Rainbow Photo</span></a>`}
			</div>
			${notice && html`<p role="status" data-photos-notice>${notice}</p>`}
			${postError && !data.openCompose && html`<p id="rainbow-photos-error" role="alert" data-form-error>${postError}</p>`}
			<div class="card" data-post-thread>
				${ancestors.map((ancestor, index) => {
		return rainbowPostCard(ancestor, {
			values,
			viewer: user ?? null,
			locations,
			returnTo: 'post',
			returnPostId: selected.id,
			threadPrev: index > 0,
			threadNext: true,
			timeOptions,
		});
	})}
				${rainbowPostCard(selected, {
		values,
		viewer: user ?? null,
		locations,
		single: true,
		threadPrev: ancestors.length > 0,
		threadNext: replies.length > 0,
		timeOptions,
	})}
				${replies.length ? html`<ol class="list-plain" aria-label="Replies" data-post-replies>
					${replies.map((reply, index) => {
		return rainbowThreadItem(reply, {
			values,
			viewer: user ?? null,
			locations,
			isReply: true,
			returnTo: 'post',
			returnPostId: selected.id,
			hasNextSibling: index < replies.length - 1,
			timeOptions,
		});
	})}
				</ol>` : html``}
			</div>
		</section>`;
	}

	const posts = data.posts ?? [];
	const nearbyPosts = data.nearbyPosts ?? [];
	const nearbyIds = new Set(nearbyPosts.map((post) => { return post.id; }));
	const showOnlyNearby = feedFilter === 'nearby' && Boolean(coords);
	const showOnlyRecent = feedFilter === 'recent' && Boolean(coords);
	const activeTab = showOnlyRecent || (!showOnlyNearby && nearbyPosts.length === 0) ? 'recent' : 'nearby';
	const otherPosts = !showOnlyRecent && nearbyPosts.length ? posts.filter((post) => { return !nearbyIds.has(post.id); }) : posts;
	const isOnboardingMasonry = !coords;
	const pagination = data.photosPagination;
	let unverifiedNotice = html``;
	if (user && user.email_verified !== 1) {
		unverifiedNotice = user.email
			? html`<p role="status" data-photos-notice>Confirm the email code sent to ${user.email} before posting rainbow photos or replies. <a href="${paths.login}?checkEmail=1&amp;returnTo=${encodeURIComponent(paths.rainbow)}">Enter email code</a></p>`
			: html`<p role="status" data-photos-notice>Add and verify an email address before posting rainbow photos or replies. <a href="${paths.profile}?returnTo=${encodeURIComponent(paths.rainbow)}">Verify an email address</a></p>`;
	}
	const emptyFeed = pagination?.newestHref
		? html`<p class="card" data-empty-feed>No older rainbow photos found.</p>`
		: html`<p class="card" data-empty-feed>No rainbow photos yet. ${canPost ? 'Be the first to share one!' : 'Check back after the next shower.'}</p>`;

	let feedMarkup = emptyFeed;
	if (showOnlyRecent) {
		feedMarkup = posts.length > 0
			? html`<ol class="list-plain" aria-label="Rainbow photos" data-feed-list>
				${posts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, locations, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, timeOptions }); })}
			</ol>`
			: emptyFeed;
	} else if (showOnlyNearby) {
		feedMarkup = nearbyPosts.length > 0
			? html``
			: html`<p class="card" data-empty-feed>No sightings within ${data.nearbyRadiusMi ?? RAIN_RADIUS_DEFAULT_MI} mi in the last 7 days. <a href="${rainbowHref(values, { feed: 'recent', before: undefined })}" data-target="#main">View most recent sightings</a></p>`;
	} else if (nearbyPosts.length > 0 && otherPosts.length > 0) {
		feedMarkup = html`<div data-all-sightings>
			<h3>More rainbow photos</h3>
			<ol class="list-plain" aria-label="Rainbow photos" data-feed-list>
				${otherPosts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, locations, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, timeOptions }); })}
			</ol>
		</div>`;
	} else if (nearbyPosts.length > 0) {
		feedMarkup = html``;
	} else if (posts.length > 0) {
		feedMarkup = html`<ol class="list-plain" aria-label="Rainbow photos" data-feed-list>
			${posts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, locations, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, masonryCard: isOnboardingMasonry, timeOptions }); })}
		</ol>`;
	}

	const nearbyTabHref = rainbowHref(values, { feed: 'nearby', before: undefined });
	const recentTabHref = rainbowHref(values, { feed: 'recent', before: undefined });

	return html`<section id="photos" tabindex="-1" aria-labelledby="rainbow-photos-heading" data-rainbow-photos${isOnboardingMasonry ? html` data-masonry="true"` : html``}>
		<div${coords ? html` class="card"` : html``} data-photos-header>
			<div>
				<h2 id="rainbow-photos-heading">${isOnboardingMasonry ? html`${sightingsIcon} <span>Recent Sky Sightings</span>` : 'Community Sightings'}</h2>
				${coords ? html`<p>${canPost ? 'Spotted a rainbow?' : 'Recent sightings shared by the community.'}</p>` : html``}
			</div>
			${canPost ? html`<a href="${composeHref}" class="btn" data-primary-cta data-compose-trigger>${cameraIcon} <span>Post a Rainbow Photo</span></a>` : html``}
			${!isSignedIn && coords ? html`<a href="${paths.login}?returnTo=${encodeURIComponent(backHref)}" class="btn" data-primary-cta>Sign in to share</a>` : html``}
		</div>
		${coords && !data.feedBefore && html`<nav aria-label="Photo feed filter" data-feed-tabs>
			<a href="${nearbyTabHref}" data-target="#main"${activeTab === 'nearby' ? html` aria-current="page"` : html``}>Nearby</a>
			<a href="${recentTabHref}" data-target="#main"${activeTab === 'recent' ? html` aria-current="page"` : html``}>Most Recent</a>
		</nav>`}
		${!isSignedIn && !coords && html`<p data-signin-hint><a href="${paths.login}?returnTo=${encodeURIComponent(backHref)}">Sign in</a> to post a rainbow photo, like sightings, or reply.</p>`}
		${unverifiedNotice}
		${notice && html`<p role="status" data-photos-notice>${notice}</p>`}
		${postError && !data.openCompose && html`<p id="rainbow-photos-error" role="alert" data-form-error>${postError}</p>`}
		${!showOnlyRecent && nearbyPosts.length > 0 && html`<div data-nearby-sightings>
			<h3>Nearby sightings${data.nearbyRadiusMi ? ` (within ${data.nearbyRadiusMi} mi)` : ''}</h3>
			<ol class="list-plain" aria-label="Nearby rainbow photos" data-nearby-list>
				${nearbyPosts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, locations, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, timeOptions }); })}
			</ol>
		</div>`}
		${feedMarkup}
		${!showOnlyNearby && (pagination?.newestHref || pagination?.olderHref) && html`<nav aria-label="Photo pages" data-pagination>
			${pagination.newestHref && html`<a href="${pagination.newestHref}" data-target="#main">Newest photos</a>`}
			${pagination.olderHref && html`<a href="${pagination.olderHref}" data-target="#main">Older photos</a>`}
		</nav>`}
	</section>`;
}

/** @param {RainbowData} [data] */
export function rainbowHourFragment(data = {}) {
	const { coords, assessment, locations } = data;
	const accepted = Boolean(coords && assessment);
	const maxAngle = data.maxAngle ?? assessment?.maxAltitudeDeg;
	const altitudeM = data.altitudeM !== undefined ? data.altitudeM : (assessment?.preferences?.altitudeM ?? null);
	const rainRadiusMi = data.rainRadiusMi ?? assessment?.preferences?.rainRadiusMi ?? RAIN_RADIUS_DEFAULT_MI;
	const maxSunCloudPct = data.maxSunCloudPct ?? assessment?.preferences?.maxSunCloudPct ?? MAX_SUN_CLOUD_DEFAULT_PCT;
	const minRainProbPct = data.minRainProbPct ?? assessment?.preferences?.minRainProbPct ?? MIN_RAIN_PROB_DEFAULT_PCT;
	const scoreThreshold = data.scoreThreshold ?? SCORE_THRESHOLD_DEFAULT;
	const autoElevationM = assessment?.viewpoint?.autoElevationM ?? null;
	const skyState = assessment ? skyTheme(assessment.state) : 'default';

	return html`<rainbow-hour${accepted && coords && maxAngle !== undefined
		? html` data-lat="${String(coords.latitude)}" data-lon="${String(coords.longitude)}" data-max-angle="${String(maxAngle)}" data-rain-radius="${String(rainRadiusMi)}" data-max-cloud="${String(maxSunCloudPct)}" data-min-rain-prob="${String(minRainProbPct)}" data-threshold="${String(scoreThreshold)}"${altitudeM !== null ? html` data-alt="${String(altitudeM)}"` : html``}${autoElevationM !== null ? html` data-auto-elev="${String(autoElevationM)}"` : html``}`
		: html``}><article data-rainbow data-sky="${skyState}">
		<div data-header-shell>
			<header data-app-header>
				<a href="${paths.rainbow}" data-brand-lockup>
					<img src="./icon.svg" alt="" width="44" height="44" />
					<h1>Rainbow Hour</h1>
				</a>
				${sectionNav(data)}
				${coords
		? html`<a href="#location-controls" data-coords>${pinIcon} <span>${renderRainbowLocation(coords.latitude, coords.longitude, locations)}</span></a>`
		: html`<a href="#forecast" data-header-compass aria-label="Check your sky">${compassIcon}</a>`}
			</header>
		</div>
		${forecastSection(data)}
		${notificationsSection({ ...data, maxAngle: maxAngle ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG, scoreThreshold })}
		${photosSection(data)}
		<footer data-app-notes>
			<p>Forecasts come from Open-Meteo across directional sun and antisolar bearings during your Rainbow Hour window. Alert locations are rounded to ~1 km and stored only while notifications are enabled. Place names © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</p>
			<p><a href="${paths.apps}">All apps</a> · <a href="${paths.rainbowDocs}">About Rainbow Hour</a></p>
		</footer>
	</article>
	${data.user && data.user.email_verified === 1 && composeDialog({
		title: data.replyToPost ? 'Reply' : 'Post a Rainbow Photo',
		closeHref: data.selectedPost
			? rainbowHref(data.values, { post: data.selectedPost.id })
			: rainbowHref(data.values, {
				...(data.feedBefore ? { before: data.feedBefore } : {}),
				...(data.feedPageSize ? { pageSize: data.feedPageSize } : {}),
			}),
		open: Boolean(data.openCompose),
		replyToPost: data.replyToPost,
		mediaSrcFor: rainbowMediaSrc,
		timeOptions: { timeZone: data.timeZone, nowMs: data.nowMs },
		error: data.postError,
		body: photoComposeForm(data),
		attrs: html` compose-title="Post a Rainbow Photo" reply-title="Reply" compose-submit="Post rainbow photo" reply-submit="Reply"`,
	})}
	${imageLightbox({ id: 'rainbow-image-lightbox', scope: '[data-rainbow-photos]' })}
	</rainbow-hour>`;
}

/** @param {RainbowData} [data] */
export function rainbowHourPage(data = {}) {
	return layout({
		title: 'Rainbow Hour',
		path: paths.rainbow,
		app: 'rainbow-hour',
		user: data.user,
		description: 'Spot real rainbow chances using a 0–100% sky score, directional rain & sun-side cloud forecasts, reactive push alert thresholds, and community sightings.',
		body: rainbowHourFragment(data),
		head: html`
			<link rel="preload" as="font" type="font/woff2" href="${paths.fontDisplay}" crossorigin />
			<link rel="preload" as="font" type="font/woff2" href="${paths.fontSans}" crossorigin />
			<link rel="stylesheet" href="${paths.postLike}styles.css" />
			<link rel="stylesheet" href="${paths.postComposer}styles.css" />
			<link rel="stylesheet" href="${paths.composeDialog}styles.css" />
			<link rel="stylesheet" href="${paths.geoLocation}styles.css" />
			<link rel="stylesheet" href="${paths.imageLightbox}styles.css" />
			<link rel="stylesheet" href="${paths.relativeTime}styles.css" />
			<meta name="theme-color" content="#ebf4ff" />`,
		scripts: html`<script type="module" src="./app.js" data-service-worker="./sw.js"></script>`,
	});
}
