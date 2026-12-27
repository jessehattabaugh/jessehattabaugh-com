import { html } from '../../../shared/html.js';
import { layout } from '../../../shared/templates/layout.js';
import { paths } from '../../../shared/routes.js';
import { pushSubscription } from '../../../shared/templates/push-subscription.js';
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

/**
 * @typedef {object} RainbowValues
 * @property {string} [lat]
 * @property {string} [lon]
 * @property {string} [maxAngle]
 * @property {string} [alt]
 * @property {string} [rainRadius]
 * @property {string} [maxCloud]
 * @property {string} [minRainProb]
 */

/**
 * @typedef {object} RainbowData
 * @property {{ display_name: string, email?: string | null, avatar?: string } | null} [user]
 * @property {string} [error]
 * @property {RainbowValues} [values]
 * @property {{ latitude: number, longitude: number }} [coords]
 * @property {import('../../../shared/rainbow-hour/rainbow.js').RainbowAssessment} [assessment]
 * @property {number} [maxAngle]
 * @property {number | null} [altitudeM]
 * @property {number} [rainRadiusMi]
 * @property {number} [maxSunCloudPct]
 * @property {number} [minRainProbPct]
 * @property {boolean} [openManual]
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
		${visualGuideSection()}
		<p>Forecasts come from Open-Meteo using 15-minute and hourly data across directional points along the sun and antisolar bearings swept during your Rainbow Hour window. Saved alert locations are rounded to about 1 km and stored with your account while notifications are enabled.</p>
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
		description: 'Spot real rainbow chances using directional rain forecasts, sun-side cloud breaks, cloud height, altitude, and Earth’s curve.',
		body: rainbowHourFragment(data),
		head: html`<meta name="theme-color" content="#38bdf8" />`,
		scripts: html`<script type="module" src="./app.js" data-service-worker="./sw.js"></script>`,
	});
}
