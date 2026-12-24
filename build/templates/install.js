import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';
import { breadcrumb } from '../shared/breadcrumb.js';

/** Static help page explaining how to install web apps from this site per browser. */
export function installHelp() {
	return layout({
		title: 'Install Web Apps',
		path: paths.install,
		description: 'How to install web apps from this site in Brave, Chrome, Microsoft Edge, Firefox, and Safari.',
		body: html`
			<article data-app-doc>
				${breadcrumb([{ label: 'Apps', href: paths.apps }, { label: 'Install apps', href: paths.install }])}
				<header>
					<h1>Install Web Apps</h1>
					<p>If your browser doesn’t show a one-click install button, you can install any app from this site using your browser’s built-in menu.</p>
				</header>
				<nav aria-label="Browsers">
					<a href="#brave">Brave</a>
					<a href="#chrome">Chrome</a>
					<a href="#edge">Microsoft Edge</a>
					<a href="#firefox">Firefox</a>
					<a href="#safari">Safari on Mac</a>
					<a href="#ios">Safari on iPhone or iPad</a>
				</nav>
				<section id="brave" aria-labelledby="brave-heading">
					<h2 id="brave-heading">Brave</h2>
					<ol>
						<li>Open the app you want to install in a regular (non-Private) window.</li>
						<li>On desktop, click the <strong>Install</strong> icon in the address bar, or open the menu and choose <strong>Save and share → Install page as app…</strong>.</li>
						<li>On Android, open the menu and tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li>
					</ol>
				</section>
				<section id="chrome" aria-labelledby="chrome-heading">
					<h2 id="chrome-heading">Chrome</h2>
					<ol>
						<li>Open the app you want to install in a regular (non-Incognito) window.</li>
						<li>On desktop, click the <strong>Install</strong> icon in the address bar, or open the menu and choose <strong>Cast, save, and share → Install page as app…</strong>.</li>
						<li>On Android, open the menu and tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li>
					</ol>
				</section>
				<section id="edge" aria-labelledby="edge-heading">
					<h2 id="edge-heading">Microsoft Edge</h2>
					<ol>
						<li>Open the app you want to install in a regular (non-InPrivate) window.</li>
						<li>On desktop, click the <strong>App available</strong> icon in the address bar, or open the menu and choose <strong>Apps → Install this site as an app</strong>.</li>
						<li>On Android, open the menu and tap <strong>Add to phone</strong>.</li>
					</ol>
				</section>
				<section id="firefox" aria-labelledby="firefox-heading">
					<h2 id="firefox-heading">Firefox</h2>
					<ol>
						<li>On Android, open the app, tap the menu button, and choose <strong>Install</strong> or <strong>Add to Home screen</strong>.</li>
						<li>On desktop, Firefox does not currently include built-in web app installation. Bookmark the app to reopen it quickly, or open it in Chrome, Edge, Brave, or Safari to install it as a standalone app.</li>
					</ol>
				</section>
				<section id="safari" aria-labelledby="safari-heading">
					<h2 id="safari-heading">Safari on Mac</h2>
					<ol>
						<li>Open the app you want to install in Safari (macOS Sonoma or later).</li>
						<li>Choose <strong>File → Add to Dock…</strong> from the menu bar, or click the <strong>Share</strong> button and choose <strong>Add to Dock</strong>.</li>
						<li>Name the app if you like and click <strong>Add</strong>.</li>
					</ol>
				</section>
				<section id="ios" aria-labelledby="ios-heading">
					<h2 id="ios-heading">Safari on iPhone or iPad</h2>
					<ol>
						<li>Open the app you want to install in Safari.</li>
						<li>Tap the <strong>Share</strong> button in the toolbar and choose <strong>Add to Home Screen</strong>.</li>
						<li>Tap <strong>Add</strong> to place the app on your Home Screen.</li>
					</ol>
				</section>
				<p>
					Back to <a href="${paths.messages}">Jessages</a> &middot;
					<a href="${paths.rainbow}">Rainbow Hour</a> &middot;
					<a href="${paths.crunch}">Crunch Time</a> &middot;
					<a href="${paths.lightsfinder}">Lightsfinder</a> &middot;
					<a href="${paths.apps}">All apps</a>
				</p>
			</article>
		`,
	});
}
