import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';

const gallery = [
	{
		slug: 'messages',
		href: paths.messages,
		name: 'Jessages',
		description: 'Read my posts, message me privately, and get notified when I write back.',
		tags: ['Passkeys (WebAuthn)', 'Web Push', 'Web Share'],
	},
	{
		slug: 'rainbow-hour',
		href: paths.rainbow,
		name: 'Rainbow Hour',
		description: 'Calculates sun angle and local weather to tell you when to step outside—and which way to look.',
		tags: ['Geolocation', 'Service Workers', 'Web Storage', 'Web Push'],
	},
	{
		slug: 'crunch-time',
		href: paths.crunch,
		name: 'Crunch Time',
		description: 'Do sit-ups, feed a pocket pet named Mochi, and let your phone count reps out loud.',
		tags: ['DeviceMotion', 'Web Speech', 'Screen Wake Lock'],
	},
	{
		slug: 'lightsfinder',
		href: paths.lightsfinder,
		name: 'Lightsfinder',
		description: 'Pin neighborhood holiday displays, share photos, and route a loop that gets you home on time.',
		tags: ['Camera capture', 'Geolocation', 'Web Share'],
	},
];

/** @returns {import('../../shared/html.js').Raw} */
export const apps = () => {
	return layout({
		title: 'Apps',
		path: paths.apps,
		description: 'Four installable web apps built on raw web standards: Jessages, Rainbow Hour, Crunch Time, and Lightsfinder.',
		body: html`
			<article data-apps>
				<p data-eyebrow class="chip">Installable Web Apps</p>
				<h1>Apps</h1>
				<p>Four small apps built on raw web standards. Use them right in your browser or install them to your home screen.</p>
				<ul class="list-plain">
					${gallery.map((item) => {
						return html`
							<li data-app-card="${item.slug}" class="card card-lift">
								<img src="${item.href}icon.svg" alt="" width="72" height="72" />
								<h2>${item.name}</h2>
								<div data-app-actions>
									<a href="${item.href}" aria-label="Open ${item.name}">Open</a>
									<install manifest="${item.href}manifest.webmanifest" installurl="${item.href}" aria-label="Install ${item.name}">
										<a href="${item.href}#install" aria-label="Install ${item.name}">Install</a>
									</install>
								</div>
								<p>${item.description}</p>
								<ul class="list-plain" aria-label="Web platform features">
									${item.tags.map((tag) => { return html`<li class="chip">${tag}</li>`; })}
								</ul>
							</li>
						`;
					})}
				</ul>
			</article>
		`,
	});
};
