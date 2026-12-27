import { appInstall } from '../../shared/templates/app-install.js';
import { codeBlockHead, codeExample } from '../../shared/templates/code-example.js';
import { html } from '../../shared/html.js';
import { layout } from '../../shared/templates/layout.js';
import { pushSubscription } from '../../shared/templates/push-subscription.js';
import { webCounter } from '../../shared/templates/web-counter.js';
import { paths } from '../../shared/routes.js';
import { componentCatalog, componentDeclarations, kitCatalog } from '../component-catalog.js';
import { apiTable } from '../shared/cem-docs.js';
import { breadcrumb } from '../shared/breadcrumb.js';

const componentsHead = html`${codeBlockHead}<link rel="stylesheet" href="${paths.appInstall}styles.css" /><link rel="stylesheet" href="${paths.pushSubscription}styles.css" /><link rel="stylesheet" href="${paths.siteAccount}styles.css" />`;

/** @param {{ menuId: string, navLabel: string, compact?: boolean, signedIn?: boolean }} options */
function sampleAccount({ menuId, navLabel, compact = false, signedIn = true }) {
	const name = signedIn ? 'Jesse Hattabaugh' : 'Signed out';
	const ariaLabel = signedIn ? `Account menu for ${name}` : 'Account menu for signed-out visitor';
	return html`<site-account${compact && html` compact`}><nav aria-label="${navLabel}">
		<button type="button" popovertarget="${menuId}" aria-label="${ariaLabel}">
			<span data-avatar>${signedIn
				? html`<img src="${paths.avatar}" alt="" width="40" height="40" />`
				: html`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><use href="${paths.siteAccount}icons.svg#account" /></svg>`}</span>
			<span data-identity>
				<strong>${name}</strong>
				${signedIn && html`<span>@jesse</span>`}
			</span>
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" data-menu-indicator><use href="${paths.siteAccount}icons.svg#more" /></svg>
		</button>
		<div popover id="${menuId}">
			${signedIn
				? html`<a href="${paths.profile}?returnTo=${encodeURIComponent(paths.siteAccount)}">Your account</a>
				<form method="post" action="${paths.logout}" aria-label="Sign out" data-no-enhance><input type="hidden" name="returnTo" value="${paths.siteAccount}" /><button type="submit">Sign out</button></form>`
				: html`<a href="${paths.login}?returnTo=${encodeURIComponent(paths.siteAccount)}">Sign in</a>`}
			<a href="${paths.home}">Back to jessehattabaugh.com</a>
		</div>
	</nav></site-account>`;
}

/** @param {string} label @param {string} language @param {string} source */
function code(label, language, source) {
	return codeExample({ caption: `${label} · ${language}`, label, language: language.toLowerCase(), source });
}

/** Component-specific showcases; add a renderer alongside each new catalog entry.
 * @type {Map<string, () => import('../../shared/html.js').Raw>} */
