import { html } from '../../../shared/html.js';
import { layout } from '../../../shared/templates/layout.js';
import { paths } from '../../../shared/routes.js';

/**
 * @typedef {object} RainbowData
 * @property {{ display_name: string } | null} [user]
 * @property {string} [error]
 * @property {{ lat?: string, lon?: string }} [values]
 * @property {{ latitude: number, longitude: number }} [coords]
 * @property {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} [assessment]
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

/** @param {RainbowData} data @param {string} submitLabel */
function manualLocationForm({ values = {}, openManual = false }, submitLabel) {
	return html`<div id="manual-location" data-manual-form${openManual ? html` data-open="true"` : html``}>
		<form method="get" action="${paths.rainbow}" data-target="#main" aria-label="Manual location">
			<label for="lat">Latitude</label>
			<input id="lat" name="lat" type="number" step="any" min="-90" max="90" required value="${values.lat ?? ''}" />
			<label for="lon">Longitude</label>
			<input id="lon" name="lon" type="number" step="any" min="-180" max="180" required value="${values.lon ?? ''}" />
			<button type="submit" class="btn">${submitLabel}</button>
		</form>
	</div>`;
}

/** @param {RainbowData} data */
function forecastSection(data) {
	const { assessment, coords, values = {}, error, openManual = false } = data;
	if (!assessment || !coords) {
		return html`<section aria-label="Rainbow Hour forecast" data-forecast>
			<h2>Check your sky</h2>
			<p>Rainbow Hour uses today’s date, your location, and the 48-hour forecast to spot rainbows when low sunlight meets rain.</p>
			${error && html`<p role="alert">${error}</p>`}
			<button type="button" class="btn" data-check-rainbow>Is it Rainbow Hour?</button>
			<p role="status" aria-label="Location" data-location></p>
			<p><a href="#manual-location" data-manual-toggle>Manually input latitude/longitude</a></p>
			${manualLocationForm({ values, openManual }, 'Check this location')}
		</section>`;
	}

	const calculatedIso = new Date(assessment.calculatedAtMs).toISOString();
	return html`<section aria-label="Rainbow Hour forecast" data-forecast>
		${skyArtwork(assessment.state)}
		<p role="status" data-verdict>${assessment.message}</p>
		${error && html`<p role="alert">${error}</p>`}
		${assessment.state === 'rainbow' && html`<p data-direction>Turn your back to the sun and look <strong>${assessment.direction}</strong> for a rainbow.</p>`}
		${assessment.window && html`<p data-window>
			${assessment.isActive ? 'Current' : 'Next'} Rainbow Hour:
			<time data-local-time="time" datetime="${new Date(assessment.window.startMs).toISOString()}">${utcTime(assessment.window.startMs)}</time>
			–
			<time data-local-time="time" datetime="${new Date(assessment.window.endMs).toISOString()}">${utcTime(assessment.window.endMs)}</time><span data-utc-label> UTC</span>
		</p>`}
		${assessment.state !== 'unavailable' && assessment.state !== 'no-window' && html`<p data-precip-summary>
			${assessment.hasRain
				? `Forecast precipitation during this window: up to ${assessment.maxProbability}% chance (${assessment.totalPrecipitationMm} mm expected).`
				: 'No measurable rain or shower signal is in the forecast for this window.'}
		</p>`}
		<p data-calculated-at>
			Calculated for <time data-local-time="datetime" datetime="${calculatedIso}">${utcDateTime(assessment.calculatedAtMs)} UTC</time> — sunrise and sunset shift throughout the year.
		</p>
		<p role="status" aria-label="Sun position" data-sun></p>
		<div data-location-controls>
			<p data-coords>Location: ${values.lat ?? String(coords.latitude)}°, ${values.lon ?? String(coords.longitude)}°</p>
			<div data-location-actions>
				<button type="button" class="btn btn--outline" data-update-location>Update from my location</button>
				<a href="#manual-location" data-manual-toggle>Manually input latitude/longitude</a>
			</div>
			<p role="status" aria-label="Location" data-location></p>
			${manualLocationForm({ values, openManual }, 'Update location')}
		</div>
	</section>`;
}

/** @param {RainbowData} data */
function notificationsSection({ coords, user, vapidPublicKey }) {
	if (!coords || !vapidPublicKey) {
		return html``;
	}
	return html`<section aria-label="Rainbow Hour notifications" data-notifications>
		<h2>Rainbow Hour notifications</h2>
		${user
			? html`
				<p>Get a Web Push alert whenever your Rainbow Hour arrives with rain in the forecast.</p>
				<push-subscription><form method="post" action="${paths.rainbowPush}" data-return="${paths.rainbow}" data-push data-key="${vapidPublicKey}" data-no-enhance hidden>
					<button type="submit" class="btn btn--outline" aria-pressed="false">Enable Rainbow Hour Notifications</button>
				</form></push-subscription>
				<p role="status" aria-label="Browser features" data-browser-status></p>
			`
			: html`
				<p>Sign in so the server can send you a Web Push alert when your Rainbow Hour brings rain.</p>
				<p><a href="${paths.login}?returnTo=${encodeURIComponent(paths.rainbow)}" class="btn btn--outline">Enable Rainbow Hour Notifications</a></p>
			`}
	</section>`;
}

/** @param {RainbowData} [data] */
export function rainbowHourFragment(data = {}) {
	const { coords, assessment } = data;
	const skyState = assessment ? skyTheme(assessment.state) : 'default';
	return html`<rainbow-hour${coords ? html` data-lat="${String(coords.latitude)}" data-lon="${String(coords.longitude)}"` : html``}><article data-rainbow data-sky="${skyState}">
		<header>
			<img src="./icon.svg" alt="" width="112" height="112" />
			<div><p>Raining with the sun out?</p><h1>Rainbow Hour</h1>
			<p>Turn your back to the sun and look toward the rain.</p></div>
		</header>
		${forecastSection(data)}
		${notificationsSection(data)}
		<section aria-label="What makes a rainbow">
			<h2>What makes a rainbow</h2>
			<ul><li><strong>Rain in the air</strong> — falling now or forecast during your window.</li><li><strong>A low sun</strong> — between 2° and 42° high, shifting daily with the seasons.</li><li><strong>Sunlight behind you</strong> — look opposite the sun toward the clouds.</li></ul>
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
