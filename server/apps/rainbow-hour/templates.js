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
	SCORE_THRESHOLD_DEFAULT,
	SCORE_THRESHOLD_MIN,
	SCORE_THRESHOLD_MAX,
	SCORE_THRESHOLD_PRESETS,
	ALTITUDE_MIN_M,
	ALTITUDE_MAX_M,
	describeScoreThreshold,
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

const miniRainbowIcon = html`<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 17a9 9 0 0 1 18 0" fill="none" stroke="#f25c54" stroke-width="2.2" stroke-linecap="round"/><path d="M6 17a6 6 0 0 1 12 0" fill="none" stroke="#fbbf36" stroke-width="2.2" stroke-linecap="round"/><path d="M9 17a3 3 0 0 1 6 0" fill="none" stroke="#45a1ed" stroke-width="2.2" stroke-linecap="round"/></svg>`;
const compassIcon = html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><polygon points="15.5,8.5 13.5,13.5 8.5,15.5 10.5,10.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
const pinIcon = html`<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 1 1 13 0C18.5 15.4 12 21 12 21Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="10.5" r="2.2" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>`;
const arrowIcon = html`<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="m3 11 18-8-8 18-2-8-8-2Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>`;
const bellIcon = html`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M18 16v-5a6 6 0 1 0-12 0v5l-2 2h16l-2-2Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10 18a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>`;
const cameraIcon = html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.4-2h4.2l1.4 2h2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-8Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><circle cx="12" cy="12.5" r="3.2" fill="none" stroke="currentColor" stroke-width="1.9"/></svg>`;
const sunFactorIcon = html`<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="4.8" fill="#fbbf24"/><g stroke="#f59e0b" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/></g></svg>`;
const skyFactorIcon = html`<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><circle cx="9" cy="9" r="4.2" fill="#fbbf24"/><g stroke="#f59e0b" stroke-width="1.6" stroke-linecap="round"><path d="M9 2.2v1.6M2.2 9h1.6M4.2 4.2l1.2 1.2M13.8 4.2l-1.2 1.2"/></g><path d="M8.2 18.5h9.3a3.5 3.5 0 0 0 .5-6.95A4.8 4.8 0 0 0 8.9 10.4a3.6 3.6 0 0 0-.7 8.1Z" fill="#e2e8f0"/></svg>`;
const rainFactorIcon = html`<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M6.5 14h11a3.2 3.2 0 0 0 .4-6.38A4.6 4.6 0 0 0 9 6.6a3.4 3.4 0 0 0-2.5 7.4Z" fill="#cbd5e1"/><path d="M9 16.5l-1 3.2M12.7 16.5l-1 3.2M16.4 16.5l-1 3.2" stroke="#0ea5e9" stroke-width="1.9" stroke-linecap="round"/></svg>`;
const horizonFactorIcon = html`<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="m4 13.5 14-6 1.6 3.5L5.6 17 4 13.5Z" fill="#64748b"/><path d="M11.2 14.3 7.5 21M13 13.8l3.5 7.2" stroke="#475569" stroke-width="1.8" stroke-linecap="round"/><circle cx="18.6" cy="9.2" r="1.4" fill="#334155"/></svg>`;
const sparkleIcon = html`<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false"><path d="M8 1.5 9.6 6.4 14.5 8l-4.9 1.6L8 14.5 6.4 9.6 1.5 8l4.9-1.6Z" fill="currentColor"/></svg>`;
const sightingsIcon = html`<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false"><rect x="2.5" y="3.5" width="15" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="7.2" cy="8.2" r="1.3" fill="currentColor"/><path d="m3.5 14 4-4 3 3 2.5-2.5 3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;

/** @param {string} direction */
function formatCompassLabel(direction) {
	const cleaned = direction.replace(/-/g, '').toLowerCase();
	if (!cleaned) { return ''; }
	return cleaned[0].toUpperCase() + cleaned.slice(1);
}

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
		else if (val === undefined && key in extra) { params.delete(key); }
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
	const { sunCorridor, rainCurtain, currentSunAltitudeDeg, direction } = assessment;
	const sunAngleClamped = Math.max(0, Math.min(42, currentSunAltitudeDeg));
	const cloudCover = sunCorridor ? sunCorridor.blockingCloudPct / 100 : 0.3;
	const rainDistanceRatio = rainCurtain ? Math.max(0, Math.min(1, rainCurtain.distanceMi / 25)) : 0.6;
	const arcOpacity = Math.max(0.14, Math.min(1, assessment.score / 100 || (assessment.upcomingScore ?? 0) / 100 || 0.25));
	const shortDir = direction.split('-').map((part) => { return part[0]?.toUpperCase() ?? ''; }).join('');
	let rainLabel = 'No rain data';
	if (rainCurtain) {
		rainLabel = rainCurtain.sourceRole === 'observer' ? 'Overhead rain' : `${rainCurtain.distanceMi} mi ${shortDir}`;
	}
	const ariaLabel = `Sky cross-section: sun at ${Math.round(currentSunAltitudeDeg)} degrees, ${sunCorridor ? `${sunCorridor.blockingCloudPct}% sun-side clouds` : 'clouds unknown'}, rain curtain ${rainLabel}.`;

	return html`<figure data-sky-diagram style="--sun-angle: ${sunAngleClamped}; --cloud-cover: ${cloudCover.toFixed(2)}; --rain-distance: ${rainDistanceRatio.toFixed(2)}; --arc-opacity: ${arcOpacity.toFixed(2)};">
		<svg viewBox="0 0 560 210" width="560" height="210" role="img" aria-label="${ariaLabel}">
			<defs>
				<linearGradient id="rh-sky-bg" x1="0%" y1="0%" x2="100%" y2="100%">
					<stop offset="0%" stop-color="#fff4d6"/>
					<stop offset="46%" stop-color="#e3f1fc"/>
					<stop offset="100%" stop-color="#c3d4e3"/>
				</linearGradient>
				<radialGradient id="rh-sky-sun-halo" cx="50%" cy="50%" r="50%">
					<stop offset="0%" stop-color="#fde047" stop-opacity="0.7"/>
					<stop offset="48%" stop-color="#fbbf24" stop-opacity="0.22"/>
					<stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/>
				</radialGradient>
				<radialGradient id="rh-sky-sun" cx="44%" cy="38%" r="60%">
					<stop offset="0%" stop-color="#fff7b2"/>
					<stop offset="52%" stop-color="#fcc737"/>
					<stop offset="100%" stop-color="#f59e0b"/>
				</radialGradient>
				<linearGradient id="rh-sky-beams" x1="0%" y1="0%" x2="100%" y2="85%">
					<stop offset="0%" stop-color="#fef08a" stop-opacity="0.46"/>
					<stop offset="70%" stop-color="#fef3c7" stop-opacity="0.16"/>
					<stop offset="100%" stop-color="#fef3c7" stop-opacity="0"/>
				</linearGradient>
				<linearGradient id="rh-sky-rain-mist" x1="0%" y1="0%" x2="0%" y2="100%">
					<stop offset="0%" stop-color="#64748b" stop-opacity="0.34"/>
					<stop offset="100%" stop-color="#94a3b8" stop-opacity="0.08"/>
				</linearGradient>
				<linearGradient id="rh-sky-cloud-light" x1="0%" y1="0%" x2="0%" y2="100%">
					<stop offset="0%" stop-color="#ffffff"/>
					<stop offset="100%" stop-color="#e2e8f0"/>
				</linearGradient>
				<linearGradient id="rh-sky-cloud-storm" x1="0%" y1="0%" x2="0%" y2="100%">
					<stop offset="0%" stop-color="#dbe4ee"/>
					<stop offset="55%" stop-color="#b6c6d6"/>
					<stop offset="100%" stop-color="#8fa3b8"/>
				</linearGradient>
				<linearGradient id="rh-sky-hill-back" x1="0%" y1="0%" x2="100%" y2="0%">
					<stop offset="0%" stop-color="#bae097"/>
					<stop offset="58%" stop-color="#9cc99b"/>
					<stop offset="100%" stop-color="#8da7b5"/>
				</linearGradient>
				<linearGradient id="rh-sky-hill-front" x1="0%" y1="0%" x2="100%" y2="0%">
					<stop offset="0%" stop-color="#a7d288"/>
					<stop offset="60%" stop-color="#85b58d"/>
					<stop offset="100%" stop-color="#7695a8"/>
				</linearGradient>
				<filter id="rh-sky-arc-soft" x="-12%" y="-20%" width="124%" height="140%">
					<feGaussianBlur stdDeviation="2.6"/>
				</filter>
				<clipPath id="rh-sky-clip">
					<rect width="560" height="210" rx="18"/>
				</clipPath>
			</defs>
			<g clip-path="url(#rh-sky-clip)">
				<rect width="560" height="210" fill="url(#rh-sky-bg)"/>
				<!-- Soft sunlit beam cone -->
				<polygon points="82,92 380,185 112,208 28,150" fill="url(#rh-sky-beams)" data-sky-layer="beams"/>
				<!-- Sun halo, disc, and subtle rays -->
				<g data-sky-layer="sun">
					<circle cx="82" cy="92" r="54" fill="url(#rh-sky-sun-halo)"/>
					<g stroke="#f59e0b" stroke-width="2.4" stroke-linecap="round" opacity="0.58">
						<path d="M82 48v8M82 128v8M38 92h8M118 92h8M51 61l6 6M107 117l6 6M113 61l-6 6M57 117l-6 6"/>
					</g>
					<circle cx="82" cy="92" r="24" fill="url(#rh-sky-sun)"/>
				</g>
				<!-- Feathered translucent 5-band rainbow arc -->
				<g fill="none" stroke-linecap="round" data-sky-layer="arc" filter="url(#rh-sky-arc-soft)">
					<path d="M116 184a164 128 0 0 1 328 0" stroke="#f25c54" stroke-width="8" opacity="0.78"/>
					<path d="M124 184a156 121 0 0 1 312 0" stroke="#fbbf36" stroke-width="8" opacity="0.78"/>
					<path d="M132 184a148 114 0 0 1 296 0" stroke="#47c99b" stroke-width="8" opacity="0.78"/>
					<path d="M140 184a140 107 0 0 1 280 0" stroke="#45a1ed" stroke-width="8" opacity="0.78"/>
					<path d="M148 184a132 100 0 0 1 264 0" stroke="#9e68f0" stroke-width="8" opacity="0.78"/>
				</g>
				<!-- Soft sunlit clouds (no harsh outline) -->
				<g data-sky-layer="clouds" fill="url(#rh-sky-cloud-light)">
					<path d="M-6 124h76a16 16 0 0 0 2-31.8 22 22 0 0 0-43-2 18 18 0 0 0-35 33.8Z" opacity="0.96"/>
					<path d="M142 66h46a10 10 0 0 0 1-19.8 14 14 0 0 0-27-2 11 11 0 0 0-20 21.8Z" opacity="0.88"/>
					<path d="M352 62h44a9.5 9.5 0 0 0 1-18.8 13 13 0 0 0-25-2 10.5 10.5 0 0 0-20 20.8Z" opacity="0.85"/>
				</g>
				<!-- Misty rain shaft, soft streaks & dimensional storm clouds -->
				<g data-sky-layer="rain">
					<polygon points="418,116 556,116 532,198 386,198" fill="url(#rh-sky-rain-mist)"/>
					<g stroke="#0284c7" stroke-width="1.35" stroke-linecap="round" opacity="0.45">
						<path d="M424 120l-16 62M440 124l-15 58M456 118l-16 66M472 122l-16 62M488 119l-16 65M504 123l-16 60M520 120l-16 64M536 122l-15 58"/>
					</g>
					<path d="M402 122h140a21 21 0 0 0 3-41.8 29 29 0 0 0-56-6 25 25 0 0 0-46 11 19 19 0 0 0-41 36.8Z" fill="url(#rh-sky-cloud-storm)"/>
				</g>
				<!-- Two-layer atmospheric rolling horizon -->
				<path d="M0 176 Q 160 144 335 166 T 560 174 V 210 H 0 Z" fill="url(#rh-sky-hill-back)" opacity="0.62"/>
				<path d="M0 186 Q 195 148 395 178 T 560 182 V 210 H 0 Z" fill="url(#rh-sky-hill-front)"/>
				<!-- Crisp airy diagram labels -->
				<text x="26" y="34" fill="#334155" font-size="15" font-weight="600">Sun (${Math.round(currentSunAltitudeDeg)}°)</text>
				<text x="280" y="138" fill="#334155" font-size="14.5" font-weight="600" text-anchor="middle">Rainbow arc</text>
				<text x="478" y="32" fill="#1e293b" font-size="14" font-weight="600" text-anchor="middle">Rain curtain</text>
				<text x="478" y="50" fill="#334155" font-size="13" font-weight="500" text-anchor="middle">(${rainLabel})</text>
			</g>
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
			${values.maxAngle && maxAngle !== undefined ? html`<input type="hidden" name="maxAngle" value="${String(maxAngle)}" />` : html``}
			${values.alt && altitudeM !== null && altitudeM !== undefined ? html`<input type="hidden" name="alt" value="${String(altitudeM)}" />` : html``}
			${values.rainRadius && rainRadiusMi !== undefined ? html`<input type="hidden" name="rainRadius" value="${String(rainRadiusMi)}" />` : html``}
			${values.maxCloud && maxSunCloudPct !== undefined ? html`<input type="hidden" name="maxCloud" value="${String(maxSunCloudPct)}" />` : html``}
			${values.minRainProb && minRainProbPct !== undefined ? html`<input type="hidden" name="minRainProb" value="${String(minRainProbPct)}" />` : html``}
			${values.threshold && scoreThreshold !== undefined ? html`<input type="hidden" name="threshold" value="${String(scoreThreshold)}" />` : html``}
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
		${values.threshold && scoreThreshold !== undefined ? html`<input type="hidden" name="threshold" value="${String(scoreThreshold)}" />` : html``}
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
	const { coords, values = {}, advancedError = false, assessment } = data;
	return html`<div id="location-controls" data-location-controls>
		<div data-location-row>
			<p data-location-summary>${pinIcon} <span>${values.lat || String(coords.latitude)}°, ${values.lon || String(coords.longitude)}°</span></p>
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
	if (assessment.isOffHours) {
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
	return html`<div data-threshold-frame>
		<div data-threshold-diagram style="--sim-sun-angle: ${desc.maxSunAngleDeg}; --sim-cloud-cover: ${(desc.maxBlockingCloudPct / 100).toFixed(2)}; --sim-rain-distance: ${((desc.rainDistanceMi - 8) / 14).toFixed(2)}; --sim-arc-opacity: ${desc.arcOpacity};">
			<svg viewBox="0 0 560 185" width="560" height="185" role="img" aria-label="Preview of minimum conditions for a ${desc.threshold}% alert threshold">
				<defs>
					<linearGradient id="rh-sim-bg" x1="0%" y1="0%" x2="100%" y2="100%">
						<stop offset="0%" stop-color="#e3f1fc"/>
						<stop offset="48%" stop-color="#fff4d6"/>
						<stop offset="100%" stop-color="#c3d4e3"/>
					</linearGradient>
					<radialGradient id="rh-sim-sun-halo" cx="50%" cy="50%" r="50%">
						<stop offset="0%" stop-color="#fde047" stop-opacity="0.72"/>
						<stop offset="50%" stop-color="#fbbf24" stop-opacity="0.24"/>
						<stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/>
					</radialGradient>
					<radialGradient id="rh-sim-sun" cx="44%" cy="38%" r="60%">
						<stop offset="0%" stop-color="#fff7b2"/>
						<stop offset="52%" stop-color="#fcc737"/>
						<stop offset="100%" stop-color="#f59e0b"/>
					</radialGradient>
					<linearGradient id="rh-sim-beams" x1="0%" y1="0%" x2="100%" y2="85%">
						<stop offset="0%" stop-color="#fef08a" stop-opacity="0.46"/>
						<stop offset="68%" stop-color="#fef3c7" stop-opacity="0.16"/>
						<stop offset="100%" stop-color="#fef3c7" stop-opacity="0"/>
					</linearGradient>
					<linearGradient id="rh-sim-cloud-light" x1="0%" y1="0%" x2="0%" y2="100%">
						<stop offset="0%" stop-color="#ffffff"/>
						<stop offset="100%" stop-color="#e2e8f0"/>
					</linearGradient>
					<linearGradient id="rh-sim-cloud-storm" x1="0%" y1="0%" x2="0%" y2="100%">
						<stop offset="0%" stop-color="#dbe4ee"/>
						<stop offset="58%" stop-color="#b2c2d4"/>
						<stop offset="100%" stop-color="#879db5"/>
					</linearGradient>
					<linearGradient id="rh-sim-rain-mist" x1="0%" y1="0%" x2="0%" y2="100%">
						<stop offset="0%" stop-color="#64748b" stop-opacity="0.34"/>
						<stop offset="100%" stop-color="#94a3b8" stop-opacity="0.08"/>
					</linearGradient>
					<linearGradient id="rh-sim-hill-back" x1="0%" y1="0%" x2="100%" y2="0%">
						<stop offset="0%" stop-color="#b8dc98"/>
						<stop offset="55%" stop-color="#96c29d"/>
						<stop offset="100%" stop-color="#809dad"/>
					</linearGradient>
					<linearGradient id="rh-sim-hill-front" x1="0%" y1="0%" x2="100%" y2="0%">
						<stop offset="0%" stop-color="#a2ce84"/>
						<stop offset="58%" stop-color="#7faf8b"/>
						<stop offset="100%" stop-color="#6f8da1"/>
					</linearGradient>
					<filter id="rh-sim-arc-soft" x="-12%" y="-20%" width="124%" height="140%">
						<feGaussianBlur stdDeviation="2.4"/>
					</filter>
					<clipPath id="rh-sim-clip">
						<rect width="560" height="185"/>
					</clipPath>
				</defs>
				<g clip-path="url(#rh-sim-clip)">
					<rect width="560" height="185" fill="url(#rh-sim-bg)"/>
					<polygon points="104,64 432,158 188,180" fill="url(#rh-sim-beams)" data-sim-layer="beams"/>
					<g data-sim-layer="sun">
						<circle cx="104" cy="64" r="52" fill="url(#rh-sim-sun-halo)"/>
						<circle cx="104" cy="64" r="24" fill="url(#rh-sim-sun)"/>
						<line x1="122" y1="69" x2="424" y2="148" stroke="#d97706" stroke-width="2" stroke-dasharray="7 6" opacity="0.78"/>
					</g>
					<g fill="none" stroke-linecap="round" data-sim-layer="arc" filter="url(#rh-sim-arc-soft)">
						<path d="M236 168a165 130 0 0 1 286 -20" stroke="#f25c54" stroke-width="8" opacity="0.88"/>
						<path d="M244 168a157 123 0 0 1 270 -20" stroke="#fbbf36" stroke-width="8" opacity="0.88"/>
						<path d="M252 168a149 116 0 0 1 254 -20" stroke="#47c99b" stroke-width="8" opacity="0.88"/>
						<path d="M260 168a141 109 0 0 1 238 -20" stroke="#45a1ed" stroke-width="8" opacity="0.88"/>
						<path d="M268 168a133 102 0 0 1 222 -20" stroke="#9e68f0" stroke-width="8" opacity="0.88"/>
					</g>
					<g data-sim-layer="clouds" fill="url(#rh-sim-cloud-light)">
						<path d="M18 106h88a18 18 0 0 0 2-35.8 24 24 0 0 0-47-3 19 19 0 0 0-43 38.8Z" opacity="0.96"/>
						<path d="M174 52h46a9.5 9.5 0 0 0 1-18.8 13.5 13.5 0 0 0-26-2 10.5 10.5 0 0 0-21 20.8Z" opacity="0.88"/>
					</g>
					<g data-sim-layer="rain">
						<polygon points="390,82 558,82 536,178 360,178" fill="url(#rh-sim-rain-mist)"/>
						<g stroke="#0284c7" stroke-width="1.3" stroke-linecap="round" opacity="0.48">
							<path d="M398 86l-18 76M416 88l-18 76M434 84l-18 80M452 87l-18 76M470 85l-18 78M488 88l-18 74M506 86l-18 76M524 88l-16 70"/>
						</g>
						<path d="M366 86h166a24 24 0 0 0 3-47.8 32 32 0 0 0-62-6 27 27 0 0 0-52 11 21 21 0 0 0-55 42.8Z" fill="url(#rh-sim-cloud-storm)"/>
						<line x1="424" y1="148" x2="466" y2="52" stroke="#0284c7" stroke-width="2" stroke-dasharray="6 5" opacity="0.72"/>
					</g>
					<path d="M0 160 Q 170 132 355 154 T 560 152 V 185 H 0 Z" fill="url(#rh-sim-hill-back)" opacity="0.62"/>
					<path d="M0 172 Q 190 144 410 164 T 560 166 V 185 H 0 Z" fill="url(#rh-sim-hill-front)"/>
					<path d="M236 164 A 46 46 0 0 1 250 108" fill="none" stroke="#ea580c" stroke-width="2" opacity="0.88"/>
					<text x="226" y="138" fill="#b45309" font-size="16" font-weight="700" text-anchor="end" data-sim-angle-text>${desc.maxSunAngleDeg}°</text>
				</g>
			</svg>
		</div>
		<dl data-threshold-bars>
			<div style="--bar-pct: ${desc.cloudBarPct}%; --bar-color: #d99b38;">
				<dt>Sun Clear</dt>
				<dd data-sim-cloud-label>${desc.cloudLabel}</dd>
			</div>
			<div style="--bar-pct: ${desc.sunBarPct}%; --bar-color: #f59e0b;">
				<dt>Sun Low</dt>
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
			<form method="get" action="${paths.rainbow}" data-target="#main" data-threshold-form aria-label="Notification sensitivity">
				<input type="hidden" name="lat" value="${values.lat || String(coords.latitude)}" />
				<input type="hidden" name="lon" value="${values.lon || String(coords.longitude)}" />
				${values.maxAngle && maxAngle !== undefined ? html`<input type="hidden" name="maxAngle" value="${String(maxAngle)}" />` : html``}
				${values.alt && altitudeM !== null && altitudeM !== undefined ? html`<input type="hidden" name="alt" value="${String(altitudeM)}" />` : html``}
				${values.rainRadius && rainRadiusMi !== undefined ? html`<input type="hidden" name="rainRadius" value="${String(rainRadiusMi)}" />` : html``}
				${values.maxCloud && maxSunCloudPct !== undefined ? html`<input type="hidden" name="maxCloud" value="${String(maxSunCloudPct)}" />` : html``}
				${values.minRainProb && minRainProbPct !== undefined ? html`<input type="hidden" name="minRainProb" value="${String(minRainProbPct)}" />` : html``}
				<h3>Notify me at Rainbow Score</h3>
				<div data-threshold-readout>
					<output for="score-threshold" data-threshold-output>${scoreThreshold}%+</output>
					<span data-threshold-tier>${sparkleIcon} <span>${desc.tierLabel}</span></span>
				</div>
				<p data-threshold-hint>${desc.frequencyHint}</p>
				${thresholdDiagramSvg(desc)}
				<div data-slider-wrap>
					<label for="score-threshold" class="sr-only">Minimum rainbow score for notifications</label>
					<input id="score-threshold" name="threshold" type="range" min="${SCORE_THRESHOLD_MIN}" max="${SCORE_THRESHOLD_MAX}" step="5" value="${scoreThreshold}" aria-valuetext="${scoreThreshold}% — ${desc.tierLabel}" style="--control-value: ${scoreThreshold}; --attr-min: ${SCORE_THRESHOLD_MIN}; --attr-max: ${SCORE_THRESHOLD_MAX};" />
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
		</div>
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
	if (!hasLocation && !hasTakenAt) { return html``; }
	const lat = post.latitude ?? 0;
	const lon = post.longitude ?? 0;
	const coordsHref = `${paths.rainbow}?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`;
	return html`<ul class="list-plain" data-photo-meta aria-label="Photo details">
		${hasLocation && html`<li>Location: <a href="${coordsHref}" data-target="#main">${lat.toFixed(4)}°, ${lon.toFixed(4)}°</a></li>`}
		${hasTakenAt && post.takenAt && html`<li>Taken <time${hasTimezoneOffset(post.takenAt) && html` data-local-time="datetime"`} datetime="${post.takenAt}">${formatTakenAtDisplay(post.takenAt)}</time></li>`}
	</ul>`;
}

