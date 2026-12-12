import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';

const gallery = [
	{
		href: paths.messages,
		docsHref: paths.messagesDocs,
		name: 'Jessages',
		description: 'Read my posts or send me a message.',
	},
	{
		href: paths.rainbow,
		docsHref: paths.rainbowDocs,
		name: 'Rainbow Hour',
		description: 'Find out when and where to look for a rainbow.',
	},
	{
		href: paths.crunch,
		docsHref: paths.crunchDocs,
		name: 'Crunch Time',
		description: 'A sit-up-powered pocket pet.',
	},
	{
		href: paths.lightsfinder,
		docsHref: paths.lightsfinderDocs,
		name: 'Lightsfinder',
		description: 'Discover holiday lights and figure out how to get to them.',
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
								<img src="${item.href}icon.svg" alt="" width="80" height="80" />
								<div>
									<h2>${item.name}</h2>
									<p>${item.description}</p>
								</div>
								<div>
									<a href="${item.href}" aria-label="Open ${item.name}">Open</a>
									<a href="${item.docsHref}" aria-label="About ${item.name}">About</a>
								</div>
							</li>
						`;
					})}
				</ul>
			</article>
		`,
	});
};
