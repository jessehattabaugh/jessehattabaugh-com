import { siteAccount } from '../../shared/templates/account.js';
import { appInstall } from '../../shared/templates/app-install.js';
import { codeBlockHead, codeExample } from '../../shared/templates/code-example.js';
import { composeDialog, postAuthor, postAvatar, postTime, replyControl } from '../../shared/templates/compose-dialog.js';
import { geoLocation } from '../../shared/templates/geo-location.js';
import { imageCarousel } from '../../shared/templates/image-carousel.js';
import { imageThumbnail } from '../../shared/templates/image-thumbnail.js';
import { photoMetadataDetails, postBadge, postCard } from '../../shared/templates/post-card.js';
import { html } from '../../shared/html.js';
import { layout } from '../../shared/templates/layout.js';
import { mediaPicker, uploadFeedback } from '../../shared/templates/post-composer.js';
import { postLike } from '../../shared/templates/post-like.js';
import { pushSubscription } from '../../shared/templates/push-subscription.js';
import { relativeTime } from '../../shared/templates/relative-time.js';
import { webCounter } from '../../shared/templates/web-counter.js';
import { paths } from '../../shared/routes.js';
import { componentCatalog, componentDeclarations } from '../component-catalog.js';
import { apiTable } from '../shared/cem-docs.js';
import { breadcrumb } from '../shared/breadcrumb.js';

const componentsHead = html`${codeBlockHead}<link rel="stylesheet" href="${paths.appInstall}styles.css" /><link rel="stylesheet" href="${paths.pushSubscription}styles.css" /><link rel="stylesheet" href="${paths.siteAccount}styles.css" /><link rel="stylesheet" href="${paths.imageThumbnail}styles.css" /><link rel="stylesheet" href="${paths.imageCarousel}styles.css" /><link rel="stylesheet" href="${paths.postCard}styles.css" /><link rel="stylesheet" href="${paths.postLike}styles.css" /><link rel="stylesheet" href="${paths.postComposer}styles.css" /><link rel="stylesheet" href="${paths.composeDialog}styles.css" /><link rel="stylesheet" href="${paths.geoLocation}styles.css" /><link rel="stylesheet" href="${paths.relativeTime}styles.css" />`;

const sampleExif = {
	camera: 'Fujifilm X-T5',
	lens: 'XF35mmF1.4 R',
	focalLengthMm: 35,
	focalLength35mm: 53,
	fNumber: 2,
	exposureTime: '1/250s',
	iso: 400,
	takenAt: '2026-10-12T18:30Z',
};

// eslint-disable-next-line camelcase
const sampleUser = { display_name: 'Jesse Hattabaugh', email: 'jesse@jessehattabaugh.com', avatar: paths.avatar };

/** @param {string} label @param {string} language @param {string} source */
function code(label, language, source) {
	return codeExample({ caption: `${label} · ${language}`, label, language: language.toLowerCase(), source });
}

/** Component-specific showcases; add a renderer alongside each new catalog entry.
 * @type {Map<string, () => import('../../shared/html.js').Raw>} */
const showcases = new Map([
	['app-install', () => {
		return appInstall({ native: false });
	}],
	['code-block', () => { return code('Sample markup', 'HTML', '<button type="button">Save</button>'); }],
	['compose-dialog', () => {
		return html`<div data-compose-demo>
			<a href="#catalog-compose-dialog" class="btn btn--outline" data-compose-trigger>Open composer</a>
			${composeDialog({
				id: 'catalog-compose-dialog',
				titleId: 'catalog-compose-title',
				title: 'New post',
				closeHref: paths.components,
				body: html`<form method="post" action="${paths.components}" data-composer aria-label="Sample composer"><label for="catalog-compose-text">Message</label><textarea id="catalog-compose-text" name="content" rows="2" placeholder="Write something…"></textarea><button type="submit" class="btn" data-composer-submit>Post</button></form>`,
			})}
		</div>`;
	}],
	['geo-location', () => {
		return geoLocation({
			latitude: 45.5152,
			longitude: -122.6784,
			label: 'Portland, OR',
			resolved: true,
			endpoint: paths.geocode,
		});
	}],
	['image-carousel', () => {
		return imageCarousel({
			id: 'catalog-carousel',
			label: 'Sample photos',
			closeHref: paths.components,
			images: [
				{
					id: 'catalog-carousel-1',
					src: paths.portrait,
					alt: 'Sample carousel photo one',
					width: 640,
					height: 805,
					exif: sampleExif,
				},
				{
					id: 'catalog-carousel-2',
					src: `${paths.messages}banner.webp`,
					alt: 'Sample carousel photo two',
					width: 1200,
					height: 400,
				},
				{
					id: 'catalog-carousel-3',
					src: paths.heroArtLight,
					alt: 'Sample carousel photo three',
					width: 1024,
					height: 1024,
				},
			],
		});
	}],
	['image-thumbnail', () => {
		return html`<div id="catalog-thumbnail-demo" data-lightbox-demo>
			${imageThumbnail({
				id: 'catalog-demo',
				src: paths.portrait,
				alt: 'Portrait of Jesse Hattabaugh',
				width: 640,
				height: 805,
				exif: sampleExif,
				closeHref: '#catalog-thumbnail-demo',
			})}
		</div>`;
	}],
	['post-card', () => {
		return html`<div id="post-card-catalog-demo">${postCard({
			id: 'catalog-post-card',
			avatar: postAvatar({ senderName: 'Jesse', senderIsOwner: 1, lazy: true }),
			header: html`<div data-post-byline>${postAuthor({ senderName: 'Jesse', senderIsOwner: 1 })}<div data-post-submeta>${postTime('2026-12-26T12:00:00.000Z')}</div></div>`,
			body: html`<p data-post-body>Captured a quick street portrait before sunset.</p>`,
			photo: {
				id: 'catalog-post-card',
				src: paths.portrait,
				alt: 'Sample post card photo',
				width: 640,
				height: 805,
				exif: sampleExif,
				closeHref: '#post-card-catalog-demo',
			},
			badge: postBadge({
				id: 'post-badge-catalog-demo',
				icon: '📷',
				label: 'Shot on 35mm',
				detail: 'Fujifilm X-T5 · f/2 · ISO 400',
			}),
			meta: photoMetadataDetails([
				html`<li>Location: 45.5152°, -122.6784°</li>`,
				html`<li>Taken <time datetime="2026-11-05T15:07-08:00">Nov 5, 2026, 3:07 PM</time></li>`,
			]),
			footer: replyControl({ href: paths.postCard, postId: 'catalog-post-card', replyCount: 2 }),
		})}</div>`;
	}],
	['post-composer', () => {
		return html`<post-composer><form method="post" action="${paths.components}" data-composer aria-label="Sample post composer">
			<label for="catalog-composer-text">Message</label>
			<textarea id="catalog-composer-text" name="content" rows="2" placeholder="What’s happening?"></textarea>
			${mediaPicker({ prefix: 'catalog-composer', label: 'Photo or video (optional)', accept: 'image/jpeg,image/png,image/webp,image/gif', hint: 'Choose a photo to preview it locally.' })}
			${uploadFeedback('catalog-composer', true)}
			<button type="submit" class="btn" data-composer-submit>Post</button>
		</form></post-composer>`;
	}],
	['post-like', () => {
		return postLike({ action: paths.messagesLike, postId: 'demo-post', likeCount: 4, likedByViewer: false });
	}],
	['push-subscription', () => {
		return pushSubscription({ action: paths.messagePush, returnTo: paths.components, vapidPublicKey: 'demo', label: 'Enable notifications' });
	}],
	['relative-time', () => {
		return relativeTime('2026-12-26T12:00:00.000Z');
	}],
	['site-account', () => {
		return siteAccount({ user: sampleUser, returnTo: paths.siteAccount, menuId: 'catalog-account-menu', navLabel: 'Site account example' });
	}],
	['web-counter', () => { return html`${webCounter(1234)}`; }],
]);