/**
 * @param {RainbowPost} post
 * @param {{ values: RainbowValues, viewer: RainbowData['user'], single?: boolean, returnTo?: 'feed' | 'post', returnPostId?: string, feedBefore?: string, feedPageSize?: string, threadPrev?: boolean, threadNext?: boolean, masonryCard?: boolean, timeOptions?: import('../../../shared/templates/relative-time.js').RelativeTimeOptions }} options
 */
function rainbowPostCard(post, { values, viewer, single = false, returnTo = 'feed', returnPostId, feedBefore, feedPageSize, threadPrev = false, threadNext = false, masonryCard = false, timeOptions }) {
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
			</footer>
		</div>
	</article>`;
}

/**
 * @param {RainbowPost} post
 * @param {{ values: RainbowValues, viewer: RainbowData['user'], isReply?: boolean, returnTo?: 'feed' | 'post', returnPostId?: string, feedBefore?: string, feedPageSize?: string, hasNextSibling?: boolean, masonryCard?: boolean, timeOptions?: import('../../../shared/templates/relative-time.js').RelativeTimeOptions }} options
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
	const { user, values = {}, coords, notice, postError, feedFilter } = data;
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
				${posts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, timeOptions }); })}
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
				${otherPosts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, timeOptions }); })}
			</ol>
		</div>`;
	} else if (nearbyPosts.length > 0) {
		feedMarkup = html``;
	} else if (posts.length > 0) {
		feedMarkup = html`<ol class="list-plain" aria-label="Rainbow photos" data-feed-list>
			${posts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, masonryCard: isOnboardingMasonry, timeOptions }); })}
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
				${nearbyPosts.map((post) => { return rainbowThreadItem(post, { values, viewer: user ?? null, returnTo: 'feed', feedBefore: data.feedBefore, feedPageSize: data.feedPageSize, timeOptions }); })}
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
	const { coords, assessment, values = {} } = data;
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
		? html`<a href="#location-controls" data-coords>${pinIcon} <span>${values.lat || String(coords.latitude)}°, ${values.lon || String(coords.longitude)}°</span></a>`
		: html`<a href="#forecast" data-header-compass aria-label="Check your sky">${compassIcon}</a>`}
			</header>
		</div>
		${forecastSection(data)}
		${notificationsSection({ ...data, maxAngle: maxAngle ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG, scoreThreshold })}
		${photosSection(data)}
		<footer data-app-notes>
			<p>Forecasts come from Open-Meteo across directional sun and antisolar bearings during your Rainbow Hour window. Alert locations are rounded to ~1 km and stored only while notifications are enabled.</p>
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
			<link rel="stylesheet" href="${paths.imageLightbox}styles.css" />
			<link rel="stylesheet" href="${paths.relativeTime}styles.css" />
			<meta name="theme-color" content="#ebf4ff" />`,
		scripts: html`<script type="module" src="./app.js" data-service-worker="./sw.js"></script>`,
	});
}
