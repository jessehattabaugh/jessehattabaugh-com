import { html } from '../../../shared/html.js';
import { layout } from '../../../shared/templates/layout.js';
import { paths } from '../../../shared/routes.js';

/**
 * @typedef {object} RainbowData
 * @property {{ display_name: string } | null} [user]
 * @property {string} [error]
 * @property {{ lat?: string, lon?: string }} [values]
 * @property {Array<{ startMs: number, endMs: number }>} [windows]
 * @property {{ likely: boolean, direction: string, factors: Array<{ label: string, pass: boolean }> }} [verdict]
 * @property {string} [vapidPublicKey]
 */

/** @param {number} ms */
const utcTime = (ms) => { return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(new Date(ms)); };

/** @param {RainbowData} data */
function windowResults({ values = {}, windows }) {
	if (!windows) { return html``; }
	if (!windows.length) { return html`<p role="status">The sun never gets between 2° and 42° above the horizon here today.</p>`; }
	return html`<section aria-label="Rainbow windows">
		<h2>Rainbow windows near ${values.lat ?? ''}°, ${values.lon ?? ''}°</h2>
		<p>Here’s when the sun is low enough today. All times are in UTC.</p>
		<ul>${windows.map((window) => { return html`<li><time datetime="${new Date(window.startMs).toISOString()}">${utcTime(window.startMs)}</time> – <time datetime="${new Date(window.endMs).toISOString()}">${utcTime(window.endMs)}</time> UTC</li>`; })}</ul>
		<p>Put the sun behind you. That usually means looking west in the morning and east in the evening.</p>
	</section>`;
}

/** @param {RainbowData} data */
function skyResults({ verdict }) {
	if (!verdict) { return html``; }
	return html`<section aria-label="Sky check result">
		<h2>Sky check result</h2>
		<p role="status">${verdict.likely ? `Rainbow likely — look ${verdict.direction}!` : 'No rainbow likely right now.'}</p>
		<ul aria-label="Rainbow factors">${verdict.factors.map((factor) => { return html`<li data-pass="${String(factor.pass)}">${factor.pass ? '✓' : '✗'} ${factor.label}</li>`; })}</ul>
		<p>I’m guessing from the local weather. You’ll have to look outside to find out for sure.</p>
	</section>`;
}

/** @param {RainbowData} [data] */
export function rainbowHourFragment(data = {}) {
	const { values = {}, error } = data;
	return html`<rainbow-hour><article data-rainbow>
		<header>
			<img src="./icon.svg" alt="" width="112" height="112" />
			<div><p>Raining with the sun out?</p><h1>Rainbow Hour</h1>
			<p>Turn your back to the sun and look toward the rain.</p></div>
		</header>
		<section aria-label="What makes a rainbow">
			<h2>What makes a rainbow</h2>
			<ul><li><strong>Rain in the air</strong> — falling now or recently.</li><li><strong>A low sun</strong> — between 2° and 42° high.</li><li><strong>Bright spells</strong> — broken cloud, so sunlight reaches the drops.</li></ul>
		</section>
		<section aria-label="When should I look?">
			<h2>When should I look?</h2>
			<p>Enter your latitude and longitude to see when the sun will be low enough, or check the weather right now.</p>
			${error && html`<p role="alert">${error}</p>`}
			<button type="button" class="btn btn--outline" data-locate hidden>Use my location</button>
			<form method="get" action="${paths.rainbow}" data-target="#main" aria-label="Rainbow conditions">
				<label for="lat">Latitude</label>
				<input id="lat" name="lat" type="number" step="any" min="-90" max="90" required value="${values.lat ?? ''}" />
				<label for="lon">Longitude</label>
				<input id="lon" name="lon" type="number" step="any" min="-180" max="180" required value="${values.lon ?? ''}" />
				<button type="submit" class="btn">Show rainbow windows</button>
				<button type="submit" name="sky" value="1" class="btn btn--outline">Check the sky now</button>
			</form>
			<p role="status" aria-label="Location" data-location></p>
			<p role="status" aria-label="Sun position" data-sun></p>
			${windowResults(data)}
			${skyResults(data)}
		</section>
		${data.vapidPublicKey && html`<push-subscription><form method="post" action="${paths.rainbowPush}" data-return="${paths.rainbow}" data-push data-key="${data.vapidPublicKey}" data-no-enhance hidden>
			<button type="submit" class="btn btn--outline" aria-pressed="false">Enable rainbow alerts</button>
		</form></push-subscription>`}
		<p role="status" aria-label="Browser features" data-browser-status></p>
		<p>When you check the sky, my server sends your coordinates to Open-Meteo. For alerts I save your approximate location (within about 1 km) and your device checks with Open-Meteo directly. Turn off alerts to remove your subscription.</p>
		<p><a href="${paths.apps}">All apps</a> · <a href="${paths.rainbowDocs}">About Rainbow Hour</a></p>
	</article></rainbow-hour>`;
}

/** @param {RainbowData} [data] */
export function rainbowHourPage(data = {}) {
	return layout({
		title: 'Rainbow Hour', path: paths.rainbow, app: 'rainbow-hour', user: data.user,
		description: 'Find out when to look for a rainbow and which way to face.',
		body: rainbowHourFragment(data),
		head: html`<meta name="theme-color" content="#38bdf8" /><link rel="manifest" href="./manifest.webmanifest" /><link rel="stylesheet" href="./styles.css" />`,
		scripts: html`<script type="module" src="./app.js" data-service-worker="./sw.js" data-scope="./"></script>`,
	});
}