export function components() {
	return layout({
		head: componentsHead,
		title: 'Components',
		path: paths.components,
		description:
			'Reusable Custom Elements by Jesse Hattabaugh. Native HTML, ES modules, attributes down and events up.',
		body: html`<article data-components>
			<p data-eyebrow class="chip">Web Standard Custom Elements</p>
			<h1>Components</h1>
			<p>
				These are the actual Custom Elements running this site. Plain HTML underneath,
				attributes down, events up&mdash;drop them into a static site, a framework app,
				or a single HTML file with zero build step.
			</p>
			${componentCatalog.map((component) => {
				const showcase = showcases.get(component.tag);
				return html`<section aria-label="${component.tag}">
					<h2><a href="${component.path}">${component.name ?? component.tag}</a></h2>
					<p>${component.description}</p>
					${showcase && html`<div data-live-example>${showcase()}</div>`}
					<p>
						<a href="${component.path}" aria-label="Documentation and examples for ${component.name ?? component.tag}">Documentation and examples</a> &middot;
						<a href="${component.source}" aria-label="Source on GitHub for ${component.name ?? component.tag}">Source on GitHub</a> &middot;
						<a href="${component.manifest}" aria-label="Custom Elements Manifest for ${component.name ?? component.tag}">Custom Elements Manifest</a>
					</p>
				</section>
				<hr />`;
			})}
			<section aria-labelledby="usage">
				<h2 id="usage">Use them on your own site</h2>
				<p>
					Copy a component directory, keep its README, license, and manifest alongside
					the module, and import it natively in the browser.
				</p>
				${code(
					'Use a component on your own site',
					'HTML',
					`<script type="module" src="/vendor/web-counter/index.js"></script>
<web-counter value="1234"></web-counter>`,
				)}
				<p>
					Every component ships a
					<a href="https://custom-elements-manifest.open-wc.org/">Custom Elements Manifest</a>
					(<code>custom-elements.json</code>) for editor autocomplete and API docs. Grab the
					<a href="/custom-elements.json">site-wide Custom Elements Manifest</a>, browse the
					<a href="/components/catalog.json">component catalog JSON</a>, or regenerate one
					after vendoring:
				</p>
				${code(
					'Regenerate a vendored manifest',
					'Shell',
					`npm install --save-dev @custom-elements-manifest/analyzer
npx cem analyze --globs "vendor/web-counter/**/*.js"`,
				)}
			</section>
		</article>`,
	});
}

export function appInstallPage() {
	const api = componentDeclarations.get('app-install');
	return layout({ head: componentsHead, title: 'App Install', path: paths.appInstall,
		description: 'Add progressive web app installation with native <install>, beforeinstallprompt, navigator.install(), and a fallback instructions link.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'App Install', href: paths.appInstall }])}
			<h1>App Install</h1>
			<p>${api?.description ?? 'Reveals and drives an app install control using native <install>, beforeinstallprompt, navigator.install(), or a fallback instructions link.'}</p>
			<section aria-labelledby="app-install-button-example">
				<h2 id="app-install-button-example">Prompt button with instructions fallback</h2>
				<div data-live-example>${appInstall({ native: false })}</div>
			</section>
			<section aria-labelledby="app-install-native-example">
				<h2 id="app-install-native-example">Native install element with fallback</h2>
				<div data-live-example>${appInstall()}</div>
			</section>
			<section aria-labelledby="app-install-usage">
				<h2 id="app-install-usage">Usage</h2>
				${code('App Install HTML', 'HTML', `<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<app-install>
	<install>
		<a href="/apps/install/" data-install-instructions>
			<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="./icons.svg#install" /></svg>
			<span>Install app</span>
		</a>
	</install>
	<button type="button" data-install hidden>
		<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="./icons.svg#install" /></svg>
		<span>Install app</span>
	</button>
</app-install>`)}
				<p>Keep <code>styles.css</code> and <code>icons.svg</code> next to <code>index.js</code> so styling, icons, standalone hiding, forced-colors outlines, and reduced-motion fallbacks stay packaged with the element. Without JavaScript, supporting browsers show the native <code>&lt;install&gt;</code> button and all other browsers show the fallback link.</p>
				<p>When JavaScript loads, the element appends a detected browser anchor (such as <code>#chrome</code> or <code>#ios</code>) to <code>[data-install-instructions]</code>, hides itself in standalone display modes, and swaps between the fallback link and <code>[data-install]</code> whenever <code>beforeinstallprompt</code> or <code>navigator.install()</code> is available.</p>
			</section>
			${api && html`<section aria-labelledby="app-install-api">
				<h2 id="app-install-api">API</h2>
				${apiTable('Light-DOM hooks', api['x-markup'], 'app-install')}
				${apiTable('CSS custom properties', api.cssProperties, 'app-install')}
			</section>`}
			<p><a href="${paths.appInstall}index.js">ES module</a> &middot; <a href="${paths.appInstall}styles.css">Stylesheet</a> &middot; <a href="${paths.appInstall}icons.svg">Icons sprite</a> &middot; <a href="${paths.appInstall}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.appInstall}README.md">Component README</a> &middot; <a href="${paths.appInstall}LICENSE">MIT License</a></p>
		</article>` });
}

export function pushSubscriptionPage() {
	const api = componentDeclarations.get('push-subscription');
	return layout({ head: componentsHead, title: 'Push Subscription', path: paths.pushSubscription,
		description: 'Add Web Push notification opt-in with a server-backed form, PushManager sync, and a browser-tailored fallback link.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Push Subscription', href: paths.pushSubscription }])}
			<h1>Push Subscription</h1>
			<p>${api?.description ?? 'Enhances a server-rendered push toggle form with PushManager subscription sync and submission.'}</p>
			<section aria-labelledby="sample-push">
				<h2 id="sample-push">Sample control</h2>
				<div data-live-example>${pushSubscription({ action: paths.messagePush, returnTo: paths.pushSubscription, vapidPublicKey: 'demo', label: 'Enable notifications' })}</div>
				<p>Both controls stay hidden without JavaScript. On pages without a registered push-capable service worker (like this documentation page), JavaScript reveals the fallback link tailored to your browser’s notification settings guide.</p>
			</section>
			<section aria-labelledby="push-subscription-usage">
				<h2 id="push-subscription-usage">Usage</h2>
				${code('Push Subscription HTML', 'HTML', `<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<push-subscription service-worker="./sw.js" scope="./">
	<form method="post" action="/push" data-return="/" data-push data-key="YOUR_VAPID_PUBLIC_KEY" hidden>
		<button type="submit" aria-pressed="false"><span data-label>Enable notifications</span></button>
	</form>
	<a href="/apps/notifications/" data-push-instructions hidden><span data-label>Enable notifications</span></a>
</push-subscription>`)}
				<p>Keep <code>styles.css</code> next to <code>index.js</code> so styling, disabled states, forced-colors outlines, and reduced-motion fallbacks stay packaged with the element. Pass <code>service-worker</code> and optional <code>scope</code> attributes on the element, or let it reuse a page’s <code>script[data-service-worker]</code> tag or existing registration.</p>
				<p>When push notifications are blocked or denied in a supported browser, the element shows <code>[data-push-instructions]</code> with a browser anchor (such as <code>#chrome</code> or <code>#ios</code>) and navigates there directly if the user clicks Enable after permission is denied.</p>
			</section>
			${api && html`<section aria-labelledby="push-subscription-api">
				<h2 id="push-subscription-api">API</h2>
				${apiTable('Attributes', api.attributes, 'push-subscription')}
				${apiTable('Events', api.events, 'push-subscription')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'push-subscription')}
				${apiTable('CSS custom properties', api.cssProperties, 'push-subscription')}
			</section>`}
			<p><a href="${paths.pushSubscription}index.js">ES module</a> &middot; <a href="${paths.pushSubscription}styles.css">Stylesheet</a> &middot; <a href="${paths.pushSubscription}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.pushSubscription}README.md">Component README</a> &middot; <a href="${paths.pushSubscription}LICENSE">MIT License</a></p>
		</article>` });
}

