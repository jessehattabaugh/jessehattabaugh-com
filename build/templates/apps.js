import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';

const gallery = [
	{
		href: paths.messages,
		name: 'Jessages',
		description: 'Read my posts, message me privately and get notified when I reply.',
		tags: ['Passkeys (WebAuthn)', 'Web Push', 'Web Share'],
	},
	{
		href: paths.rainbow,
		name: 'Rainbow Hour',
		description: 'Get a local rainbow alert and find out which way to look.',
		tags: ['Geolocation', 'Service Workers', 'IndexedDB', 'Web Push'],
	},
	{
		href: paths.crunch,
		name: 'Crunch Time',
		description: 'Raise a pocket pet while your phone counts your sit-ups out loud.',
		tags: ['DeviceMotion', 'Web Speech', 'Screen Wake Lock'],
	},
	{
		href: paths.lightsfinder,
		name: 'Lightsfinder',
		description: 'Share photos of holiday lights and plan a drive to see them.',
		tags: ['Camera capture', 'Geolocation', 'Web Share'],
	},
];

/** @returns {import('../../shared/html.js').Raw} */
export const apps = () => {
	return layout({
		title: 'Apps',
		path: paths.apps,
		description: 'Try four installable web apps for messaging, rainbow alerts, sit-ups and holiday lights.',
		body: html`
			<article data-apps>
				<h1>Apps</h1>
				<p>I built these apps with web standards. Try them in your browser or install them on your phone.</p>
				<ul>
					${gallery.map((item) => {
						return html`
							<li>
								<img src="${item.href}icon.svg" alt="" width="88" height="88" />
								<h2>${item.name}</h2>
								<div>
									<a href="${item.href}" aria-label="Open ${item.name}">Open</a>
									<install manifest="${item.href}manifest.webmanifest" installurl="${item.href}" aria-label="Install ${item.name}">
										<a href="${item.href}#install" aria-label="Install ${item.name}">Install</a>
									</install>
								</div>
								<p>${item.description}</p>
								<ul aria-label="Web platform features">
									${item.tags.map((tag) => { return html`<li>${tag}</li>`; })}
								</ul>
							</li>
						`;
					})}
				</ul>
			</article>
		`,
	});
};
