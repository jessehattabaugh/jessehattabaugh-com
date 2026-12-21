import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';
import { PORTRAIT_DIMENSIONS } from '../branding.js';

function aboutFragment() {
	return html`
		<article data-about>
			<div>
				<p data-eyebrow class="chip">Software Engineer</p>
				<h1>About Me</h1>
				<p>
					I’m <a href="mailto:me@jessehattabaugh.com">Jesse Hattabaugh</a>, a software engineer.
					I write JavaScript&mdash;mostly for browsers, some for servers, and a bit that
					printed the HTML you’re reading right now.
				</p>
				<h2>What I do</h2>
				<p>
					I build web apps, design APIs, and wire up other people’s APIs. I also help teams
					figure out why their sites feel slow or fight the people trying to use them.
				</p>
				<p>
					Can you get through your site without a mouse? What still works if you flip
					JavaScript off? I got a little carried away with that last question. On
					<a href="${paths.messages}">Jessages</a> you can sign in, send me a photo, and
					check for my reply without a single line of client script&mdash;and yes, even my
					faux-3D arcade game still runs.
				</p>
				<h2>Elsewhere</h2>
				<ul data-link-list class="list-plain">
					<li><a href="mailto:me@jessehattabaugh.com">me@jessehattabaugh.com</a></li>
					<li><a href="https://github.com/jessehattabaugh" rel="noopener noreferrer">GitHub</a></li>
					<li><a href="https://x.com/jessehattabaugh" rel="noopener noreferrer">Twitter / X</a></li>
					<li><a href="https://www.linkedin.com/in/jessehattabaugh/" rel="noopener noreferrer">LinkedIn</a></li>
					<li><a href="${paths.colophon}">How I built this site</a></li>
				</ul>
			</div>
			<figure data-portrait-card class="card">
				<img
					src="${paths.portrait}"
					alt="Jesse Hattabaugh holding an ice cream cone"
					width="${PORTRAIT_DIMENSIONS.width}"
					height="${PORTRAIT_DIMENSIONS.height}"
					fetchpriority="high"
				/>
				<figcaption>
					<span class="chip">Web standards</span>
					<span class="chip">Accessibility</span>
					<span class="chip">Performance</span>
				</figcaption>
			</figure>
		</article>
	`;
}

/**
 * @returns {import('../../shared/html.js').Raw}
 */
export const about = () => {
	return layout({
		title: 'About Me',
		path: paths.about,
		description: 'I’m Jesse Hattabaugh. I build web apps and help teams make their sites faster and easier to use.',
		body: aboutFragment(),
	});
};