export function siteAccountPage() {
	const api = componentDeclarations.get('site-account');
	return layout({ head: componentsHead, title: 'Site Account', path: paths.siteAccount,
		description: 'Display a user avatar and single-line identity button that opens a native popover account menu and collapses on narrow screens.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Site Account', href: paths.siteAccount }])}
			<h1>Site Account</h1>
			<p>${api?.description ?? 'Displays a user avatar and single-line identity button that opens a native popover account menu.'}</p>
			<section aria-labelledby="site-account-signed-in">
				<h2 id="site-account-signed-in">Signed-in account</h2>
				<div data-live-example>${siteAccount({ user: sampleUser, returnTo: paths.siteAccount, menuId: 'account-menu-signed-in', navLabel: 'Signed-in account example' })}</div>
				<p>Long display names and handles truncate on a single line. Below <code>48rem</code> (or inside a container narrower than <code>13rem</code>), the trigger collapses to the circular avatar.</p>
			</section>
			<section aria-labelledby="site-account-signed-out">
				<h2 id="site-account-signed-out">Signed-out visitor</h2>
				<div data-live-example>${siteAccount({ user: null, returnTo: paths.siteAccount, menuId: 'account-menu-signed-out', navLabel: 'Signed-out account example' })}</div>
			</section>
			<section aria-labelledby="site-account-compact">
				<h2 id="site-account-compact">Compact avatar-only trigger</h2>
				<div data-live-example>${siteAccount({ user: sampleUser, returnTo: paths.siteAccount, menuId: 'account-menu-compact', navLabel: 'Compact account example', compact: true })}</div>
			</section>
			<section aria-labelledby="site-account-usage">
				<h2 id="site-account-usage">Usage</h2>
				${code('Site Account HTML', 'HTML', `<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<site-account>
	<nav aria-label="Site account">
		<button type="button" popovertarget="account-menu" aria-label="Account menu for Jesse Hattabaugh">
			<span data-avatar><img src="/branding/avatar-96.png" alt="" width="40" height="40" /></span>
			<span data-identity>
				<strong>Jesse Hattabaugh</strong>
				<span>@jesse</span>
			</span>
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" data-menu-indicator>
				<use href="./icons.svg#more" />
			</svg>
		</button>
		<div popover id="account-menu">
			<a href="/account">Your account</a>
			<form method="post" action="/logout" aria-label="Sign out">
				<button type="submit">Sign out</button>
			</form>
			<a href="/">Back to jessehattabaugh.com</a>
		</div>
	</nav>
</site-account>`)}
				<p>Keep <code>styles.css</code> and <code>icons.svg</code> next to <code>index.js</code>. Without JavaScript, the native <code>popovertarget</code> attribute still opens and closes the account menu, and light-dismiss and <code>Escape</code> work natively. Adding <code>index.js</code> synchronizes <code>aria-expanded</code>, dispatches <code>site-account-toggle</code>, supports <code>ArrowDown</code>/<code>ArrowUp</code> focus into the menu, and provides a coordinate fallback for browsers without CSS Anchor Positioning.</p>
				<p>The widget automatically inherits host <code>color-scheme</code>, <code>--color-surface</code>, <code>--color-text</code>, <code>--color-text-muted</code>, <code>--color-accent</code>, <code>--color-accent-soft</code>, <code>--color-border</code>, <code>--font-sans</code>, and <code>--radius</code> tokens (falling back to system colors and derived tints on standalone pages), and exposes <code>--site-account-*</code> custom properties for targeted overrides.</p>
			</section>
			${api && html`<section aria-labelledby="site-account-api">
				<h2 id="site-account-api">API</h2>
				${apiTable('Attributes', api.attributes, 'site-account')}
				${apiTable('Events', api.events, 'site-account')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'site-account')}
				${apiTable('CSS custom properties', api.cssProperties, 'site-account')}
			</section>`}
			<p><a href="${paths.siteAccount}index.js">ES module</a> &middot; <a href="${paths.siteAccount}styles.css">Stylesheet</a> &middot; <a href="${paths.siteAccount}icons.svg">Icons sprite</a> &middot; <a href="${paths.siteAccount}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.siteAccount}README.md">Component README</a> &middot; <a href="${paths.siteAccount}LICENSE">MIT License</a></p>
		</article>` });
}

export function webCounterPage() {
	const api = componentDeclarations.get('web-counter');
	return layout({ head: codeBlockHead, title: 'Web Counter', path: paths.webCounter,
		description: 'Display a page view count with a reusable custom element and native HTML fallback.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Web Counter', href: paths.webCounter }])}
			<h1>Web Counter</h1>
			<p>${api?.description ?? 'Display a page-view count on rolling digits styled like a mechanical odometer.'}</p>
			<section aria-labelledby="sample-counter"><h2 id="sample-counter">Sample counter</h2><div data-live-example>${webCounter(1234, '2')}</div></section>
			<section aria-labelledby="web-counter-usage">
				<h2 id="web-counter-usage">Usage</h2>
				${code('Web Counter HTML', 'HTML', `<script type="module" src="./index.js"></script>
<web-counter value="1234"></web-counter>`)}
				<p>Keep <code>styles.css</code> next to <code>index.js</code>; the element loads it inside its shadow root. <code>value</code> accepts decimal integers from <code>0</code> through <code>Number.MAX_SAFE_INTEGER</code>, stays blank until a valid count arrives, and ignores invalid updates.</p>
				<p><code>leading-zeros</code> accepts <code>0</code> through <code>16</code> (<code>0</code> hides leading zeros; absent or invalid defaults to one). Reels roll once on arrival and skip motion under <code>prefers-reduced-motion: reduce</code>.</p>
				<p>The counter automatically inherits host <code>--color-surface</code>, <code>--color-text</code>, <code>--color-accent</code>, <code>--color-border</code>, <code>--color-border-strong</code>, <code>--font-mono</code>, and <code>--radius</code> tokens (falling back to system colors on standalone pages), and exposes <code>--web-counter-*</code> custom properties for targeted overrides.</p>
			</section>
			<section aria-labelledby="web-counter-ssr">
				<h2 id="web-counter-ssr">Server rendering and fallback</h2>
				<p>For zero-JS SSR, place <code>&lt;template shadowrootmode="open"&gt;</code> inside <code>&lt;web-counter&gt;</code> with the stylesheet link, an <code>&lt;output aria-label="Page views"&gt;</code> holding the initial count (and optional digit wheels), and <code>&lt;slot name="label"&gt;Page views&lt;/slot&gt;</code>. Upgrading reuses that output, a light-DOM <code>&lt;output&gt;</code> covers browsers without Declarative Shadow DOM, and <code>slot="label"</code> overrides the caption.</p>
			</section>
			${api && html`<section aria-labelledby="web-counter-api">
				<h2 id="web-counter-api">API</h2>
				${apiTable('Attributes', api.attributes, 'web-counter')}
				${apiTable('Slots', api.slots, 'web-counter')}
				${apiTable('CSS custom properties', api.cssProperties, 'web-counter')}
			</section>`}
			<p><a href="${paths.webCounter}index.js">ES module</a> &middot; <a href="${paths.webCounter}styles.css">Stylesheet</a> &middot; <a href="${paths.webCounter}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.webCounter}README.md">Component README</a> &middot; <a href="${paths.webCounter}LICENSE">MIT License</a></p>
		</article>` });
}

