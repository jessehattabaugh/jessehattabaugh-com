import { html } from '../../shared/html.js';
import { mediaLimits, videoDurationRule } from '../../shared/messages/composer.js';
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
		app: options.slug,
		appScope: options.appPath,
		description: options.description,
		body: html`
			<article data-app-doc>
				<header>
					<div data-app-doc-hero>
						<img src="${options.appPath}icon.svg" alt="" width="64" height="64" />
						<div>
							<h1>About ${options.name}</h1>
							<p>${options.tagline}</p>
						</div>
					</div>
					<p><a href="${options.appPath}" class="btn">Open ${options.name}</a></p>
				</header>
				<section aria-labelledby="how-it-works">
					<h2 id="how-it-works">How it works</h2>
					${options.overview}
				</section>
				<section aria-labelledby="baseline-enhancements">
					<h2 id="baseline-enhancements">What does JavaScript do?</h2>
					${options.baseline}
					${options.enhancements}
				</section>
				<section aria-labelledby="privacy-limits">
					<h2 id="privacy-limits">What gets saved?</h2>
					${options.privacyAndLimits}
				</section>
				<p>
					<a href="${options.appPath}">Launch ${options.name}</a> &middot;
					<a href="${paths.apps}">All apps</a> &middot;
					<a href="https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/server/apps/${options.slug}" rel="noopener noreferrer">Server source</a> &middot;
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
		tagline: 'A sit-up-powered pocket pet named Mochi.',
		description: 'Documentation for Crunch Time: manual workout logging, optional motion sensing, voice cues, and device privacy.',
		overview: html`
			<p>Every sit-up you log earns one snack point. Every 50 sit-ups levels Mochi up, and 10 points buys Mochi a meal.</p>
			<p>Workouts and meals each send a unique idempotency ID so a shaky connection never awards double points—and spending points happens in a single conditional SQL statement.</p>
		`,
		baseline: html`
			<p><strong>With JavaScript off:</strong> Pick standard or twisting sit-ups, enter a count from 1 to 1,000, log the set, read your history, and feed Mochi through plain server-rendered forms.</p>
		`,
		enhancements: html`
			<p><strong>With JavaScript on:</strong></p>
			<ul>
				<li><strong>DeviceMotion rep counting:</strong> Hold your phone upright against your chest, wait 3 seconds while reclined, and teach Mochi three reps per style. The detector compares gravity tilt range, duration, a 16-sample motion profile, and gyroscope twist—it’s a personal heuristic, not a form coach.</li>
				<li><strong>Voice &amp; screen helpers:</strong> <code>SpeechSynthesis</code> calls out reps, opt-in <code>SpeechRecognition</code> listens for “pause”, “resume”, and “finish” (which may route through your browser vendor’s speech service), and Wake Lock keeps the screen from dimming mid-set.</li>
				<li><strong>Draft recovery:</strong> Unsaved manual counts stay on your device until you submit them.</li>
			</ul>
		`,
		privacyAndLimits: html`
			<p>Crunch Time keeps your workouts in D1 under its own signed 30-day device cookie instead of your site account. Clear cookies or leave it idle for 30 days and you start fresh with a new pet.</p>
			<p>Calibration data and unfinished counts stay local—raw motion samples never leave your phone. The PWA caches a public offline screen, while saving workouts and feeding Mochi require a connection.</p>
		`,
	});
}

export function lightsfinderDocs() {
	return appDocPage({
		slug: 'lightsfinder',
		name: 'Lightsfinder',
		path: paths.lightsfinderDocs,
		appPath: paths.lightsfinder,
		tagline: 'Where was that house with all the lights? And did they put them up again this year?',
		description: 'Find holiday lights, add a photo to the map and plan a drive that gets you back home in time.',
		overview: html`
			<p>Say you’ve got half an hour to drive around looking at Christmas lights. Which houses can you hit and still get home on time? Give Lightsfinder a starting point, a time budget, and a distance limit—then pick either the most stops or the highest-rated ones.</p>
			<p>The map opens on Seattle for the next fixed-date holiday, or pick <em>Other</em> to add your own. You can browse past seasons, while route planning sticks to displays confirmed up this season.</p>
			<p>OpenStreetMap and OSRM check up to 20 addresses and build a loop of up to 8 stops, including the drive home. It’s a best guess—it doesn’t know about traffic or how long you idle at the curb—and you can retry if the routing service hiccups.</p>
		`,
		baseline: html`
			<p>The map is an SVG. Even with JavaScript off you can follow links to pan and zoom, post photos, rate displays, report spam or dark houses, check awards, and plan a drive.</p>
		`,
		enhancements: html`
			<p>JavaScript adds drag-to-pan, pinch or scroll zoom, and keyboard navigation—plus current-location lookup, client-side photo resizing before upload, native sharing, and home-screen install.</p>
		`,
		privacyAndLimits: html`
			<p>Your photo, address, and map pin are public. Route planning sends coordinates to the routing service. The offline shell never caches private pages, photos, or map tiles.</p>
			<p>Verified accounts can post 10 sightings and upload 20 photos a day (JPEG, PNG, or WebP up to 750 KB, stored in Cloudflare R2; the server strips EXIF, XMP, and IPTC metadata). If you miss a required field, your uploaded photo waits 24 hours so you can finish the form.</p>
			<p>County, state, and country awards group sightings by the regions people enter. Multiple ratings from you on one house average into a single vote, and a display needs at least 3 distinct voters to qualify. Three spam flags hide a post for review; three “lights down” reports pull it from routes (or mark your own house down immediately).</p>
		`,
	});
}

export function messagesDocs() {
	return appDocPage({
		slug: 'messages',
		name: 'Jessages',
		path: paths.messagesDocs,
		appPath: paths.messages,
		tagline: 'What do you call a bunch of messages to Jesse? Well, I call them Jessages.',
		description: 'Read my posts, subscribe via RSS or send me a message. Here’s how to find my reply and what can show up in the public feed.',
		overview: html`
			<p>Got a question about something here? You could email me—or open Jessages, sign in, and click “New message”. You can attach a photo or clip if that’s easier than typing it all out.</p>
			<p>To check for my reply, come back and open “My messages”. Sign in with the same email on any other device and your thread is waiting there too.</p>
			<p><strong>Who can read it?</strong> Just you and me by default. If I publish a message you sent (and its attachment) under your name, it shows up on the public feed and in <a href="${paths.messagesFeed}">RSS</a>. Everything I post myself is public without signing in.</p>
		`,
		baseline: html`
			<p>Turn JavaScript off and you can still sign in with an email code, send messages, and click “Refresh messages” to check for my reply. YouTube video links show a thumbnail card that opens on YouTube.</p>
		`,
		enhancements: html`
			<p>With JavaScript on, you can paste an image directly into a post or message. You can preview or remove an attachment before sending and follow its upload and compression progress. Clicking an attached photo expands it in a full-screen lightbox with camera and exposure EXIF details and View Transition zoom (closing with the Close button, clicking outside the image, <code>Escape</code>, or the browser Back button). Without JavaScript, the photo opens in a CSS <code>:target</code> overlay. YouTube video links play inline when you press play, loading YouTube’s privacy-enhanced player (<code>youtube-nocookie.com</code>) only after interaction.</p>
			<p>Signed-in visitors can like posts on the feed or permalink page using plain server-rendered forms with JavaScript off, or inline with a sparkle animation when JavaScript is on (respecting reduced-motion preferences).</p>
			<p>Signed-in visitors can also reply to any public post using the reply button beneath it, opening the compose modal with the parent post above the form (with or without JavaScript). Replies stay private to the author and Jesse until Jesse marks them public, at which point they appear publicly beneath the post and increment its public reply count.</p>
			<p>The browser also <a href="${paths.colophon}">polls for replies automatically</a>, lets you add a passkey, and supports push notifications.</p>
			<p>Subscribe to post alerts to hear when I publish, or sign in for reply alerts. Keep in mind a snippet of the message appears in the notification banner.</p>
		`,
		privacyAndLimits: html`
			<p>When you’re signed in, your browser requests your picture from Gravatar using a hash of your email address. On wide screens, your account button also shows your name and a handle based on the part of your email before the @. Your Gravatar and handle stay off the public feed.</p>
			<p>Conversations and post likes live on the server behind a signed cookie (<code>__Host-msgsession</code>) shared across my apps, and media files are stored in Cloudflare R2.</p>
			<p>Attach a JPEG, PNG, WebP, or GIF up to ${mediaLimits.photoUpload}. For images over ${mediaLimits.photo}, the server uses Cloudflare Images to create a WebP up to ${mediaLimits.photo}. Raw location and camera EXIF metadata are always stripped from published JPEG, PNG, and WebP bytes. Before sending, a checkbox lets you choose whether to keep non-GPS camera, lens, exposure, and capture-date details for the photo lightbox (checked by default for public owner posts; unchecked by default for private messages and replies).</p>
			<p>Attach an MP4, WebM, or MOV up to ${mediaLimits.videoUpload}. ${videoDurationRule}. The server stores these clips temporarily in R2 and uses Cloudflare Media Transformations to compress them to an H.264 MP4 up to ${mediaLimits.video}. If compression fails, try a smaller file.</p>
			<p>The server fetches link previews for URLs you include (and caches YouTube video titles and thumbnails from YouTube’s oEmbed endpoint in R2 so pages do not contact YouTube until you press play). Installing the PWA caches the app shell. Reading and sending still require a connection.</p>
		`,
	});
}

export function rainbowHourDocs() {
	return appDocPage({
		slug: 'rainbow-hour',
		name: 'Rainbow Hour',
		path: paths.rainbowDocs,
		appPath: paths.rainbow,
		tagline: 'Never miss a rainbow. Live 0–100% sky score, customizable push alerts, and community sightings.',
		description: 'How Rainbow Hour turns seasonal sun-angle math, directional rain & sun-side cloud forecasts, cloud height, altitude, and Earth’s curve into a 0–100% sky score and customizable alerts.',
		overview: html`
			<p>Put the sun at your back! Physically, a primary rainbow clears the horizon whenever rain meets sunlight below 42° above the horizon, peaking higher as the sun sits lower. Rainbow Hour combines solar position, directional rain opposite the sun (out to 5–25 mi), cloud breaks toward the sun (~4–20 mi), estimated cloud-base height (<code>125 × (T − Td)</code>), your elevation, and refracted Earth-curvature geometry into a single <strong>0–100% rainbow score</strong> backed by four factor bars: Sun Angle, Sun-Side Sky, Rain Curtain, and Horizon View.</p>
			<p>When the sun is below 2° or above your ceiling (0% live score), the forecast card collapses into a compact countdown strip showing your next Rainbow Hour window so community sightings stay front and center. For longer or all-day polar windows where the sun rotates far across the sky, it samples every compass sector swept during the window so each time slot always matches the right bearings.</p>
		`,
		baseline: html`
			<p>Even with JavaScript off you can click “Manually input latitude/longitude”, enter your coordinates, set your alert threshold with the slider or preset links, expand “Advanced radar settings” to tune all five radar parameters (maximum sun angle, rain search radius, max sun-side clouds, minimum rain chance, and optional altitude), and switch between Nearby and Most Recent sightings.</p>
			<p>Signed-in verified users can also open the “Post a Rainbow Photo” modal, attach a photo and short message, enter coordinates or date/time manually or opt in to attaching location from photo metadata, like sightings, and post replies.</p>
		`,
		enhancements: html`
			<p>With JavaScript on, click “Check My Sky” to use browser geolocation (capturing optional GPS altitude when available), remember your location, alert threshold, and advanced radar settings in <code>localStorage</code> across visits, format window times in your local timezone, drag the 0–100% alert sensitivity slider to animate the sky cross-section diagram in real time, and subscribe to Web Push alerts right from your browser—with or without an account.</p>
			<p>When posting a rainbow photo with JavaScript on, the shared composer reads GPS coordinates and capture date/time from your photo’s EXIF metadata right in the browser, pre-fills the modal fields so you can edit or remove them before posting, previews the image with live upload progress, and lets signed-in users like posts inline with a sparkle animation. Clicking a rainbow photo expands it in a lightbox displaying camera and exposure EXIF details (and only showing capture date/time if you kept it on the post), closing via the Close button, clicking outside the image, <code>Escape</code>, or the browser Back button.</p>
			<p>Browsers cannot reliably schedule timed future background notifications inside a service worker, so my server runs a <strong>5-minute</strong> cron schedule and sends a Web Push alert whenever your live Rainbow Score meets or exceeds your chosen threshold during Rainbow Hour (at most once per 3-hour window).</p>
		`,
		privacyAndLimits: html`
			<p>Your chosen location, score threshold, and tuning settings stay in your browser’s <code>localStorage</code> so the app remembers your preferences without an account. Forecast checks send your coordinates and directional sample points to Open-Meteo from the server (cached for 5 minutes per rounded location, sun-angle bucket, and scan radius).</p>
			<p>If you enable notifications, your coordinates are rounded to 2 decimal places (roughly 1 km) and saved alongside your browser’s push endpoint, score threshold, and advanced radar preferences in D1 until you turn notifications off. New subscriptions are bounded by an active subscription cap.</p>
			<p>Rainbow photo posts accept JPEG, PNG, WebP, or GIF images up to 20 MB (stored in Cloudflare R2; images over 2 MB are compressed to WebP via Cloudflare Images) and short messages up to 500 characters. Verified accounts can share up to 5 rainbow photos or replies per day. When a photo includes both location and a timezone-aware capture time, Rainbow Hour calculates the sun’s altitude and shows a “Taken during Rainbow Hour” badge if it was captured in the 2°–42° rainbow sun band. Once you set a forecast location, recent sightings within your rain search radius appear in Nearby with approximate distance. You can uncheck “Include camera &amp; exposure details in photo viewer” before posting to omit camera, lens, and exposure details from the lightbox. The server strips EXIF, XMP, and IPTC metadata from published JPEG, PNG, and WebP files so only the details you choose to keep are shown on the post. Authors can delete their own posts and replies (and the site owner can remove posts for moderation), which deletes the stored photo from R2 and purges its cache.</p>
		`,
	});
}
