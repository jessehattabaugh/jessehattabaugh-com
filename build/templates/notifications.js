import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';
import { breadcrumb } from '../shared/breadcrumb.js';

/** Static help page explaining how to allow Web Push notifications per browser. */
export function notificationsHelp() {
	return layout({
		title: 'Enable Push Notifications',
		path: paths.notifications,
		description: 'How to allow Web Push notifications in Brave, Chrome, Microsoft Edge, Firefox, and Safari.',
		body: html`
			<article data-app-doc>
				${breadcrumb([{ label: 'Apps', href: paths.apps }, { label: 'Push notifications', href: paths.notifications }])}
				<header>
					<h1>Enable Push Notifications</h1>
					<p>If a site says your browser doesn’t allow push notifications, check these settings for your browser and make sure you aren’t in a private or incognito window.</p>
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
						<li>Open <code>brave://settings/privacy</code> (or go to <strong>Settings → Privacy and security</strong>).</li>
						<li>Turn on <strong>Use Google services for push messaging</strong> and relaunch Brave.</li>
						<li>Open the app in a regular (non-Private) window, click the site settings icon in the address bar, and set <strong>Notifications</strong> to <strong>Allow</strong>.</li>
					</ol>
				</section>
				<section id="chrome" aria-labelledby="chrome-heading">
					<h2 id="chrome-heading">Chrome</h2>
					<ol>
						<li>Open the app in a regular (non-Incognito) window—Chrome blocks push subscriptions in Incognito and Guest profiles.</li>
						<li>Click the tune/settings icon in the address bar (or open <code>chrome://settings/content/notifications</code>) and set <strong>Notifications</strong> to <strong>Allow</strong> for this site.</li>
						<li>Confirm notifications are allowed for Chrome in your operating system settings, and make sure no VPN, firewall, or DNS blocker is blocking Google’s push service.</li>
					</ol>
				</section>
				<section id="edge" aria-labelledby="edge-heading">
					<h2 id="edge-heading">Microsoft Edge</h2>
					<ol>
						<li>Open the app in a regular (non-InPrivate) window.</li>
						<li>Click the lock/settings icon in the address bar (or open <code>edge://settings/content/notifications</code>) and set <strong>Notifications</strong> to <strong>Allow</strong> for this site.</li>
						<li>Check your operating system notification settings to ensure Microsoft Edge is permitted to show notifications.</li>
					</ol>
				</section>
				<section id="firefox" aria-labelledby="firefox-heading">
					<h2 id="firefox-heading">Firefox</h2>
					<ol>
						<li>Open the app in a regular (non-Private) window—Private Browsing disables service workers and Web Push.</li>
						<li>Open <code>about:preferences#privacy</code>, scroll to <strong>Permissions</strong>, click <strong>Settings…</strong> next to <strong>Notifications</strong>, and allow notifications for this site.</li>
					</ol>
				</section>
				<section id="safari" aria-labelledby="safari-heading">
					<h2 id="safari-heading">Safari on Mac</h2>
					<ol>
						<li>Open the app in a regular (non-Private) window.</li>
						<li>Open <strong>Safari → Settings → Websites → Notifications</strong> and set this site to <strong>Allow</strong>.</li>
						<li>Open macOS <strong>System Settings → Notifications</strong> and verify Safari is allowed to deliver notifications.</li>
					</ol>
				</section>
				<section id="ios" aria-labelledby="ios-heading">
					<h2 id="ios-heading">Safari on iPhone or iPad</h2>
					<ol>
						<li>iOS and iPadOS 16.4+ only support Web Push notifications for web apps added to your Home Screen.</li>
						<li>Tap the <strong>Share</strong> button in Safari, choose <strong>Add to Home Screen</strong>, and tap <strong>Add</strong>.</li>
						<li>Open the app from its Home Screen icon and tap the notification button again to allow alerts.</li>
					</ol>
				</section>
				<p>
					Back to <a href="${paths.messages}">Jessages</a> &middot;
					<a href="${paths.rainbow}">Rainbow Hour</a> &middot;
					<a href="${paths.apps}">All apps</a>
				</p>
			</article>
		`,
	});
}