export function composeDialogPage() {
	const api = componentDeclarations.get('compose-dialog');
	return layout({ head: componentsHead, title: 'Compose Dialog', path: paths.composeDialog,
		description: 'Upgrade a server-rendered compose dialog to a modal with reply context previews, light-dismiss fallback, and URL history cleanup.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Compose Dialog', href: paths.composeDialog }])}
			<h1>Compose Dialog</h1>
			<p>${api?.description ?? 'Upgrades a server-rendered compose <dialog> to a true modal and intercepts open, reply, and close links.'}</p>
			<section aria-labelledby="compose-dialog-example">
				<h2 id="compose-dialog-example">Interactive modal with reply context</h2>
				<div data-live-example>
					<article data-post="demo-1">
						<div data-post-avatar><span aria-hidden="true">J</span></div>
						<div data-post-content>
							<header><strong>Jesse</strong> ${postTime('2026-12-26T12:00:00.000Z')}</header>
							<p data-post-body>Spotted a faint double rainbow over the river this evening.</p>
							<footer>${replyControl({ href: `${paths.composeDialog}?replyTo=demo-1`, postId: 'demo-1', replyCount: 2 })}</footer>
						</div>
					</article>
					<p><a href="${paths.composeDialog}?compose=1" class="btn" data-compose-trigger>New post</a></p>
					${composeDialog({
						id: 'demo-compose-dialog',
						titleId: 'demo-compose-title',
						title: 'New post',
						closeHref: paths.composeDialog,
						attrs: html` compose-title="New post" reply-title="Reply" compose-submit="Post" reply-submit="Reply"`,
						body: html`<form method="dialog" data-composer aria-label="Sample compose dialog">
							<input type="hidden" name="replyTo" value="" />
							<input type="hidden" name="returnTo" value="feed" />
							<input type="hidden" name="returnPostId" value="" />
							<label for="demo-compose-text">Message</label>
							<textarea id="demo-compose-text" name="content" rows="3" placeholder="Write a message…"></textarea>
							<button type="submit" class="btn" data-composer-submit>Post</button>
						</form>`,
					})}
				</div>
			</section>
			<section aria-labelledby="compose-dialog-usage">
				<h2 id="compose-dialog-usage">Usage</h2>
				${code('Compose Dialog HTML', 'HTML', `<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<a href="?compose=1" data-compose-trigger>New post</a>
<compose-dialog compose-title="New post" reply-title="Reply">
	<dialog id="compose-dialog" closedby="any" data-compose-dialog aria-labelledby="compose-dialog-title">
		<header>
			<h2 id="compose-dialog-title" data-dialog-title>New post</h2>
			<a href="./" aria-label="Close composer" data-dialog-close>Close</a>
		</header>
		<div data-reply-context hidden>…</div>
		<form method="post" action="/posts" data-composer>…</form>
	</dialog>
</compose-dialog>`)}
				<p>Keep <code>styles.css</code> and <code>icons.svg</code> next to <code>index.js</code>. Without JavaScript, links navigate to the server-rendered route with the dialog <code>open</code>. With JavaScript, clicks open the dialog as a true modal, copy reply context from the target post, fall back to manual outside-click dismissal where <code>closedby</code> is unavailable, and clean up <code>?compose=1</code> or <code>?replyTo=</code> on close.</p>
			</section>
			${api && html`<section aria-labelledby="compose-dialog-api">
				<h2 id="compose-dialog-api">API</h2>
				${apiTable('Attributes', api.attributes, 'compose-dialog')}
				${apiTable('Events', api.events, 'compose-dialog')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'compose-dialog')}
				${apiTable('CSS custom properties', api.cssProperties, 'compose-dialog')}
			</section>`}
			<p><a href="${paths.composeDialog}index.js">ES module</a> &middot; <a href="${paths.composeDialog}styles.css">Stylesheet</a> &middot; <a href="${paths.composeDialog}icons.svg">Icons sprite</a> &middot; <a href="${paths.composeDialog}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.composeDialog}README.md">Component README</a> &middot; <a href="${paths.composeDialog}LICENSE">MIT License</a></p>
		</article>` });
}

export function geoLocationPage() {
	const api = componentDeclarations.get('geo-location');
	return layout({ head: componentsHead, title: 'Geo Location', path: paths.geoLocation,
		description: 'Display reverse-geocoded place names for latitude and longitude coordinates with a zero-JS fallback and live client-side updates.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Geo Location', href: paths.geoLocation }])}
			<h1>Geo Location</h1>
			<p>${api?.description ?? 'Displays a reverse-geocoded place name for latitude/longitude coordinates with a <data> coordinate fallback and optional live client-side updates.'}</p>
			<section aria-labelledby="geo-location-examples">
				<h2 id="geo-location-examples">Examples</h2>
				<div data-live-example>
					<p>Server-rendered place name: ${geoLocation({ latitude: 45.5152, longitude: -122.6784, label: 'Portland, OR', resolved: true, endpoint: paths.geocode })}</p>
					<p>Client-side lookup from coordinates: ${geoLocation({ latitude: 47.6062, longitude: -122.3321, resolved: false, endpoint: paths.geocode })}</p>
					<p>Open-ocean coordinate fallback: ${geoLocation({ latitude: 0, longitude: 0, label: null, resolved: true, endpoint: paths.geocode })}</p>
				</div>
				<p>Place names © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</p>
			</section>
			<section aria-labelledby="geo-location-usage">
				<h2 id="geo-location-usage">Usage</h2>
				${code('Geo Location HTML', 'HTML', `<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<geo-location latitude="45.5152" longitude="-122.6784" endpoint="/geocode" resolved>
	<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><use href="./icons.svg#pin" /></svg>
	<data value="45.5152,-122.6784" title="45.5152°, -122.6784°">Portland, OR</data>
</geo-location>`)}
				<p>Keep <code>styles.css</code> and <code>icons.svg</code> next to <code>index.js</code>. Without JavaScript, visitors see the server-rendered place name (or formatted coordinates) inside the native <code>&lt;data&gt;</code> element, with exact coordinates in the <code>title</code> tooltip. With JavaScript, changing <code>latitude</code> or <code>longitude</code> coalesces updates into a single fetch against <code>endpoint</code> (accepting HTML fragments, <code>{ label }</code> JSON, Nominatim, or Photon responses) and falls back cleanly to formatted coordinates when unresolvable or offline. Attribute OpenStreetMap when displaying Nominatim-derived place names.</p>
			</section>
			${api && html`<section aria-labelledby="geo-location-api">
				<h2 id="geo-location-api">API</h2>
				${apiTable('Attributes', api.attributes, 'geo-location')}
				${apiTable('Properties', api.members, 'geo-location')}
				${apiTable('Events', api.events, 'geo-location')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'geo-location')}
				${apiTable('CSS custom properties', api.cssProperties, 'geo-location')}
			</section>`}
			<p><a href="${paths.geoLocation}index.js">ES module</a> &middot; <a href="${paths.geoLocation}styles.css">Stylesheet</a> &middot; <a href="${paths.geoLocation}icons.svg">Icons sprite</a> &middot; <a href="${paths.geoLocation}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.geoLocation}README.md">Component README</a> &middot; <a href="${paths.geoLocation}LICENSE">MIT License</a></p>
		</article>` });
}

