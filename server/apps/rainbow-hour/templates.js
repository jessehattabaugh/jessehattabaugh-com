import { html } from '../../../shared/html.js';
import { layout } from '../../../shared/templates/layout.js';
import { paths } from '../../../shared/routes.js';
import { pushSubscription } from '../../../shared/templates/push-subscription.js';
import {
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAINBOW_SUN_ALT_MIN_DEG,
	RAINBOW_SUN_ALT_MIN_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
	formatMaxAngleHint,
} from '../../../shared/rainbow-hour/rainbow.js';

/**
 * @typedef {object} RainbowData
 * @property {{ display_name: string } | null} [user]
 * @property {string} [error]
 * @property {{ lat?: string, lon?: string, maxAngle?: string }} [values]
 * @property {{ latitude: number, longitude: number }} [coords]
 * @property {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} [assessment]
 * @property {number} [maxAngle]
 * @property {boolean} [openManual]
 * @property {number} [nowMs]
 * @property {string} [vapidPublicKey]
 */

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
	if (state === 'rain-soon') { return 'rain-soon'; }
	return 'clear-sky';
}

/** @param {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment['state']} state */
function skyArtwork(state) {
	if (state === 'rainbow') {
		return html`<img src="./rainbow.svg" alt="Vibrant rainbow arching across a bright sunlit sky with rain clouds" width="480" height="280" data-sky-art />`;
	}
	if (state === 'rain-soon') {
		return html`<img src="./rain-clouds.svg" alt="Muted gray rain clouds dropping steady rain across an overcast sky" width="480" height="280" data-sky-art />`;
	}
	return html`<img src="./clear-sky.svg" alt="Bright blue sky with fluffy white clouds and no rain" width="480" height="280" data-sky-art />`;
}

/** @param {{ startMs: number, endMs: number }} win */
function timeRange(win) {
	return html`<time data-local-time="time" datetime="${new Date(win.startMs).toISOString()}">${utcTime(win.startMs)}</time> – <time data-local-time="time" datetime="${new Date(win.endMs).toISOString()}">${utcTime(win.endMs)}</time><span data-utc-label> UTC</span>`;
}

/** @param {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} assessment */
function solarWindowNote(assessment) {
	const peak = Math.round(assessment.peakAltitudeDeg);
	const max = assessment.maxAltitudeDeg;
	if (assessment.isMergedAllDay) {
		return html`Today’s sun peaks at ${peak}° — at or below your ${max}° maximum, so morning and evening merge into one all-day window. Lower the maximum sun angle for shorter windows and fewer alerts.`;
	}
	if (assessment.dayWindows.length >= 2) {
		return html`Today’s sun peaks at ${peak}° — above your ${max}° maximum, so midday is excluded and Rainbow Hour splits into morning (${timeRange(assessment.dayWindows[0])}) and evening (${timeRange(assessment.dayWindows[1])}) windows.`;
	}
	if (assessment.dayWindows.length === 0) {
		if (assessment.troughAltitudeDeg >= max) {
			const low = Math.round(assessment.troughAltitudeDeg);
			return low === peak
				? html`Today’s sun stays near ${peak}° — above your ${max}° maximum all day. Increase the maximum sun angle (above ${low}°, up to ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°) to restore a Rainbow Hour window.`
				: html`Today’s sun stays between ${low}° and ${peak}° — above your ${max}° maximum all day. Increase the maximum sun angle (above ${low}°, up to ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°) to restore a Rainbow Hour window.`;
		}
		return html`Today’s sun peaks at ${peak}° and stays below the ${RAINBOW_SUN_ALT_MIN_DEG}° horizon threshold.`;
	}
	return html`Today’s sun peaks at ${peak}°, giving one Rainbow Hour window under your ${max}° maximum.`;
}

/** @param {RainbowData} data @param {string} submitLabel */
function manualLocationForm({ values = {}, openManual = false, maxAngle }, submitLabel) {
	return html`<div id="manual-location" data-manual-form${openManual ? html` data-open="true"` : html``}>
		<form method="get" action="${paths.rainbow}" data-target="#main" aria-label="Manual location">
			<label for="lat">Latitude</label>
			<input id="lat" name="lat" type="number" step="any" min="-90" max="90" required value="${values.lat ?? ''}" />
			<label for="lon">Longitude</label>
			<input id="lon" name="lon" type="number" step="any" min="-180" max="180" required value="${values.lon ?? ''}" />
			${values.maxAngle && maxAngle !== undefined ? html`<input type="hidden" name="maxAngle" value="${String(maxAngle)}" />` : html``}
			<button type="submit" class="btn">${submitLabel}</button>
		</form>
	</div>`;
}

