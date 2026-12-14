import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';
import { PORTRAIT_DIMENSIONS } from '../branding.js';

export function aboutFragment() {
	return html`
		<article data-about>
			<h1>About Me</h1>
			<img
				src="${paths.portrait}"
				alt="Jesse Hattabaugh holding an ice cream cone"
				width="${PORTRAIT_DIMENSIONS.width}"
				height="${PORTRAIT_DIMENSIONS.height}"
			/>
			<p>
				I'm <a href="mailto:me@jessehattabaugh.com">Jesse Hattabaugh</a>, a software engineer.
				I write JavaScript, most of which runs in a web browser. Some of it runs
				on a server. Some of it writes the HTML you're reading right now.
			</p>
			<h2>What I do</h2>
			<p>
				I build web apps, design APIs and hook them up to other people's APIs.
				I also help people figure out why their websites are slow or difficult to use.
			</p>
			<p>
				Can you use your site without a mouse? How much of it still works if
				you turn off JavaScript? I got a little carried away with that last
				one. On <a href="${paths.messages}">Jessages</a> you can still sign in,
				send me a picture and come back later to see if I've replied.
			</p>
			<p>
				You can find my <a href="https://github.com/jessehattabaugh" rel="noopener noreferrer">open source projects on GitHub</a>,
				connect with me on <a href="https://x.com/jessehattabaugh" rel="noopener noreferrer">Twitter</a>
				and <a href="https://www.linkedin.com/in/jessehattabaugh/" rel="noopener noreferrer">LinkedIn</a>,
				or read about <a href="${paths.colophon}">how I built this site</a>.
			</p>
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
		description: 'I’m Jesse Hattabaugh. I build web apps and help people make their sites faster and more accessible.',
		body: aboutFragment(),
	});
};