export function imageCarouselPage() {
	const api = componentDeclarations.get('image-carousel');
	const demoImages = [
		{
			id: 'standalone-carousel-1',
			src: paths.portrait,
			alt: 'Carousel slide one',
			width: 640,
			height: 805,
			exif: sampleExif,
			lazy: false,
		},
		{
			id: 'standalone-carousel-2',
			src: `${paths.messages}banner.webp`,
			alt: 'Carousel slide two',
			width: 1200,
			height: 400,
			lazy: false,
		},
		{
			id: 'standalone-carousel-3',
			src: paths.heroArtLight,
			alt: 'Carousel slide three',
			width: 1024,
			height: 1024,
			lazy: false,
		},
	];
	return layout({ head: componentsHead, title: 'Image Carousel', path: paths.imageCarousel,
		description: 'Display side-by-side images in a horizontal scroll-snapping peek carousel (25% of the next image visible on the right) with accessible controls, markers, and optional lightbox viewing.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Image Carousel', href: paths.imageCarousel }])}
			<h1>Image Carousel</h1>
			<p>${api?.description ?? 'Displays a row of images in a scroll-snapping horizontal peek carousel where 25% of the next image peeks in on the right.'}</p>
			<section aria-labelledby="image-carousel-lightbox">
				<h2 id="image-carousel-lightbox">Carousel with lightbox thumbnails</h2>
				<div data-live-example>
					${imageCarousel({
						id: 'standalone-carousel',
						images: demoImages,
						label: 'Standalone photos',
						closeHref: '#image-carousel-lightbox',
					})}
				</div>
				<p>Each slide uses <code>&lt;image-thumbnail lightbox&gt;</code>, so clicking any thumbnail directly (including the 25% peeking second slide) opens that photo in the full-width modal viewer with Back/Forward history.</p>
			</section>
			<section aria-labelledby="image-carousel-plain">
				<h2 id="image-carousel-plain">Carousel without lightbox</h2>
				<div data-live-example>
					${imageCarousel({
						id: 'plain-carousel',
						label: 'Static thumbnails',
						lightbox: false,
						images: [
							{ id: 'plain-carousel-1', src: paths.portrait, alt: 'Plain slide one', width: 640, height: 805, lazy: false },
							{ id: 'plain-carousel-2', src: `${paths.messages}banner.webp`, alt: 'Plain slide two', width: 1200, height: 400, lazy: false },
							{ id: 'plain-carousel-3', src: paths.heroArtLight, alt: 'Plain slide three', width: 1024, height: 1024, lazy: false },
						],
					})}
				</div>
				<p>Pass <code>lightbox: false</code> (or omit the <code>lightbox</code> attribute on child <code>&lt;image-thumbnail&gt;</code> elements) to display a scrollable peek carousel without opening a modal viewer.</p>
			</section>
			<section aria-labelledby="image-carousel-usage">
				<h2 id="image-carousel-usage">Usage</h2>
				${code('Image Carousel HTML', 'HTML', `<link rel="stylesheet" href="../image-thumbnail/styles.css">
<link rel="stylesheet" href="./styles.css">
<script type="module" src="../image-thumbnail/index.js"></script>
<script type="module" src="./index.js"></script>

<image-carousel>
	<div data-carousel-region role="region" aria-roledescription="carousel" aria-label="Photos">
		<div data-carousel-track tabindex="0" role="group" aria-label="Photos">
			<div data-carousel-slide role="group" aria-roledescription="slide" aria-label="1 of 2">
				<image-thumbnail lightbox>…</image-thumbnail>
			</div>
			<div data-carousel-slide role="group" aria-roledescription="slide" aria-label="2 of 2">
				<image-thumbnail lightbox>…</image-thumbnail>
			</div>
		</div>
		<div data-carousel-controls>
			<button type="button" data-carousel-prev aria-label="Previous photo" disabled>Prev</button>
			<div data-carousel-markers role="group" aria-label="Choose a photo">
				<button type="button" data-carousel-marker="0" aria-label="Go to photo 1 of 2" aria-current="true"></button>
				<button type="button" data-carousel-marker="1" aria-label="Go to photo 2 of 2"></button>
			</div>
			<button type="button" data-carousel-next aria-label="Next photo">Next</button>
		</div>
		<p class="sr-only" role="status" aria-live="polite" data-carousel-status></p>
	</div>
</image-carousel>`)}
				<p>Keep <code>styles.css</code> and <code>icons.svg</code> next to <code>index.js</code>. Slide width is sized so exactly 25% of the next image peeks in on the right regardless of container width. Without JavaScript, the track stays natively scrollable with CSS scroll snapping, and controls remain hidden.</p>
			</section>
			${api && html`<section aria-labelledby="image-carousel-api">
				<h2 id="image-carousel-api">API</h2>
				${apiTable('Events', api.events, 'image-carousel')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'image-carousel')}
				${apiTable('CSS custom properties', api.cssProperties, 'image-carousel')}
			</section>`}
			<p><a href="${paths.imageCarousel}index.js">ES module</a> &middot; <a href="${paths.imageCarousel}styles.css">Stylesheet</a> &middot; <a href="${paths.imageCarousel}icons.svg">Icons sprite</a> &middot; <a href="${paths.imageCarousel}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.imageCarousel}README.md">Component README</a> &middot; <a href="${paths.imageCarousel}LICENSE">MIT License</a></p>
		</article>` });
}

export function imageThumbnailPage() {
	const api = componentDeclarations.get('image-thumbnail');
	return layout({ head: componentsHead, title: 'Image Thumbnail', path: paths.imageThumbnail,
		description: 'Display rounded image thumbnails with a toggleable lightbox modal, EXIF captions, carousel navigation, Back/Forward history, and View Transition zoom.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Image Thumbnail', href: paths.imageThumbnail }])}
			<h1>Image Thumbnail</h1>
			<p>${api?.description ?? 'Displays a rounded image thumbnail with an optional toggleable lightbox attribute for full-width modal expansion.'}</p>
			<section aria-labelledby="image-thumbnail-example">
				<h2 id="image-thumbnail-example">Expandable thumbnail with EXIF caption</h2>
				<div data-live-example id="thumbnail-example-scope">
					${imageThumbnail({
						id: 'demo-photo',
						src: paths.portrait,
						alt: 'Portrait of Jesse Hattabaugh',
						width: 640,
						height: 805,
						exif: sampleExif,
						closeHref: '#image-thumbnail-example',
						lazy: false,
					})}
				</div>
			</section>
			<section aria-labelledby="image-thumbnail-plain">
				<h2 id="image-thumbnail-plain">Thumbnail without lightbox</h2>
				<div data-live-example id="thumbnail-plain-scope">
					${imageThumbnail({
						id: 'demo-plain',
						src: paths.portrait,
						alt: 'Static thumbnail without lightbox',
						width: 640,
						height: 805,
						lightbox: false,
						lazy: false,
					})}
				</div>
				<p>Omit the <code>lightbox</code> attribute to render a clean rounded thumbnail without click-to-enlarge behavior. Toggling <code>lightbox</code> at runtime dynamically enables or disables the modal viewer.</p>
			</section>
			<section aria-labelledby="image-thumbnail-carousel">
				<h2 id="image-thumbnail-carousel">Multi-image gallery carousel</h2>
				<div data-live-example id="thumbnail-gallery-scope">
					<div data-lightbox-gallery>
						${imageThumbnail({
							id: 'gallery-1',
							src: paths.portrait,
							alt: 'Gallery photo one',
							width: 640,
							height: 805,
							exif: sampleExif,
							closeHref: '#image-thumbnail-carousel',
							nextHref: '#media-gallery-2',
							position: 1,
							total: 3,
							lazy: false,
						})}
						${imageThumbnail({
							id: 'gallery-2',
							src: `${paths.messages}banner.webp`,
							alt: 'Gallery photo two',
							width: 1200,
							height: 400,
							closeHref: '#image-thumbnail-carousel',
							prevHref: '#media-gallery-1',
							nextHref: '#media-gallery-3',
							position: 2,
							total: 3,
							lazy: false,
						})}
						${imageThumbnail({
							id: 'gallery-3',
							src: paths.heroArtLight,
							alt: 'Gallery photo three',
							width: 1024,
							height: 1024,
							closeHref: '#image-thumbnail-carousel',
							prevHref: '#media-gallery-2',
							position: 3,
							total: 3,
							lazy: false,
						})}
					</div>
				</div>
				<p>Wrap multiple <code>&lt;image-thumbnail lightbox&gt;</code> elements in <code>data-lightbox-gallery</code> (or <code>&lt;image-carousel&gt;</code>) to enable Previous/Next controls, slide markers, keyboard arrow navigation, touch swiping, and browser Back/Forward history across the gallery.</p>
			</section>
			<section aria-labelledby="image-thumbnail-usage">
				<h2 id="image-thumbnail-usage">Usage</h2>
				${code('Image Thumbnail HTML', 'HTML', `<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<!-- Expandable thumbnail with lightbox -->
<image-thumbnail lightbox>
	<figure id="media-1" data-media="image" data-lightbox-item="media-1">
		<a href="#gallery" data-lightbox-backdrop tabindex="-1" aria-hidden="true"></a>
		<a href="#gallery" data-lightbox-close aria-label="Close image">Close</a>
		<a href="#media-1" data-lightbox-trigger aria-label="View full image: Sunset">
			<img src="/photo.jpg" alt="Sunset" width="1200" height="800" style="--img-ratio: 1200 / 800" />
		</a>
		<figcaption data-lightbox-exif>
			<p data-lightbox-alt>Sunset</p>
			<ul data-lightbox-exif-list aria-label="Photo EXIF details">
				<li>Fujifilm X-T5</li>
				<li>35mm</li>
				<li>f/2</li>
				<li>1/250s</li>
				<li>ISO 400</li>
			</ul>
		</figcaption>
	</figure>
