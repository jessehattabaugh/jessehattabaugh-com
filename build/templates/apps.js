import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';

const gallery = [
	{
		href: paths.crunch,
		docsHref: paths.crunchDocs,
		name: 'Crunch Time',
		description: 'A situp-powered pocket pet',
		tags: ['Motion sensing', 'Voice coach', 'Virtual pet'],
	},
	{
		href: paths.lightsfinder,
		docsHref: paths.lightsfinderDocs,
		name: 'Lightsfinder',
		description: 'Discover holiday lights and figure out how to get to them.',
		tags: ['Photo sightings', 'Season awards', 'Driving loops'],
	},
	{
		href: paths.messages,
		docsHref: paths.messagesDocs,
		name: 'Jessages',
		description: 'Read my posts or send me a message.',
		tags: ['RSS', 'Passkeys', 'Notifications'],
	},
	{
		href: paths.rainbow,
		docsHref: paths.rainbowDocs,
		name: 'Rainbow Hour',
		description: 'When should you go outside and which way should you look?',
		tags: ['Geolocation API', 'Web Push', 'Service Workers', 'Notifications API'],
	},
];

/** @returns {import('../../shared/html.js').Raw} */
export const apps = () => {
	return layout({
		title: 'Apps',
		path: paths.apps,
		description: 'Send me a message on Jessages, find holiday lights or check the weather for rainbows.',
		body: html`
			<article data-apps>
				<h1>Apps</h1>
				<p>These are some web apps I've written. You can use them right here in
					your browser. If you find yourself coming back to one, you can install
					it on your phone.</p>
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
								<a href="${item.docsHref}">About ${item.name}</a>
							</li>
						`;
					})}
				</ul>
			</article>
		`,
	});
};
