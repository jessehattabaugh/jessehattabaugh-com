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
	METERS_TO_FEET,
	formatMaxAngleHint,
	formatRainRadiusHint,
	formatMaxSunCloudHint,
	formatMinRainProbHint,
	formatAltitudeHint,
} from '../../../shared/rainbow-hour/rainbow.js';
/** @import { RainbowPost } from './data.js' */

/**
 * @typedef {object} RainbowValues
 * @property {string} [lat]
 * @property {string} [lon]
 * @property {string} [maxAngle]
 * @property {string} [alt]
 * @property {string} [rainRadius]
 * @property {string} [maxCloud]
 * @property {string} [minRainProb]
 * @property {string} [threshold]
 * @property {string} [feed]
 */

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
 * Build a Rainbow Hour URL preserving any active forecast query parameters.
 * @param {RainbowValues} [values]
 * @param {Record<string, string | undefined>} [extra]
 */
export function rainbowHref(values = {}, extra = {}) {
	const params = new URLSearchParams();
	for (const key of /** @type {const} */ (['lat', 'lon', 'maxAngle', 'alt', 'rainRadius', 'maxCloud', 'minRainProb', 'threshold', 'feed'])) {
		const val = values[key];
		if (val) { params.set(key, val); }
	}
	for (const [key, val] of Object.entries(extra)) {
		if (val !== undefined && val !== '') { params.set(key, val); }
	}
	return params.size ? `${paths.rainbow}?${params}` : paths.rainbow;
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

/** @param {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment['state']} state */
function skyArtwork(state) {
	if (state === 'rainbow') {
		return html`<img src="./rainbow.svg" alt="Vibrant rainbow arching across a bright sunlit sky with rain clouds" width="480" height="280" fetchpriority="high" data-sky-art />`;
	}
	if (state === 'too-cloudy') {
		return html`<img src="./too-cloudy.svg" alt="Sun peeking behind thick clouds blocking beams from reaching nearby rain, leaving only a faint dashed rainbow outline" width="480" height="280" fetchpriority="high" data-sky-art />`;
	}
	if (state === 'rain-soon') {
		return html`<img src="./rain-clouds.svg" alt="Muted gray rain clouds dropping steady rain across an overcast sky" width="480" height="280" fetchpriority="high" data-sky-art />`;
	}
	return html`<img src="./clear-sky.svg" alt="Bright blue sky with fluffy white clouds and no rain" width="480" height="280" fetchpriority="high" data-sky-art />`;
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
function skyChecksSummary(assessment) {
	const { sunCorridor, rainCurtain, viewpoint } = assessment;
	if (!sunCorridor || !rainCurtain || !viewpoint) {
		return html``;
	}
	const cloudBaseFt = Math.round(rainCurtain.cloudBaseM * METERS_TO_FEET);
	const elevFt = Math.round(viewpoint.observerElevationM * METERS_TO_FEET);

	let rainLocationText = `No rain detected out to ~${rainCurtain.distanceMi} mi.`;
	if (rainCurtain.hasVisibleRain || rainCurtain.hiddenByCurvature) {
		rainLocationText = rainCurtain.sourceRole === 'observer'
			? `Rain near your spot (${rainCurtain.maxProbability}% chance, ${rainCurtain.precipitationMm} mm/h).`
			: `Rain ~${rainCurtain.distanceMi} mi ${assessment.direction} (${rainCurtain.maxProbability}% chance, ${rainCurtain.precipitationMm} mm/h).`;
	}

	let curveNote = `Horizon reach for rainclouds: ~${viewpoint.horizonMi} mi (${viewpoint.horizonKm} km).`;
	if (rainCurtain.hiddenByCurvature) {
		curveNote = `That distant rain under ~${rainCurtain.cloudBaseM} m clouds sits too low behind Earth’s curve; try a higher spot or higher sun (${rainCurtain.minSunForFullArchDeg}°+).`;
	} else if (rainCurtain.hasVisibleRain && !rainCurtain.fullArcFits) {
		curveNote = `A partial arc (~${rainCurtain.visibleArcHeightDeg}° tall) peeks out — a sun angle near ${rainCurtain.minSunForFullArchDeg}°+ fits a full arch under ~${rainCurtain.cloudBaseM} m clouds.`;
	} else if (rainCurtain.hasVisibleRain) {
		curveNote = `Full rainbow arch clears the curve! Horizon reach: ~${viewpoint.horizonMi} mi (${viewpoint.horizonKm} km).`;
	}

	return html`<dl data-sky-checks aria-label="Your sky check">
		<div data-pass="${sunCorridor.isClear ? 'true' : 'false'}">
			<dt>Sun side (${assessment.sunDirection}) <span data-pill>${sunCorridor.isClear ? 'Sunbeams pass!' : 'Too cloudy'}</span></dt>
			<dd>Checked ~${sunCorridor.distanceMi} mi toward the sun: <strong>${sunCorridor.blockingCloudPct}%</strong> blocking clouds (limit ${sunCorridor.maxSunCloudPct}%)${sunCorridor.directRadiationWm2 !== null ? `, ~${sunCorridor.directRadiationWm2} W/m² direct sun` : ''}.</dd>
		</div>
		<div data-pass="${rainCurtain.hasVisibleRain ? 'true' : 'false'}">
			<dt>Rain curtain (${assessment.direction}) <span data-pill>${rainCurtain.hasVisibleRain ? 'Drops ready!' : 'No visible rain'}</span></dt>
			<dd>${rainLocationText} Estimated cloud base: ~${rainCurtain.cloudBaseM} m (${cloudBaseFt.toLocaleString('en-US')} ft).</dd>
		</div>
		<div data-pass="${rainCurtain.hiddenByCurvature ? 'false' : 'true'}">
			<dt>Viewpoint &amp; Earth’s curve <span data-pill>${viewpoint.isManualAltitude ? 'Manual height' : 'Auto height'}</span></dt>
			<dd>Elevation: <strong>${viewpoint.observerElevationM} m</strong> (${elevFt.toLocaleString('en-US')} ft). ${curveNote}</dd>
		</div>
	</dl>`;
}

/** @param {RainbowData} data @param {string} submitLabel */
function manualLocationForm({ values = {}, openManual = false, maxAngle, altitudeM, rainRadiusMi, maxSunCloudPct, minRainProbPct }, submitLabel) {
	return html`<div id="manual-location" data-manual-form${openManual ? html` data-open="true"` : html``}>
		<search><form method="get" action="${paths.rainbow}" data-target="#main" aria-label="Manual location">
			<label for="lat">Latitude</label>
			<input id="lat" name="lat" type="number" step="any" min="-90" max="90" enterkeyhint="next" required value="${values.lat ?? ''}" />
			<label for="lon">Longitude</label>
			<input id="lon" name="lon" type="number" step="any" min="-180" max="180" enterkeyhint="done" required value="${values.lon ?? ''}" />
			${values.maxAngle && maxAngle !== undefined ? html`<input type="hidden" name="maxAngle" value="${String(maxAngle)}" />` : html``}
			${values.alt && altitudeM !== null && altitudeM !== undefined ? html`<input type="hidden" name="alt" value="${String(altitudeM)}" />` : html``}
			${values.rainRadius && rainRadiusMi !== undefined ? html`<input type="hidden" name="rainRadius" value="${String(rainRadiusMi)}" />` : html``}
			${values.maxCloud && maxSunCloudPct !== undefined ? html`<input type="hidden" name="maxCloud" value="${String(maxSunCloudPct)}" />` : html``}
			${values.minRainProb && minRainProbPct !== undefined ? html`<input type="hidden" name="minRainProb" value="${String(minRainProbPct)}" />` : html``}
			<button type="submit" class="btn">${submitLabel}</button>
		</form></search>
	</div>`;
}

/** @param {RainbowData & { coords: { latitude: number, longitude: number } }} data */
function tuningForm({ coords, values = {}, maxAngle, altitudeM, rainRadiusMi, maxSunCloudPct, minRainProbPct, assessment }) {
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
	const { coords, values = {} } = data;
	return html`<div data-location-controls>
		<p data-coords>Location: ${values.lat || String(coords.latitude)}°, ${values.lon || String(coords.longitude)}°</p>
		<div data-location-actions>
			<button type="button" class="btn btn--outline" data-update-location>Update from my location</button>
			<a href="#manual-location" data-manual-toggle>Manually input latitude/longitude</a>
		</div>
		<p role="status" aria-label="Location" data-location></p>
		${manualLocationForm(data, 'Update location')}
	</div>`;
}

/** @param {RainbowData} data */
function forecastSection(data) {
	const { assessment, coords, values = {}, error, openManual = false } = data;
	if (!coords) {
		return html`<section aria-label="Rainbow Hour forecast" data-forecast class="card">
			<h2>Check your sky</h2>
			<p>Rainbow Hour checks distant rain opposite the sun, cloud breaks toward the sun, cloud height, your altitude, and Earth’s curve to spot real rainbow chances.</p>
			${error && html`<p role="alert">${error}</p>`}
			<button type="button" class="btn" data-check-rainbow>Is it Rainbow Hour?</button>
			<p role="status" aria-label="Location" data-location></p>
			<p><a href="#manual-location" data-manual-toggle>Manually input latitude/longitude</a></p>
			${manualLocationForm({ ...data, values, openManual }, 'Check this location')}
		</section>`;
	}

	if (!assessment) {
		return html`<section aria-labelledby="forecast-heading" data-forecast class="card">
			<h2 id="forecast-heading">Your sky forecast</h2>
			${error && html`<p id="rainbow-error" role="alert">${error}</p>`}
			${tuningForm({ ...data, coords })}
			${locationControls({ ...data, coords })}
		</section>`;
	}

	const calculatedIso = new Date(assessment.calculatedAtMs).toISOString();
	return html`<section aria-labelledby="forecast-heading" data-forecast class="card">
		<h2 id="forecast-heading">Your sky forecast</h2>
		${skyArtwork(assessment.state)}
		<p role="status" data-verdict>${assessment.message}</p>
		${error && html`<p id="rainbow-error" role="alert">${error}</p>`}
		${assessment.state === 'rainbow' && html`<p data-direction>Turn your back to the sun (${assessment.sunDirection}) and look <strong>${assessment.direction}</strong> for a rainbow!</p>`}
		${assessment.bestMomentMs && html`<p data-best-moment>Best rainbow chance around <time data-local-time="time" datetime="${new Date(assessment.bestMomentMs).toISOString()}">${utcTime(assessment.bestMomentMs)}</time><span data-utc-label> UTC</span> — look <strong>${assessment.direction}</strong>!</p>`}
		${assessment.window && html`<p data-window>
			${assessment.isActive ? 'Current' : 'Next'} Rainbow Hour:
			${timeRange(assessment.window)}
		</p>`}
		${skyChecksSummary(assessment)}
		<p data-solar-note>${solarWindowNote(assessment)}</p>
		${assessment.state !== 'unavailable' && assessment.state !== 'no-window' && html`<p data-precip-summary>
			${assessment.hasRain
				? `Rain signal opposite the sun: up to ${assessment.maxProbability}% chance (${assessment.totalPrecipitationMm} mm/h expected).`
				: 'No visible rain signal is lining up opposite the sun during this window.'}
		</p>`}
		<p data-calculated-at>
			Calculated for <time data-local-time="datetime" datetime="${calculatedIso}">${utcDateTime(assessment.calculatedAtMs)} UTC</time> — sun height shifts daily with your latitude and the seasons.
		</p>
		<p role="status" aria-label="Sun position" data-sun></p>
		${tuningForm({ ...data, coords, assessment })}
		${locationControls({ ...data, coords })}
	</section>`;
}

/** @param {RainbowData} data */
function notificationsSection({ coords, assessment, user, vapidPublicKey, maxAngle = RAINBOW_SUN_ALT_DEFAULT_MAX_DEG }) {
	if (!coords || !assessment || !vapidPublicKey) {
		return html``;
	}
	return html`<section aria-labelledby="rainbow-notifications-heading" data-notifications class="card">
		<h2 id="rainbow-notifications-heading">Rainbow Hour notifications</h2>
		${user
			? html`
				<p>Every <strong>5 minutes</strong> during your Rainbow Hour (sun ${RAINBOW_SUN_ALT_MIN_DEG}°–${maxAngle}°), the server checks both distant rain opposite the sun and cloud breaks toward the sun. You’ll only get a ping when they line up for your altitude and radar settings above!</p>
				${pushSubscription({
					action: paths.rainbowPush,
					returnTo: paths.rainbow,
					vapidPublicKey,
					label: 'Enable Rainbow Hour Notifications',
				})}
				<p role="status" aria-label="Browser features" data-browser-status></p>
			`
			: html`
				<p>Sign in so the server can check the sky every 5 minutes during your Rainbow Hour (sun ${RAINBOW_SUN_ALT_MIN_DEG}°–${maxAngle}°) and alert you only when rain and sunbreaks actually line up.</p>
				<p><a href="${paths.login}?returnTo=${encodeURIComponent(paths.rainbow)}" class="btn btn--outline">Enable Rainbow Hour Notifications</a></p>
			`}
	</section>`;
}

/** @param {number} distanceMi */
function formatDistanceLabel(distanceMi) {
	if (distanceMi < 0.5) { return 'Within 1 mi'; }
	const rounded = distanceMi < 10 ? distanceMi.toFixed(1) : String(Math.round(distanceMi));
	return `~${rounded} mi away`;
}

/** @param {RainbowPost} post */
function photoMetadataList(post) {
	const hasLocation = post.latitude !== null && post.longitude !== null;
	const hasTakenAt = Boolean(post.takenAt);
	const hasDistance = typeof post.distanceMi === 'number';
	if (!hasLocation && !hasTakenAt && !hasDistance) { return html``; }
	const lat = post.latitude ?? 0;
	const lon = post.longitude ?? 0;
	const coordsHref = `${paths.rainbow}?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`;
	return html`<ul class="list-plain" data-photo-meta aria-label="Photo details">
		${hasDistance && post.distanceMi !== undefined && html`<li data-distance>${formatDistanceLabel(post.distanceMi)}</li>`}
		${hasLocation && html`<li>Location: <a href="${coordsHref}" data-target="#main">${lat.toFixed(4)}°, ${lon.toFixed(4)}°</a></li>`}
		${hasTakenAt && post.takenAt && html`<li>Taken <time${hasTimezoneOffset(post.takenAt) && html` data-local-time="datetime"`} datetime="${post.takenAt}">${formatTakenAtDisplay(post.takenAt)}</time></li>`}
	</ul>`;
}

/**
 * @param {RainbowPost} post
 * @param {{ values: RainbowValues, viewer: RainbowData['user'], single?: boolean, returnTo?: 'feed' | 'post', returnPostId?: string, feedBefore?: string, feedPageSize?: string, threadPrev?: boolean, threadNext?: boolean, timeOptions?: import('../../../shared/templates/relative-time.js').RelativeTimeOptions }} options
 */
function rainbowPostCard(post, { values, viewer, single = false, returnTo = 'feed', returnPostId, feedBefore, feedPageSize, threadPrev = false, threadNext = false, timeOptions }) {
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
	const lightboxExif = post.photoExif || post.takenAt
		? { ...post.photoExif, ...(post.takenAt ? { takenAt: post.takenAt } : {}) }
		: null;
	let returnHref = rainbowHref(values, {
		...(feedBefore ? { before: feedBefore } : {}),
		...(feedPageSize ? { pageSize: feedPageSize } : {}),
	});
	if (actionReturnTo === 'post' && actionReturnPostId) {
		returnHref = rainbowHref(values, { post: actionReturnPostId });
	}
	return html`<article id="post-${post.id}" data-post="${post.id}"${threadPrev && html` data-thread-prev`}${threadNext && html` data-thread-next`}>
		<div data-post-avatar>
			${postAvatar({ senderName: post.senderName, senderIsOwner: post.senderIsOwner, lazy: true })}
			${threadNext && html`<span data-thread-line aria-hidden="true"></span>`}
		</div>
		<div data-post-content>
			<header>
				${postAuthor({ senderName: post.senderName, senderIsOwner: post.senderIsOwner })}
				<a href="${permalink}" data-target="#main">${postTime(post.createdAt, timeOptions)}</a>
			</header>
			${post.content && html`<p data-post-body>${linkify(post.content)}</p>`}
			${post.photoMime && imageLightboxFigure({
				id: post.id,
				src: rainbowMediaSrc(post.id),
				alt: post.photoAlt,
				width: post.photoWidth,
				height: post.photoHeight,
				exif: lightboxExif,
				closeHref: `#post-${post.id}`,
			})}
			${sunBadge && html`<p data-rainbow-badge>
				<strong>${sunBadge.label}</strong>
				<span>${sunBadge.detail}</span>
			</p>`}
			${photoMetadataList(post)}
			<footer>
				${replyControl({
					href: replyHref,
					postId: post.id,
					replyCount: post.replyCount,
					returnTo: actionReturnTo,
					returnPostId: actionReturnPostId,
				})}
				${isSignedIn && rainbowLikeControl(post, { returnHref })}
				${canDelete && rainbowDeleteControl(post, { returnHref })}
			</footer>
		</div>
	</article>`;
}

/**
 * @param {RainbowPost} post
 * @param {{ values: RainbowValues, viewer: RainbowData['user'], isReply?: boolean, returnTo?: 'feed' | 'post', returnPostId?: string, feedBefore?: string, feedPageSize?: string, hasNextSibling?: boolean, timeOptions?: import('../../../shared/templates/relative-time.js').RelativeTimeOptions }} options
 * @returns {import('../../../shared/html.js').Raw}
 */
function rainbowThreadItem(post, options) {
	const replies = post.replies ?? [];
	const hasMoreReplies = Boolean(post.hasMoreReplies) && replies.length === 0;
	const threadPrev = Boolean(options.isReply);
	const threadNext = replies.length > 0 || hasMoreReplies || Boolean(options.hasNextSibling);
	return html`<li>
		${rainbowPostCard(post, { ...options, threadPrev, threadNext })}
		${replies.length ? html`<ol class="list-plain" aria-label="Replies to ${post.senderName}" data-post-replies>
			${replies.map((reply, index) => {
		return rainbowThreadItem(reply, {
			...options,
			isReply: true,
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
	const { user, values = {}, notice, postError } = data;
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
		return html`<section aria-labelledby="rainbow-photos-heading" data-rainbow-photos class="card">
			<div data-photos-header>
				<div>
					<h2 id="rainbow-photos-heading">Rainbow Photo Thread</h2>
					<p><a href="${backHref}" data-target="#main">Back to Rainbow Hour</a></p>
				</div>
				${canPost && html`<a href="${composeHref}" class="btn" data-compose-trigger>Post a Rainbow Photo</a>`}
			</div>
			${notice && html`<p role="status">${notice}</p>`}
			${postError && !data.openCompose && html`<p id="rainbow-photos-error" role="alert" data-form-error>${postError}</p>`}
			<div data-post-thread>
				${ancestors.map((ancestor, index) => {
		return rainbowPostCard(ancestor, {
			values,
			viewer: user ?? null,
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
	const otherPosts = nearbyPosts.length ? posts.filter((post) => { return !nearbyIds.has(post.id); }) : posts;
	const pagination = data.photosPagination;
	let unverifiedNotice = html``;
	if (user && user.email_verified !== 1) {
		unverifiedNotice = user.email
			? html`<p role="status">Confirm the email code sent to ${user.email} before posting rainbow photos or replies. <a href="${paths.login}?checkEmail=1&amp;returnTo=${encodeURIComponent(paths.rainbow)}">Enter email code</a></p>`
			: html`<p role="status">Add and verify an email address before posting rainbow photos or replies. <a href="${paths.profile}?returnTo=${encodeURIComponent(paths.rainbow)}">Verify an email address</a></p>`;
	}
	const emptyFeed = pagination?.newestHref
		? html`<p>No older rainbow photos found.</p>`
		: html`<p>No rainbow photos yet. ${canPost ? 'Be the first to share one!' : 'Check back after the next shower.'}</p>`;
	let feedMarkup = emptyFeed;
	if (nearbyPosts.length > 0 && otherPosts.length > 0) {
		feedMarkup = html`<div data-all-sightings>
			<h3>More rainbow photos</h3>
			<ol class="list-plain" aria-label="Rainbow photos" data-feed-list>
				${otherPosts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, timeOptions }); })}
			</ol>
		</div>`;
	} else if (nearbyPosts.length > 0) {
		feedMarkup = html``;
	} else if (posts.length > 0) {
		feedMarkup = html`<ol class="list-plain" aria-label="Rainbow photos" data-feed-list>
			${posts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, timeOptions }); })}
		</ol>`;
	}

	return html`<section aria-labelledby="rainbow-photos-heading" data-rainbow-photos class="card">
		<div data-photos-header>
			<div>
				<h2 id="rainbow-photos-heading">Rainbow Photos</h2>
				<p>${canPost
		? 'Spotted a rainbow? Share a photo with your sky location and capture time so others can admire it.'
		: 'See rainbow sightings shared by the community.'}</p>
			</div>
			${canPost && html`<a href="${composeHref}" class="btn" data-compose-trigger>Post a Rainbow Photo</a>`}
		</div>
		${!isSignedIn && html`<p><a href="${paths.login}?returnTo=${encodeURIComponent(backHref)}">Sign in</a> to post a rainbow photo, like sightings, or reply.</p>`}
		${unverifiedNotice}
		${notice && html`<p role="status">${notice}</p>`}
		${postError && !data.openCompose && html`<p id="rainbow-photos-error" role="alert" data-form-error>${postError}</p>`}
		${nearbyPosts.length > 0 && html`<div data-nearby-sightings>
			<h3>Nearby sightings${data.nearbyRadiusMi ? ` (within ${data.nearbyRadiusMi} mi)` : ''}</h3>
			<ol class="list-plain" aria-label="Nearby rainbow photos" data-nearby-list>
				${nearbyPosts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, timeOptions }); })}
			</ol>
		</div>`}
		${feedMarkup}
		${(pagination?.newestHref || pagination?.olderHref) && html`<nav aria-label="Photo pages" data-pagination>
			${pagination.newestHref && html`<a href="${pagination.newestHref}" data-target="#main">Newest photos</a>`}
			${pagination.olderHref && html`<a href="${pagination.olderHref}" data-target="#main">Older photos</a>`}
		</nav>`}
	</section>`;
}

function visualGuideSection() {
	return html`<section aria-labelledby="rainbow-guide-heading" data-rainbow-guide class="card">
		<h2 id="rainbow-guide-heading">How Rainbow Spotting Works</h2>
		<p>Rainbows are picky little light shows! Checking just rain at your feet misses half the magic — and sends alerts on gloomy, overcast days. Here’s how Rainbow Hour gets smarter:</p>
		<div data-guide-grid>
			<figure class="card">
				<img src="./diagram-sun-rain.svg" alt="Sun shining behind a dry observer through partly cloudy skies toward a rainbow inside a shower up to 20 miles away" width="480" height="260" loading="lazy" />
				<figcaption><strong>1. Sun behind, rain ahead!</strong> You don’t need to get wet! Rainbows pop up in showers up to ~20 miles away — as long as the sky behind you toward the sun lets golden sunbeams sneak through.</figcaption>
			</figure>
			<figure class="card">
				<img src="./diagram-earth-curve.svg" alt="Earth's curved horizon dropping low distant rain clouds down so a slightly higher sun angle fits the 42-degree rainbow arc inside them" width="480" height="260" loading="lazy" />
				<figcaption><strong>2. Earth’s curve &amp; cloud height.</strong> Faraway rain beneath low clouds curves down toward the horizon. A super-low sun aims its 42° rainbow cone over those clouds, while a slightly higher sun tucks the arch right inside the rain!</figcaption>
			</figure>
			<figure class="card">
				<img src="./diagram-altitude.svg" alt="Comparing a hilltop lookout seeing far over Earth's curve into a distant rainbow versus a shorter view from a valley floor" width="480" height="260" loading="lazy" />
				<figcaption><strong>3. Higher up = farther view!</strong> Standing on a hill, rooftop, or mountain lookout pushes the horizon back, reveals more distant rain curtains, and even lets you spot rainbows slightly below eye level.</figcaption>
			</figure>
		</div>
	</section>`;
}

/** @param {RainbowData} [data] */
export function rainbowHourFragment(data = {}) {
	const { coords, assessment } = data;
	const accepted = Boolean(coords && assessment);
	const maxAngle = data.maxAngle ?? assessment?.maxAltitudeDeg;
	const altitudeM = data.altitudeM !== undefined ? data.altitudeM : (assessment?.preferences?.altitudeM ?? null);
	const rainRadiusMi = data.rainRadiusMi ?? assessment?.preferences?.rainRadiusMi ?? RAIN_RADIUS_DEFAULT_MI;
	const maxSunCloudPct = data.maxSunCloudPct ?? assessment?.preferences?.maxSunCloudPct ?? MAX_SUN_CLOUD_DEFAULT_PCT;
	const minRainProbPct = data.minRainProbPct ?? assessment?.preferences?.minRainProbPct ?? MIN_RAIN_PROB_DEFAULT_PCT;
	const autoElevationM = assessment?.viewpoint?.autoElevationM ?? null;
	const skyState = assessment ? skyTheme(assessment.state) : 'default';

	return html`<rainbow-hour${accepted && coords && maxAngle !== undefined
		? html` data-lat="${String(coords.latitude)}" data-lon="${String(coords.longitude)}" data-max-angle="${String(maxAngle)}" data-rain-radius="${String(rainRadiusMi)}" data-max-cloud="${String(maxSunCloudPct)}" data-min-rain-prob="${String(minRainProbPct)}"${altitudeM !== null ? html` data-alt="${String(altitudeM)}"` : html``}${autoElevationM !== null ? html` data-auto-elev="${String(autoElevationM)}"` : html``}`
		: html``}><article data-rainbow data-sky="${skyState}">
		<header>
			<img src="./icon.svg" alt="" width="112" height="112" />
			<div><p>Chasing sunbeams &amp; distant showers?</p><h1>Rainbow Hour</h1>
			<p>Put the sun at your back and watch where rain and light collide.</p></div>
		</header>
		${forecastSection(data)}
		${notificationsSection({ ...data, maxAngle: maxAngle ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG })}
		${photosSection(data)}
		${visualGuideSection()}
		<p>Forecasts come from Open-Meteo using 15-minute and hourly data across directional points along the sun and antisolar bearings swept during your Rainbow Hour window. Saved alert locations are rounded to about 1 km and stored with your account while notifications are enabled.</p>
		<p><a href="${paths.apps}">All apps</a> · <a href="${paths.rainbowDocs}">About Rainbow Hour</a></p>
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
		description: 'Spot real rainbow chances using directional rain forecasts, sun-side cloud breaks, cloud height, altitude, and Earth’s curve.',
		body: rainbowHourFragment(data),
		head: html`
			<link rel="preload" as="font" type="font/woff2" href="${paths.fontDisplay}" crossorigin />
			<link rel="preload" as="font" type="font/woff2" href="${paths.fontSans}" crossorigin />
			<link rel="stylesheet" href="${paths.postLike}styles.css" />
			<link rel="stylesheet" href="${paths.postComposer}styles.css" />
			<link rel="stylesheet" href="${paths.composeDialog}styles.css" />
			<link rel="stylesheet" href="${paths.imageLightbox}styles.css" />
			<link rel="stylesheet" href="${paths.relativeTime}styles.css" />
			<meta name="theme-color" content="#ebf4ff" />`,
		scripts: html`<script type="module" src="./app.js" data-service-worker="./sw.js"></script>`,
	});
}