</image-thumbnail>

<!-- Static thumbnail without lightbox -->
<image-thumbnail>
	<figure id="media-2" data-media="image">
		<img src="/thumb.jpg" alt="Static preview" width="640" height="480" />
	</figure>
</image-thumbnail>`)}
				<p>Keep <code>lightbox.js</code>, <code>history.js</code>, <code>styles.css</code>, and <code>icons.svg</code> next to <code>index.js</code>. Without JavaScript, thumbnails with <code>lightbox</code> navigate to their <code>#media-*</code> fragment and render a CSS <code>:target</code> overlay with backdrop, close, and optional Previous/Next links. With JavaScript, all connected <code>&lt;image-thumbnail lightbox&gt;</code> elements share a single full-width modal <code>&lt;dialog&gt;</code> appended to <code>document.body</code> with View Transition zoom, carousel controls, outside-click dismissal, keyboard navigation (<code>ArrowLeft</code>/<code>ArrowRight</code>/<code>Home</code>/<code>End</code>/<code>Escape</code>), and browser Back/Forward support.</p>
			</section>
			${api && html`<section aria-labelledby="image-thumbnail-api">
				<h2 id="image-thumbnail-api">API</h2>
				${apiTable('Attributes', api.attributes, 'image-thumbnail')}
				${apiTable('Events', api.events, 'image-thumbnail')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'image-thumbnail')}
				${apiTable('CSS custom properties', api.cssProperties, 'image-thumbnail')}
			</section>`}
			<p><a href="${paths.imageThumbnail}index.js">ES module</a> &middot; <a href="${paths.imageThumbnail}styles.css">Stylesheet</a> &middot; <a href="${paths.imageThumbnail}icons.svg">Icons sprite</a> &middot; <a href="${paths.imageThumbnail}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.imageThumbnail}README.md">Component README</a> &middot; <a href="${paths.imageThumbnail}LICENSE">MIT License</a></p>
		</article>` });
}

