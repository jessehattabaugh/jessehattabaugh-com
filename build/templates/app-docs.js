import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';

/**
 * @typedef {object} AppDocOptions
 * @property {string} slug
 * @property {string} name
 * @property {string} path
 * @property {string} appPath
 * @property {string} tagline
 * @property {string} description
 * @property {import('../../shared/html.js').Raw} overview
 * @property {import('../../shared/html.js').Raw} baseline
 * @property {import('../../shared/html.js').Raw} enhancements
 * @property {import('../../shared/html.js').Raw} privacyAndLimits
 */

/** @param {AppDocOptions} options */
function appDocPage(options) {
	return layout({
		title: `About ${options.name}`,
		path: options.path,
		description: options.description,
		body: html`
			<article>
				<nav aria-label="Breadcrumb"><a href="${paths.apps}">Apps</a> / ${options.name}</nav>
				<h1>About ${options.name}</h1>
				<p>${options.tagline}</p>
				<p><a href="${options.appPath}" class="btn">Open ${options.name}</a></p>
				<section aria-labelledby="how-it-works">
					<h2 id="how-it-works">How it works</h2>
					${options.overview}
				</section>
				<section aria-labelledby="baseline-enhancements">
					<h2 id="baseline-enhancements">No-JavaScript baseline and enhancements</h2>
					${options.baseline}
					${options.enhancements}
				</section>
				<section aria-labelledby="privacy-limits">
					<h2 id="privacy-limits">Privacy, storage, and offline behavior</h2>
					${options.privacyAndLimits}
				</section>
				<p>
					<a href="${options.appPath}">Launch ${options.name}</a> ·
					<a href="https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/server/apps/${options.slug}" rel="noopener noreferrer">Server source</a> ·
					<a href="https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/apps/${options.slug}" rel="noopener noreferrer">Client source</a>
				</p>
			</article>
		`,
	});
}

export function crunchTimeDocs() {
	return appDocPage({
		slug: 'crunch-time',
		name: 'Crunch Time',
		path: paths.crunchDocs,
		appPath: paths.crunch,
		tagline: 'A situp-powered pocket pet with Mochi.',
		description: 'Documentation for Crunch Time: manual workout logging, optional motion sensing, voice cues, and device privacy.',
		overview: html`
			<p>Log situps to earn one snack point per repetition, level up Mochi every 50 situps, and spend 10 points to feed Mochi a meal.</p>
			<p>Each workout and meal submission uses a unique idempotency ID so retries never award duplicate points, and meal spending executes as a single conditional database statement.</p>
		`,
		baseline: html`
			<p><strong>Without JavaScript:</strong> Choosing standard or twisting situps, entering a repetition count (1–1000), saving workouts, reading recent history, and feeding Mochi all work through plain server-rendered HTML forms.</p>
		`,
		enhancements: html`
			<p><strong>Progressive enhancements:</strong></p>
			<ul>
				<li><strong>DeviceMotion sensing:</strong> Calibrate three complete examples per style (standard or twist) while holding the phone upright in portrait against your chest after a 3-second reclined settle. The detector compares gravity tilt range, duration, a 16-sample normalized motion profile, and phone-Y gyroscope rotation. These are personal heuristic comparisons rather than biomechanical form assessment.</li>
				<li><strong>Voice &amp; screen helpers:</strong> <code>SpeechSynthesis</code> speaks counts and encouragement, opt-in <code>SpeechRecognition</code> listens for “pause”, “resume”, and “finish” (which may use your browser vendor’s remote speech service), and Wake Lock keeps the screen awake during active sessions.</li>
				<li><strong>Local draft recovery:</strong> Unfinished manual counts are preserved locally before saving.</li>
			</ul>
		`,
		privacyAndLimits: html`
			<p>Crunch Time stores workouts in D1 under a separate signed 30-day device cookie rather than your site account. Clearing browser cookies or leaving the browser inactive for 30 days loses access to that pet.</p>
			<p>Calibration profiles and unfinished counts remain on your device, and raw motion samples are never uploaded. The installable PWA caches a public offline explanation rather than private history; saving workouts and feeding Mochi require a connection.</p>
		`,
	});
}

