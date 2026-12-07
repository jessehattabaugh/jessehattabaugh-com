import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';

const gallery = [
	{
		href: paths.crunch,
		name: 'Crunch Time',
		description: 'A situp-powered pocket pet',
		tags: ['Motion sensing', 'Voice coach', 'Virtual pet'],
	},
	{
		href: paths.lightsfinder,
		name: 'Lightsfinder',
		description: 'Discover holiday lights and take the scenic route',
		tags: ['Photo sightings', 'Season awards', 'Driving loops'],
	},
	{
		href: paths.messages,
		name: 'Jessages',
		description: 'Messages to Jesse',
		tags: ['WebAuthn', 'FIDO2', 'Push API', 'Service Workers', 'Cloudflare D1', 'Custom Elements'],
	},
	{
		href: paths.rainbow,
		name: 'Rainbow Hour',
		description: 'Know when rainbows are due',
		tags: ['Geolocation API', 'Web Push', 'Service Workers', 'Notifications API'],
	},
];

/** @param {import('../../shared/routes.js').PageContext} [context] @returns {import('../../shared/html.js').Raw} */
export const apps = ({ social } = {}) => {
	return layout({
		social,
		title: 'Apps',
		path: paths.apps,
		description: 'Standalone progressive web apps by Jesse Hattabaugh.',
		body: html`
			<article data-apps>
				<h1>Apps</h1>
				<p>Standalone progressive web apps &mdash; install any of these on your device.</p>
				<ul>
					${gallery.map((item) => {
						return html`
							<li>
								<a href="${item.href}">
									<img src="${item.href}icon.svg" alt="" width="64" height="64" />
									<strong>${item.name}</strong>
									<span>${item.description}</span>
									<div>${item.tags.map((tag) => { return html` <span>${tag}</span>`; })}</div>
								</a>
							</li>
						`;
					})}
				</ul>
			</article>
		`,
	});
};