export function postCardPage() {
	const api = componentDeclarations.get('post-card');
	const demoMeta = () => {
		return photoMetadataDetails([
			html`<li>Location: 45.5152°, -122.6784°</li>`,
			html`<li>Taken <time datetime="2026-11-05T15:07-08:00">Nov 5, 2026, 3:07 PM</time></li>`,
		]);
	};
	return layout({ head: componentsHead, title: 'Post Card', path: paths.postCard,
		description: 'Display responsive post and photo cards with custom badge popovers, integrated image lightbox expansion, and collapsible photo metadata.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Post Card', href: paths.postCard }])}
			<h1>Post Card</h1>
			<p>${api?.description ?? 'Wraps a post or photo card to provide container-responsive layout for custom post badges, integrated image lightbox expansion, and collapsible photo metadata.'}</p>
			<section aria-labelledby="post-card-wide">
				<h2 id="post-card-wide">Wide photo post card</h2>
				<div data-live-example>
					${postCard({
						id: 'demo-wide',
						avatar: postAvatar({ senderName: 'Jesse', senderIsOwner: 1 }),
						header: html`<div data-post-byline>${postAuthor({ senderName: 'Jesse', senderIsOwner: 1 })}<div data-post-submeta>${postTime('2026-12-26T12:00:00.000Z')}</div></div>`,
						body: html`<p data-post-body>Quick test frame from an evening walk.</p>`,
						photo: {
							id: 'demo-wide',
							src: paths.portrait,
							alt: 'Wide sample photo',
							width: 640,
							height: 805,
							exif: sampleExif,
							closeHref: '#post-card-wide',
							lazy: false,
						},
						badge: postBadge({
							id: 'post-badge-demo-wide',
							icon: '📷',
							label: 'Shot on 35mm',
							detail: 'Fujifilm X-T5 · f/2 · ISO 400',
						}),
						meta: demoMeta(),
						footer: html`${replyControl({ href: paths.postCard, postId: 'demo-wide', replyCount: 3 })}${postLike({ action: paths.messagesLike, postId: 'demo-wide', likeCount: 5, likedByViewer: false })}`,
					})}
				</div>
				<p>When the card container is at least <code>20rem</code> wide, custom post badges and photo metadata display inline with no toggle buttons. Click the photo to enlarge it via <code>&lt;image-thumbnail lightbox&gt;</code>.</p>
			</section>
			<section aria-labelledby="post-card-narrow">
				<h2 id="post-card-narrow">Narrow masonry photo post card</h2>
				<div data-live-example>
					<div data-post-card-narrow>
						${postCard({
							id: 'demo-narrow',
							avatar: postAvatar({ senderName: 'Jesse', senderIsOwner: 1 }),
							header: html`<div data-post-byline>${postAuthor({ senderName: 'Jesse', senderIsOwner: 1 })}<div data-post-submeta>${postTime('2026-12-26T12:00:00.000Z')}</div></div>`,
							photo: {
								id: 'demo-narrow',
								src: paths.portrait,
								alt: 'Narrow sample photo',
								width: 640,
								height: 805,
								exif: sampleExif,
								closeHref: '#post-card-narrow',
								lazy: false,
							},
							badge: postBadge({
								id: 'post-badge-demo-narrow',
								icon: '📷',
								label: 'Shot on 35mm',
								detail: 'Fujifilm X-T5 · f/2 · ISO 400',
							}),
							meta: demoMeta(),
							footer: replyControl({ href: paths.postCard, postId: 'demo-narrow', replyCount: 0 }),
							masonryCard: true,
						})}
					</div>
				</div>
				<p>Below <code>20rem</code>, a custom badge collapses to its icon trigger button opening a native <code>popover</code>, and photo metadata folds into a native <code>&lt;details&gt;</code> disclosure—while clicking the photo enlarges it via <code>&lt;image-thumbnail lightbox&gt;</code>, all working without JavaScript.</p>
			</section>
			<section aria-labelledby="post-card-carousel">
				<h2 id="post-card-carousel">Multi-photo carousel post card</h2>
				<div data-live-example>
					${postCard({
						id: 'demo-carousel',
						avatar: postAvatar({ senderName: 'Jesse', senderIsOwner: 1 }),
						header: html`<div data-post-byline>${postAuthor({ senderName: 'Jesse', senderIsOwner: 1 })}<div data-post-submeta>${postTime('2026-12-26T12:00:00.000Z')}</div></div>`,
						body: html`<p data-post-body>Three frames side by side with a quarter of the next photo peeking in.</p>`,
						photos: [
							{
								id: 'demo-carousel-1',
								src: paths.portrait,
								alt: 'Carousel photo one',
								width: 640,
								height: 805,
								exif: sampleExif,
								closeHref: '#post-card-carousel',
								lazy: false,
							},
							{
								id: 'demo-carousel-2',
								src: `${paths.messages}banner.webp`,
								alt: 'Carousel photo two',
								width: 1200,
								height: 400,
								closeHref: '#post-card-carousel',
								lazy: false,
							},
							{
								id: 'demo-carousel-3',
								src: paths.heroArtLight,
								alt: 'Carousel photo three',
								width: 1024,
								height: 1024,
								closeHref: '#post-card-carousel',
								lazy: false,
							},
						],
						footer: html`${replyControl({ href: paths.postCard, postId: 'demo-carousel', replyCount: 4 })}${postLike({ action: paths.messagesLike, postId: 'demo-carousel', likeCount: 9, likedByViewer: false })}`,
					})}
				</div>
				<p>With multiple photos, rounded thumbnails sit side by side in a horizontal peek carousel showing 25% of the next image on the right. Click any thumbnail directly to open that photo in the full-width <code>&lt;image-thumbnail lightbox&gt;</code> viewer with Back/Forward history.</p>
			</section>
			<section aria-labelledby="post-card-text">
				<h2 id="post-card-text">Standard text post card</h2>
				<div data-live-example>
					${postCard({
						id: 'demo-text',
						avatar: postAvatar({ senderName: 'Jesse', senderIsOwner: 1 }),
						header: html`${postAuthor({ senderName: 'Jesse', senderIsOwner: 1 })} <a href="${paths.postCard}">${postTime('2026-12-26T12:00:00.000Z')}</a>`,
						body: html`<p data-post-body>Shared layout works for text-only posts and replies too.</p>`,
						footer: html`${replyControl({ href: paths.postCard, postId: 'demo-text', replyCount: 1 })}${postLike({ action: paths.messagesLike, postId: 'demo-text', likeCount: 2, likedByViewer: true })}`,
					})}
				</div>
			</section>
			<section aria-labelledby="post-card-usage">
				<h2 id="post-card-usage">Usage</h2>
				${code('Post Card HTML', 'HTML', `<link rel="stylesheet" href="../image-thumbnail/styles.css">
<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<post-card>
	<article id="post-1" data-post="1">
		<div data-post-avatar><span aria-hidden="true">J</span></div>
		<div data-post-content>
			<header><strong>Jesse</strong></header>
			<div data-photo-stage>
				<image-thumbnail lightbox>
					<figure id="media-1" data-media="image" data-lightbox-item="media-1">
						<a href="#post-1" data-lightbox-backdrop tabindex="-1" aria-hidden="true"></a>
						<a href="#post-1" data-lightbox-close aria-label="Close image">Close</a>
						<a href="#media-1" data-lightbox-trigger aria-label="View full image: Sunset">
							<img src="/photo.jpg" alt="Sunset" width="800" height="600" />
						</a>
					</figure>
				</image-thumbnail>
				<div data-post-badge>
					<button type="button" popovertarget="post-badge-1" aria-label="Shot on 35mm" data-badge-trigger>
						<span data-badge-icon aria-hidden="true">📷</span>
					</button>
					<div id="post-badge-1" popover="auto" data-badge-content>
						<span data-badge-title><span data-badge-icon aria-hidden="true">📷</span> <strong>Shot on 35mm</strong></span>
						<span>Fujifilm X-T5 · f/2 · ISO 400</span>
					</div>
				</div>
			</div>
			<details data-photo-meta-details>
				<summary>Photo details</summary>
				<ul class="list-plain" data-photo-meta aria-label="Photo details">
					<li>Location: 45.5152°, -122.6784°</li>
				</ul>
			</details>
			<footer>…</footer>
		</div>
	</article>
</post-card>`)}
				<p>Keep <code>styles.css</code> next to <code>index.js</code> alongside the sibling <code>image-thumbnail</code> and <code>image-carousel</code> packages. Single photos fill the content column with rounded corners and matching right padding, while passing <code>photos</code> with two or more images composes <code>&lt;image-carousel&gt;</code> showing 25% of the next image on the right. Apps can supply any custom badge using <code>[data-post-badge]</code> (such as Rainbow Hour’s solar-angle badge), and photos share the single modal viewer without duplicating dialog markup. Without JavaScript, container queries still switch badges to their native <code>popovertarget</code> trigger, collapse <code>&lt;details&gt;</code> photo metadata on narrow cards (while CSS <code>::details-content</code> keeps metadata inline on wide cards), keep the carousel natively scrollable, and open full-size photos with the <code>:target</code> lightbox fallback and Previous/Next links.</p>
			</section>
			${api && html`<section aria-labelledby="post-card-api">
				<h2 id="post-card-api">API</h2>
				${apiTable('Events', api.events, 'post-card')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'post-card')}
				${apiTable('CSS custom properties', api.cssProperties, 'post-card')}
			</section>`}
			<p><a href="${paths.postCard}index.js">ES module</a> &middot; <a href="${paths.postCard}styles.css">Stylesheet</a> &middot; <a href="${paths.postCard}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.postCard}README.md">Component README</a> &middot; <a href="${paths.postCard}LICENSE">MIT License</a></p>
		</article>` });
}

export function postComposerPage() {
	const api = componentDeclarations.get('post-composer');
	return layout({ head: componentsHead, title: 'Post Composer', path: paths.postComposer,
		description: 'Enhance a post or reply form with local image/video previews, paste support, validation, and XHR upload progress.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Post Composer', href: paths.postComposer }])}
			<h1>Post Composer</h1>
			<p>${api?.description ?? 'Enhances a composer form with local media previews, clipboard image paste, validation, and upload progress.'}</p>
			<section aria-labelledby="post-composer-example">
				<h2 id="post-composer-example">Media preview and validation</h2>
				<div data-live-example>
					<post-composer accept-types="image/jpeg,image/png,image/webp,image/gif">
						<form method="post" action="${paths.postComposer}" enctype="multipart/form-data" data-no-enhance data-composer aria-label="Sample media composer">
							<label for="demo-composer-text">Short message</label>
							<textarea id="demo-composer-text" name="content" rows="2" placeholder="Describe what you saw…"></textarea>
							<div data-composer-fields data-media-alt>
								<label for="demo-composer-alt">Alt text</label>
								<input id="demo-composer-alt" name="alt" type="text" maxlength="300" placeholder="Describe the photo" />
							</div>
							${mediaPicker({ prefix: 'demo-composer', label: 'Photo', accept: 'image/jpeg,image/png,image/webp,image/gif', hint: 'JPEG, PNG, WebP, or GIF up to 20 MB.' })}
							${uploadFeedback('demo-composer', true)}
							<button type="submit" class="btn" data-composer-submit>Post</button>
						</form>
					</post-composer>
				</div>
			</section>
			<section aria-labelledby="post-composer-usage">
				<h2 id="post-composer-usage">Usage</h2>
				${code('Post Composer HTML', 'HTML', `<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<post-composer accept-types="image/jpeg,image/png,image/webp,image/gif">
	<form method="post" action="/posts" enctype="multipart/form-data" data-no-enhance data-composer>
		<textarea name="content" rows="2"></textarea>
		<input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-media-input>
		<div data-media-preview hidden></div>
		<button type="button" data-remove-media hidden>Remove attachment</button>
		<div data-upload-progress hidden>
			<label for="upload" data-upload-label>Uploading…</label>
			<progress id="upload" max="100"></progress>
			<p role="status" data-upload-status></p>
		</div>
		<p role="alert" data-client-error hidden></p>
		<button type="submit" data-composer-submit>Post</button>
	</form>
</post-composer>`)}
				<p>Keep <code>styles.css</code> and <code>icons.svg</code> next to <code>index.js</code>. Without JavaScript, the form submits normally via <code>multipart/form-data</code>. With JavaScript, it shows local previews, supports pasting images from the clipboard, validates file types and sizes before upload, reports live upload progress via <code>XMLHttpRequest</code>, and dispatches <code>composer-file-change</code> so apps can read image metadata or toggle extra fields.</p>
			</section>
			${api && html`<section aria-labelledby="post-composer-api">
				<h2 id="post-composer-api">API</h2>
				${apiTable('Attributes', api.attributes, 'post-composer')}
				${apiTable('Events', api.events, 'post-composer')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'post-composer')}
				${apiTable('CSS custom properties', api.cssProperties, 'post-composer')}
			</section>`}
			<p><a href="${paths.postComposer}index.js">ES module</a> &middot; <a href="${paths.postComposer}styles.css">Stylesheet</a> &middot; <a href="${paths.postComposer}icons.svg">Icons sprite</a> &middot; <a href="${paths.postComposer}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.postComposer}README.md">Component README</a> &middot; <a href="${paths.postComposer}LICENSE">MIT License</a></p>
		</article>` });
}