/** @param {{ coords: { latitude: number, longitude: number }, values?: { lat?: string, lon?: string, maxAngle?: string }, maxAngle?: number }} data */
function maxAngleForm({ coords, values = {}, maxAngle }) {
	return html`<form method="get" action="${paths.rainbow}" data-target="#main" aria-label="Maximum sun angle" data-angle-form>
		<input type="hidden" name="lat" value="${values.lat || String(coords.latitude)}" />
		<input type="hidden" name="lon" value="${values.lon || String(coords.longitude)}" />
		<label for="max-angle">Maximum sun angle (°)</label>
		<div data-angle-inputs>
			<input id="max-angle" name="maxAngle" type="number" inputmode="numeric" min="${RAINBOW_SUN_ALT_MIN_MAX_DEG}" max="${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}" step="1" required value="${values.maxAngle || String(maxAngle ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG)}" list="max-angle-presets" aria-describedby="max-angle-hint" />
			<datalist id="max-angle-presets"><option value="10"></option><option value="15"></option><option value="20"></option><option value="25"></option><option value="30"></option><option value="42"></option></datalist>
			<button type="submit" class="btn btn--outline">Apply angle</button>
		</div>
		<p id="max-angle-hint" data-angle-hint>${formatMaxAngleHint(maxAngle)}</p>
	</form>`;
}

/** @param {{ coords: { latitude: number, longitude: number }, values?: { lat?: string, lon?: string, maxAngle?: string }, openManual?: boolean, maxAngle?: number }} data */
function locationControls({ coords, values = {}, openManual = false, maxAngle }) {
	return html`<div data-location-controls>
		<p data-coords>Location: ${values.lat || String(coords.latitude)}°, ${values.lon || String(coords.longitude)}°</p>
		<div data-location-actions>
			<button type="button" class="btn btn--outline" data-update-location>Update from my location</button>
			<a href="#manual-location" data-manual-toggle>Manually input latitude/longitude</a>
		</div>
		<p role="status" aria-label="Location" data-location></p>
		${manualLocationForm({ values, openManual, maxAngle }, 'Update location')}
	</div>`;
}

/** @param {RainbowData} data */
function forecastSection(data) {
	const { assessment, coords, values = {}, error, openManual = false, maxAngle } = data;
	if (!coords) {
		return html`<section aria-label="Rainbow Hour forecast" data-forecast>
			<h2>Check your sky</h2>
			<p>Rainbow Hour uses today’s date, your location, and the 48-hour forecast to spot rainbows when low sunlight meets rain.</p>
			${error && html`<p role="alert">${error}</p>`}
			<button type="button" class="btn" data-check-rainbow>Is it Rainbow Hour?</button>
			<p role="status" aria-label="Location" data-location></p>
			<p><a href="#manual-location" data-manual-toggle>Manually input latitude/longitude</a></p>
			${manualLocationForm({ values, openManual, maxAngle }, 'Check this location')}
		</section>`;
	}

	if (!assessment) {
		return html`<section aria-label="Rainbow Hour forecast" data-forecast>
			${error && html`<p role="alert">${error}</p>`}
			${maxAngleForm({ coords, values, maxAngle })}
			${locationControls({ coords, values, openManual, maxAngle })}
		</section>`;
	}

	const activeMaxAngle = maxAngle ?? assessment.maxAltitudeDeg;
	const calculatedIso = new Date(assessment.calculatedAtMs).toISOString();
	return html`<section aria-label="Rainbow Hour forecast" data-forecast>
		${skyArtwork(assessment.state)}
		<p role="status" data-verdict>${assessment.message}</p>
		${error && html`<p role="alert">${error}</p>`}
		${assessment.state === 'rainbow' && html`<p data-direction>Turn your back to the sun and look <strong>${assessment.direction}</strong> for a rainbow.</p>`}
		${assessment.window && html`<p data-window>
			${assessment.isActive ? 'Current' : 'Next'} Rainbow Hour:
			${timeRange(assessment.window)}
		</p>`}
		<p data-solar-note>${solarWindowNote(assessment)}</p>
		${assessment.state !== 'unavailable' && assessment.state !== 'no-window' && html`<p data-precip-summary>
			${assessment.hasRain
				? `Forecast precipitation during this window: up to ${assessment.maxProbability}% chance (${assessment.totalPrecipitationMm} mm expected).`
				: 'No measurable rain or shower signal is in the forecast for this window.'}
		</p>`}
		<p data-calculated-at>
			Calculated for <time data-local-time="datetime" datetime="${calculatedIso}">${utcDateTime(assessment.calculatedAtMs)} UTC</time> — sun height shifts daily with your latitude and the seasons.
		</p>
		<p role="status" aria-label="Sun position" data-sun></p>
		${maxAngleForm({ coords, values, maxAngle: activeMaxAngle })}
		${locationControls({ coords, values, openManual, maxAngle: activeMaxAngle })}
	</section>`;
}

