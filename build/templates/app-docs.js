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
					<h2 id="baseline-enhancements">What does JavaScript do?</h2>
					${options.baseline}
					${options.enhancements}
				</section>
				<section aria-labelledby="privacy-limits">
					<h2 id="privacy-limits">What gets saved?</h2>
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
		tagline: 'Where was that house with all the lights? And did they put them up again this year?',
		description: 'Find holiday lights, add a photo to the map and plan a drive that gets you back home in time.',
		overview: html`
			<p>Say you've got half an hour to drive around looking at Christmas lights. Which houses can you get to and still get home in half an hour? Give Lightsfinder a starting point, a time limit and a distance limit. You can try to see as many displays as possible or start with the highest rated ones.</p>
			<p>The map starts in Seattle with the next holiday that falls on a fixed date. Pick <em>Other</em> to add your own. You can look up last year's sightings, but when I plan a drive I only include displays that are still up according to this season’s sightings.</p>
			<p>I use OpenStreetMap and OSRM to check up to 20 addresses and put together a trip with up to 8 stops, including the drive home in the estimate. The route is a best guess. It doesn't account for traffic or how long you spend staring at somebody's lawn. If the routing service is down you can retry the same search.</p>
		`,
		baseline: html`
			<p>The map is an SVG. Even with JavaScript off you can follow links to move around and zoom in. Searching, posting photos, rating displays, reporting spam or missing lights, looking up awards and planning a drive all work with links and forms.</p>
		`,
		enhancements: html`
			<p>JavaScript lets you drag the map, zoom with two fingers or a scroll wheel and use the keyboard to move around. Depending on your browser you can also use your current location, resize photos before uploading them, share a link or install the app.</p>
		`,
		privacyAndLimits: html`
			<p>Your photo, the address and the map coordinates are public. Planning a drive sends coordinates to the routing service. The offline page doesn't save copies of your private pages, photos or map tiles.</p>
			<p>Once you've verified your email you can post 10 sightings and upload 20 photos a day. Use JPEG, PNG or WebP files up to 750 KB each. The server strips EXIF, XMP and IPTC metadata. If you miss a field on the form, your photo is saved for 24 hours so you can finish the post.</p>
			<p>For county, state and country awards I group sightings by address using the regions people enter. If you rate the same house several times I average your ratings into one vote. It takes at least 3 different voters to qualify for an award.</p>
			<p>If 3 different people report spam I hide the post for review. If 3 people say the lights came down I take that house off the route. You can report your own lights as taken down right away. I review the reports.</p>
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
			<p>Say you’ve got a question about something I wrote here. You could email me. Or you could open Jessages, sign in and click “New message”. You can even send me a picture if that’s easier than explaining what you’re talking about.</p>
			<p>So how do you get my reply? Come back and click “My messages”. If you’re on another computer, sign in with the same email address and there’s our conversation.</p>
			<p><strong>Who else can read it?</strong> Initially just you and me. I can publish a message you send me, including any attachment, under your name. Then anybody can read it here or in the <a href="${paths.messagesFeed}">RSS feed</a>.</p>
			<p>I also post stuff here myself. You don’t have to sign in to read it or subscribe to the feed.</p>
		`,
		baseline: html`
			<p>Try turning JavaScript off. You can still sign in with an email link, send a message and click “Refresh messages” to see if I’ve replied.</p>
		`,
		enhancements: html`
			<p>With JavaScript on, your browser can <a href="${paths.colophon}">check for replies for you</a>. You can also preview a picture or video before you send it, add a passkey to your account or ask for notifications.</p>
			<p>Turn on post notifications to find out when I publish something. Sign in to get notified when I reply. A little bit of the message shows up in the notification, which is worth keeping in mind if other people can see your screen.</p>
		`,
		privacyAndLimits: html`
			<p>I save our conversation on the server. A signed cookie (<code>__Host-msgsession</code>) keeps you signed in across my apps on this site. If you use a passkey, you can add a recovery email so you can get back to your messages on another device.</p>
			<p>You can attach a JPEG, PNG, WebP or GIF up to 2 MB, or an MP4, WebM or MOV up to 10 MB. The server strips metadata from JPEG, PNG and WebP images. GIFs and videos keep their original data. If you include a link, the server may visit it to get a preview.</p>
			<p>If you install Jessages, your browser saves a copy of the files it needs to put the page together. You still need an internet connection to read or send messages.</p>
		`,
	});
}

export function rainbowHourDocs() {
	return appDocPage({
		slug: 'rainbow-hour',
		name: 'Rainbow Hour',
		path: paths.rainbowDocs,
		appPath: paths.rainbow,
		tagline: 'It’s raining and the sun’s out. Which way do you look?',
		description: 'How I use the position of the sun and the local weather to figure out when and where to look for a rainbow.',
		overview: html`
			<p>Put the sun behind you. Now if there's some rain in front of you and the sun is low enough, you might see a rainbow.</p>
			<p>So how low is low enough? I calculate when the sun will be between 2° and 42° above the horizon at your location. Those are the times you see listed in UTC. I can figure that part out even if it hasn't rained in a month.</p>
			<p>To find out if it's worth going outside right now, I also check Open-Meteo for recent rain and a break in the clouds. If things look promising I'll tell you which direction to look.</p>
		`,
		baseline: html`
			<p>Give me a latitude and longitude and I can do all of that on the server. If you have JavaScript turned on you can ask your browser to fill in the coordinates for you.</p>
		`,
		enhancements: html`
			<p>You can also ask for alerts. Every 15 minutes my server checks where the sun is for people who've signed up. If it's low enough, the server can wake up your browser about once an hour. A service worker on your device checks the weather and only sends you a rainbow alert if the conditions look right.</p>
		`,
		privacyAndLimits: html`
			<p>When you click “Check the sky now” my server sends the coordinates you entered to Open-Meteo. For alerts I round them to 2 decimal places (roughly a kilometer) and save them on the server in D1 and on your device in IndexedDB. Your device sends those coordinates directly to Open-Meteo for automatic checks. Turning off alerts removes your subscription from the server.</p>
		`,
	});
}