export function postLikePage() {
	const api = componentDeclarations.get('post-like');
	return layout({ head: componentsHead, title: 'Post Like', path: paths.postLike,
		description: 'Add an optimistic inline like toggle button backed by a native HTML form with serialized requests and sparkle animation.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Post Like', href: paths.postLike }])}
			<h1>Post Like</h1>
			<p>${api?.description ?? 'Enhances a post like toggle form with optimistic inline updates and a sparkle animation.'}</p>
			<section aria-labelledby="post-like-example">
				<h2 id="post-like-example">Sample like buttons</h2>
				<div data-live-example>
					${postLike({ action: paths.messagesLike, postId: 'demo-unliked', likeCount: 3, likedByViewer: false })}
					${postLike({ action: paths.messagesLike, postId: 'demo-liked', likeCount: 12, likedByViewer: true })}
				</div>
				<p>Without JavaScript, each button submits its server-backed form normally. On this static documentation page, clicking the form falls back to native submission because there is no demo like endpoint.</p>
			</section>
			<section aria-labelledby="post-like-usage">
				<h2 id="post-like-usage">Usage</h2>
				${code('Post Like HTML', 'HTML', `<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<post-like>
	<form method="post" action="/posts/like" data-like-form data-no-enhance>
		<input type="hidden" name="postId" value="123">
		<input type="hidden" name="liked" value="1">
		<button type="submit" data-like-button aria-pressed="false">
			<span data-action-icon aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18"><use href="./icons.svg#heart" /></svg></span>
			<span class="sr-only">Like</span>
			<span data-like-count>3</span>
			<span data-action-tooltip aria-hidden="true">Like</span>
		</button>
	</form>
</post-like>`)}
				<p>Keep <code>styles.css</code> and <code>icons.svg</code> next to <code>index.js</code>. Rapid toggles are serialized so earlier writes never race past later ones, and the sparkle burst animation respects <code>prefers-reduced-motion: reduce</code>.</p>
			</section>
			${api && html`<section aria-labelledby="post-like-api">
				<h2 id="post-like-api">API</h2>
				${apiTable('Events', api.events, 'post-like')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'post-like')}
				${apiTable('CSS custom properties', api.cssProperties, 'post-like')}
			</section>`}
			<p><a href="${paths.postLike}index.js">ES module</a> &middot; <a href="${paths.postLike}styles.css">Stylesheet</a> &middot; <a href="${paths.postLike}icons.svg">Icons sprite</a> &middot; <a href="${paths.postLike}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.postLike}README.md">Component README</a> &middot; <a href="${paths.postLike}LICENSE">MIT License</a></p>
		</article>` });
}

export function codeBlockPage() {
	const api = componentDeclarations.get('code-block');
	return layout({ head: codeBlockHead, title: 'Code Block', path: paths.codeBlock,
		description: 'Display syntax-highlighted source with the code-block custom element.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Code Block', href: paths.codeBlock }])}
			<h1>Code Block</h1>
			<p>${api?.description ?? 'Use <code-block> to display source that readers can select, copy, and scroll with the keyboard.'}</p>
			<section aria-labelledby="code-block-examples">
				<h2 id="code-block-examples">Examples</h2>
				<div data-live-example>${code('HTML source', 'HTML', '<button type="button" class="save">Save</button>')}</div>
				<div data-live-example>${code('CSS source', 'CSS', 'button.save { color: #173760; }')}</div>
				<div data-live-example>${code('JavaScript source', 'JavaScript', "const label = 'Save';")}</div>
				<div data-live-example>${code('Shell source', 'Shell', "printf '%s' Ready")}</div>
			</section>
			<section aria-labelledby="code-block-usage">
				<h2 id="code-block-usage">Use Code Block</h2>
				<p>Put escaped source inside <code>&lt;pre&gt;&lt;code&gt;</code> with a label and <code>tabindex="0"</code> so keyboard readers can scroll wide lines.</p>
				${code('Code Block markup', 'HTML', `<link rel="stylesheet" href="/components/code-block/styles.css">
<script type="importmap">
	{"imports":{"@highlightjs/cdn-assets/es/":"/vendor/highlightjs/"}}
</script>
<script type="module" src="/components/code-block/index.js"></script>

<code-block language="html">
	<pre tabindex="0" aria-label="Button source"><code>&lt;button type="button"&gt;Save&lt;/button&gt;</code></pre>
</code-block>`)}
				<p>Supports <code>html</code> (<code>markup</code>), <code>css</code>, <code>javascript</code> (<code>js</code>), and <code>bash</code> (<code>shell</code>, <code>sh</code>), falling back to plain text for unknown languages. For dynamic blocks, set <code>textContent</code> before connecting; updating <code>language</code> recolors in place.</p>
				<p>Server-rendered blocks via <code>codeExample</code> ship pre-colored for zero-JS visitors, while browser-created blocks lazy-load the same Highlight.js ES grammars. To self-host standalone, copy <code>/components/code-block/</code> (<code>index.js</code>, <code>code-block.js</code>, <code>styles.css</code>), <code>/shared/code-highlight.js</code>, and <code>core.min.js</code> plus <code>xml</code>, <code>css</code>, <code>javascript</code>, and <code>bash</code> grammars from <code>@highlightjs/cdn-assets/es/</code> (with its BSD-3-Clause <code>LICENSE</code>) into <code>/vendor/highlightjs/</code>.</p>
			</section>
			${api && html`<section aria-labelledby="code-block-api">
				<h2 id="code-block-api">API</h2>
				${apiTable('Attributes', api.attributes, 'code-block')}
				${apiTable('CSS custom properties', api.cssProperties, 'code-block')}
			</section>`}
			<p><a href="${paths.codeBlock}index.js">ES module</a> &middot; <a href="${paths.codeBlock}styles.css">Stylesheet</a> &middot; <a href="${paths.codeBlock}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.codeBlock}README.md">Component README</a> &middot; <a href="${paths.codeBlock}LICENSE">MIT License</a></p>
		</article>` });
}

export function relativeTimePage() {
	const api = componentDeclarations.get('relative-time');
	return layout({ head: componentsHead, title: 'Relative Time', path: paths.relativeTime,
		description: 'Display live, timezone-aware relative dates with a semantic <time> fallback and localized absolute tooltip.',
		body: html`<article data-components>
			${breadcrumb([{ label: 'All components', href: paths.components }, { label: 'Relative Time', href: paths.relativeTime }])}
			<h1>Relative Time</h1>
			<p>${api?.description ?? 'Upgrades a child <time datetime="..."> element into a live, timezone-aware relative date with a localized absolute title tooltip.'}</p>
			<section aria-labelledby="relative-time-example">
				<h2 id="relative-time-example">Examples</h2>
				<div data-live-example>
					<p>Local timezone: ${relativeTime('2026-12-26T12:00:00.000Z')}</p>
					<p>Short style: ${relativeTime('2026-12-20T18:30:00.000Z', { formatStyle: 'short', pinFormatStyle: true })}</p>
					<p>Pinned zone (UTC): ${relativeTime('2026-11-01T12:00:00.000Z', { timeZone: 'UTC', pinTimeZone: true })}</p>
				</div>
			</section>
			<section aria-labelledby="relative-time-usage">
				<h2 id="relative-time-usage">Usage</h2>
				${code('Relative Time HTML', 'HTML', `<link rel="stylesheet" href="./styles.css">
<script type="module" src="./index.js"></script>

<relative-time>
	<time datetime="2026-12-26T12:00:00.000Z" title="Dec 26, 2026, 12:00 PM UTC">yesterday</time>
</relative-time>`)}
				<p>Keep <code>styles.css</code> next to <code>index.js</code>. Without JavaScript, visitors see the server-rendered relative text and localized tooltip inside the native <code>&lt;time&gt;</code> element. With JavaScript, the element switches to the browser’s local time zone and locale, computes calendar-day boundaries across Daylight Saving Time transitions (using native <code>Temporal</code> when available with an <code>Intl.DateTimeFormat</code> fallback), and updates its label as time passes while paused tabs stop ticking.</p>
			</section>
			${api && html`<section aria-labelledby="relative-time-api">
				<h2 id="relative-time-api">API</h2>
				${apiTable('Attributes', api.attributes, 'relative-time')}
				${apiTable('Light-DOM hooks', api['x-markup'], 'relative-time')}
			</section>`}
			<p><a href="${paths.relativeTime}index.js">ES module</a> &middot; <a href="${paths.relativeTime}styles.css">Stylesheet</a> &middot; <a href="${paths.relativeTime}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.relativeTime}README.md">Component README</a> &middot; <a href="${paths.relativeTime}LICENSE">MIT License</a></p>
		</article>` });
}