/** @param {RainbowData} data */
function notificationsSection({ coords, assessment, user, vapidPublicKey, maxAngle = RAINBOW_SUN_ALT_DEFAULT_MAX_DEG }) {
	if (!coords || !assessment || !vapidPublicKey) {
		return html``;
	}
	return html`<section aria-label="Rainbow Hour notifications" data-notifications>
		<h2>Rainbow Hour notifications</h2>
		${user
			? html`
				<p>Get a Web Push alert whenever your Rainbow Hour (sun ${RAINBOW_SUN_ALT_MIN_DEG}°–${maxAngle}°) arrives with rain in the forecast. Adjust the maximum sun angle above for more or fewer alerts.</p>
				${pushSubscription({
					action: paths.rainbowPush,
					returnTo: paths.rainbow,
					vapidPublicKey,
					label: 'Enable Rainbow Hour Notifications',
				})}
				<p role="status" aria-label="Browser features" data-browser-status></p>
			`
			: html`
				<p>Sign in so the server can send you a Web Push alert when your Rainbow Hour (sun ${RAINBOW_SUN_ALT_MIN_DEG}°–${maxAngle}°) brings rain.</p>
				<p><a href="${paths.login}?returnTo=${encodeURIComponent(paths.rainbow)}" class="btn btn--outline">Enable Rainbow Hour Notifications</a></p>
			`}
	</section>`;
}

/** @param {RainbowData} [data] */
export function rainbowHourFragment(data = {}) {
	const { coords, assessment } = data;
	const accepted = Boolean(coords && assessment);
	const maxAngle = data.maxAngle ?? assessment?.maxAltitudeDeg;
	const skyState = assessment ? skyTheme(assessment.state) : 'default';
	return html`<rainbow-hour${accepted && coords && maxAngle !== undefined ? html` data-lat="${String(coords.latitude)}" data-lon="${String(coords.longitude)}" data-max-angle="${String(maxAngle)}"` : html``}><article data-rainbow data-sky="${skyState}">
		<header>
			<img src="./icon.svg" alt="" width="112" height="112" />
			<div><p>Raining with the sun out?</p><h1>Rainbow Hour</h1>
			<p>Turn your back to the sun and look toward the rain.</p></div>
		</header>
		${forecastSection(data)}
		${notificationsSection({ ...data, maxAngle: maxAngle ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG })}
		<section aria-label="What makes a rainbow">
			<h2>What makes a rainbow</h2>
			<ul><li><strong>Rain in the air</strong> — falling now or forecast during your window.</li><li><strong>A low sun</strong> — physically below ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°, defaulting to ${RAINBOW_SUN_ALT_MIN_DEG}°–${RAINBOW_SUN_ALT_DEFAULT_MAX_DEG}° (customizable from ${RAINBOW_SUN_ALT_MIN_MAX_DEG}° to ${RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG}°) and recalculated daily for your date and latitude.</li><li><strong>Sunlight behind you</strong> — look opposite the sun toward the clouds.</li></ul>
		</section>
		<p>Forecasts come from Open-Meteo using your chosen coordinates. Saved alert locations are rounded to about 1 km and stored with your account while notifications are enabled.</p>
		<p><a href="${paths.apps}">All apps</a> · <a href="${paths.rainbowDocs}">About Rainbow Hour</a></p>
	</article></rainbow-hour>`;
}

/** @param {RainbowData} [data] */
export function rainbowHourPage(data = {}) {
	return layout({
		title: 'Rainbow Hour',
		path: paths.rainbow,
		app: 'rainbow-hour',
		user: data.user,
		description: 'Find out whether it is Rainbow Hour and whether rain is in the forecast.',
		body: rainbowHourFragment(data),
		head: html`<meta name="theme-color" content="#38bdf8" /><link rel="manifest" href="./manifest.webmanifest" /><link rel="stylesheet" href="./styles.css" />`,
		scripts: html`<script type="module" src="./app.js" data-service-worker="./sw.js" data-scope="./"></script>`,
	});
}