export function lightsfinderDocs() {
	return appDocPage({
		slug: 'lightsfinder',
		name: 'Lightsfinder',
		path: paths.lightsfinderDocs,
		appPath: paths.lightsfinder,
		tagline: 'Discover holiday lights, share photo sightings, and plan scenic driving loops.',
		description: 'Documentation for Lightsfinder: map exploration, photo sightings, community awards, road routing, and moderation.',
		overview: html`
			<p>Explore nearby holiday displays on an OpenStreetMap street map, view seasonal sightings with photos and ratings, check community awards by county, state, or country, and generate budgeted driving loops.</p>
			<p>By default, Lightsfinder starts in Seattle and selects the upcoming fixed-date holiday; the <em>Other</em> option supports custom festivals. Historical sightings from earlier seasons can be toggled as unconfirmed leads, but only active current-season sightings are included in driving routes.</p>
		`,
		baseline: html`
			<p><strong>Without JavaScript:</strong> Panning and zooming the SVG map via native navigation links, filtering by holiday/season/radius, reading sightings, publishing photos, rating displays, reporting spam or taken-down lights, viewing award standings, and planning road routes all work with plain HTML links and forms.</p>
		`,
		enhancements: html`
			<p><strong>Progressive enhancements:</strong> Pointer/touch dragging, pinch and wheel zoom, keyboard panning/zooming, browser geolocation for searches and routes, client-side photo resizing before upload, Web Share links, and PWA installation are layered on via feature detection.</p>
		`,
		privacyAndLimits: html`
			<ul>
				<li><strong>Posting &amp; photo limits:</strong> Verified accounts can publish up to 10 sightings and upload up to 20 raster photos per day. Photos (JPEG, PNG, or WebP up to 750 KB) have EXIF/XMP/IPTC metadata stripped on the server; valid photo drafts survive field validation errors for 24 hours.</li>
				<li><strong>Driving loops:</strong> Road routing uses public OpenStreetMap/OSRM (or a configured <code>OSRM_URL</code>), evaluates up to 20 candidate addresses and up to 8 distinct stops, and verifies return distance and time. Loops are approximate optimizations without live traffic, and routing outages show a 503 retry form.</li>
				<li><strong>Awards &amp; moderation:</strong> Standings group normalized addresses within community-supplied regions using one averaged vote per account/address and require at least 3 distinct voters to qualify for an award. Three distinct reports quarantine spam or mark lights taken down; authors can mark their own displays taken down immediately, and the site owner reviews reports.</li>
				<li><strong>Offline PWA:</strong> The service worker serves an offline fallback page and caches no private pages, photos, or map tiles.</li>
			</ul>
		`,
	});
}

export function messagesDocs() {
	return appDocPage({
		slug: 'messages',
		name: 'Jessages',
		path: paths.messagesDocs,
		appPath: paths.messages,
		tagline: 'Public microblog feed and verified direct messaging with Jesse.',
		description: 'Documentation for Jessages: public feed, RSS, email verification, passkeys, media attachments, and Web Push alerts.',
		overview: html`
			<p>Jessages combines a public microblog feed (with an RSS feed, link previews, photo/video attachments, and social share links) with private direct messaging between visitors and Jesse.</p>
			<p>Guest messages are stored immediately as <em>Unverified</em>. Opening a verification link shows a confirmation form whose POST atomically verifies the email, creates or confirms the conversation, and marks only that submission’s message as <em>Verified</em> before sending an owner notification.</p>
		`,
		baseline: html`
			<p><strong>Without JavaScript:</strong> Browsing the public feed, sending guest messages, signing in via email magic links, reading conversation history, refreshing replies, and managing owner feed visibility all work with native HTML forms and links.</p>
		`,
		enhancements: html`
			<p><strong>Progressive enhancements:</strong></p>
			<ul>
				<li><strong>Passkeys (WebAuthn):</strong> Signed-in visitors can enroll a passkey from account settings for faster sign-in across all site apps; legacy passkey accounts can also add a recovery email without losing conversations.</li>
				<li><strong>Web Push &amp; media previews:</strong> Visitors can subscribe to public post alerts, signed-in users can subscribe to reply alerts (with bounded text previews), and the owner composer previews selected media before upload.</li>
				<li><strong>Installable PWA:</strong> Caches the public app shell assets while keeping documents, fragments, and mutations network-first.</li>
			</ul>
		`,
		privacyAndLimits: html`
			<p>Authentication uses a single host-only signed cookie (<code>__Host-msgsession</code>) shared across all apps, with return destinations restricted to known site paths.</p>
			<p>Verified accounts may attach photos (JPEG, PNG, WebP, GIF up to 2 MB, with EXIF/XMP/IPTC metadata stripped) or videos (MP4, WebM, MOV up to 10 MB), streamed with HTTP byte-range support.</p>
		`,
	});
}

export function rainbowHourDocs() {
	return appDocPage({
		slug: 'rainbow-hour',
		name: 'Rainbow Hour',
		path: paths.rainbowDocs,
		appPath: paths.rainbow,
		tagline: 'Daily solar rainbow windows and live sky checks when rain clears under a low sun.',
		description: 'Documentation for Rainbow Hour: solar geometry, Open-Meteo sky checks, geolocation, and device-side push alerts.',
		overview: html`
			<p>Rainbow Hour calculates today’s UTC solar windows when the sun sits between 2° and 42° above the horizon and evaluates live Open-Meteo weather (recent rain, low sun, and broken cloud cover) to tell you whether a rainbow is likely and which direction to look.</p>
		`,
		baseline: html`
			<p><strong>Without JavaScript:</strong> Entering latitude and longitude manually computes today’s rainbow windows and runs live sky checks on the Worker.</p>
		`,
		enhancements: html`
			<p><strong>Progressive enhancements:</strong> Browser Geolocation fills the coordinate form, and opt-in Web Push alerts check sky conditions locally inside the service worker.</p>
			<p>On production, a 15-minute cron checks which subscribed devices currently have the sun inside the rainbow band and sends a wake push. The service worker reads the device’s coordinates from IndexedDB, queries Open-Meteo directly, and displays a notification only when rainbow conditions pass.</p>
		`,
		privacyAndLimits: html`
			<p>Manual sky checks proxy your coordinates through the Worker to Open-Meteo. Automatic push alerts store coordinates rounded to roughly 1 km precision in D1 and IndexedDB; disabling alerts removes your server subscription.</p>
		`,
	});
}