const showcases = new Map([
	['app-install', () => {
		return html`<app-install><button type="button" data-install hidden>Install app</button><a href="${paths.install}" data-install-instructions>Install app</a></app-install>`;
	}],
	['code-block', () => { return code('Sample markup', 'HTML', '<button type="button">Save</button>'); }],
	['push-subscription', () => {
		return pushSubscription({ action: paths.messagePush, returnTo: paths.components, vapidPublicKey: 'demo', label: 'Enable notifications' });
	}],
	['site-account', () => {
		return sampleAccount({ menuId: 'catalog-account-menu', navLabel: 'Site account example' });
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
			<section aria-labelledby="elements">
				<h2 id="elements">Elements</h2>
				${componentCatalog.map((component) => {
					const showcase = showcases.get(component.tag);
					return html`<section aria-label="${component.tag}" data-component-card class="card">
						<h3><a href="${component.path}">${component.name ?? component.tag}</a></h3>
						<p>${component.description}</p>
						${showcase && html`<div data-live-example>${showcase()}</div>`}
						<p>
							<a href="${component.path}" aria-label="Documentation and examples for ${component.name ?? component.tag}">Documentation and examples</a> &middot;
							<a href="${component.source}" aria-label="Source on GitHub for ${component.name ?? component.tag}">Source on GitHub</a> &middot;
							<a href="${component.manifest}" aria-label="Custom Elements Manifest for ${component.name ?? component.tag}">Custom Elements Manifest</a>
						</p>
					</section>`;
				})}
			</section>
			<section aria-labelledby="kits">
				<h2 id="kits">Kits</h2>
				<p>
					Larger multi-element toolkits that share a job while staying self-contained.
					Use a whole kit or pick out individual tags—each ships its own ES module,
					stylesheet, and manifest.
				</p>
				${kitCatalog.map((kit) => {
					return html`<section aria-label="${kit.name}" data-component-card class="card">
						<h3><a href="${kit.path}">${kit.name}</a></h3>
						<p>${kit.description}</p>
						<p>
							<a href="${kit.path}" aria-label="Tutorial and element reference for ${kit.name}">Tutorial and element reference</a> &middot;
							<a href="${kit.manifest}" aria-label="Custom Elements Manifest for ${kit.name}">Custom Elements Manifest</a> &middot;
							<a href="${kit.module}" aria-label="ES module for ${kit.name}">ES module</a> &middot;
							<a href="${kit.stylesheet}" aria-label="Stylesheet for ${kit.name}">Stylesheet</a>
						</p>
					</section>`;
				})}
			</section>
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
					Every component and kit ships a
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
				<div data-live-example><app-install><button type="button" data-install hidden>Install app</button><a href="${paths.install}" data-install-instructions>Install app</a></app-install></div>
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
	<install><a href="/apps/install/" data-install-instructions>Install app</a></install>
	<button type="button" data-install hidden>Install app</button>
</app-install>`)}
				<p>Keep <code>styles.css</code> next to <code>index.js</code> so styling, standalone hiding, forced-colors outlines, and reduced-motion fallbacks stay packaged with the element. Without JavaScript, supporting browsers show the native <code>&lt;install&gt;</code> button and all other browsers show the fallback link.</p>
				<p>When JavaScript loads, the element appends a detected browser anchor (such as <code>#chrome</code> or <code>#ios</code>) to <code>[data-install-instructions]</code>, hides itself in standalone display modes, and swaps between the fallback link and <code>[data-install]</code> whenever <code>beforeinstallprompt</code> or <code>navigator.install()</code> is available.</p>
			</section>
			${api && html`<section aria-labelledby="app-install-api">
				<h2 id="app-install-api">API</h2>
				${apiTable('Light-DOM hooks', api['x-markup'], 'app-install')}
				${apiTable('CSS custom properties', api.cssProperties, 'app-install')}
			</section>`}
			<p><a href="${paths.appInstall}index.js">ES module</a> &middot; <a href="${paths.appInstall}styles.css">Stylesheet</a> &middot; <a href="${paths.appInstall}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.appInstall}README.md">Component README</a> &middot; <a href="${paths.appInstall}LICENSE">MIT License</a></p>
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
				<div data-live-example>${sampleAccount({ menuId: 'account-menu-signed-in', navLabel: 'Signed-in account example' })}</div>
				<p>Long display names and handles truncate on a single line. Below <code>48rem</code> (or inside a container narrower than <code>13rem</code>), the trigger collapses to the circular avatar.</p>
			</section>
			<section aria-labelledby="site-account-signed-out">
				<h2 id="site-account-signed-out">Signed-out visitor</h2>
				<div data-live-example>${sampleAccount({ menuId: 'account-menu-signed-out', navLabel: 'Signed-out account example', signedIn: false })}</div>
			</section>
			<section aria-labelledby="site-account-compact">
				<h2 id="site-account-compact">Compact avatar-only trigger</h2>
				<div data-live-example>${sampleAccount({ menuId: 'account-menu-compact', navLabel: 'Compact account example', compact: true })}</div>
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
			</section>
			<section aria-labelledby="web-counter-ssr">
				<h2 id="web-counter-ssr">Server rendering and fallback</h2>
				<p>For zero-JS SSR, place <code>&lt;template shadowrootmode="open"&gt;</code> inside <code>&lt;web-counter&gt;</code> with the stylesheet link, an <code>&lt;output aria-label="Page views"&gt;</code> holding the initial count (and optional digit wheels), and <code>&lt;slot name="label"&gt;Page views&lt;/slot&gt;</code>. Upgrading reuses that output, a light-DOM <code>&lt;output&gt;</code> covers browsers without Declarative Shadow DOM, and <code>slot="label"</code> overrides the caption.</p>
			</section>
			${api && html`<section aria-labelledby="web-counter-api">
				<h2 id="web-counter-api">API</h2>
				${apiTable('Attributes', api.attributes, 'web-counter')}
				${apiTable('Slots', api.slots, 'web-counter')}
			</section>`}
			<p><a href="${paths.webCounter}index.js">ES module</a> &middot; <a href="${paths.webCounter}styles.css">Stylesheet</a> &middot; <a href="${paths.webCounter}custom-elements.json">Custom Elements Manifest</a> &middot; <a href="${paths.webCounter}README.md">Component README</a> &middot; <a href="${paths.webCounter}LICENSE">MIT License</a></p>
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
