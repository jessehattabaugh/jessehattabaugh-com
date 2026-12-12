import { html } from '../../shared/html.js';
import { layout } from '../../shared/templates/layout.js';
import { paths, routes } from '../../shared/routes.js';

export function homeFragment() {
	return html`
		<section>
			<h1>${routes.home.heading}</h1>
			<p>I'm Jesse Hattabaugh. I write software for the web.</p>
			<p>
				Say you wanted to send me a message. I could just put my email
				address here. Actually, <a href="${paths.about}">I did</a>.
				But then I wouldn't have had an excuse to write a messaging app
				and call it <a href="${paths.messages}">Jessages</a>.
			</p>
			<nav aria-label="Quick links">
				<a href="${paths.messages}" class="btn">Send me a message</a>
				<a href="${paths.apps}" class="btn btn--outline">Explore the apps</a>
			</nav>
		</section>
		<section aria-labelledby="explore-heading">
			<h2 id="explore-heading">What else have I been up to?</h2>
			<ul>
				<li>
					<h3><a href="${paths.apps}">Apps</a></h3>
					<p>I wrote an app to tell me when to go outside and look for a rainbow, and another one to find houses with Christmas lights.</p>
				</li>
				<li>
					<h3><a href="${paths.about}">About me</a></h3>
					<p>What I do for a living and where you can find my code.</p>
				</li>
				<li>
					<h3><a href="${paths.colophon}">How this site works</a></h3>
					<p>How I got Jessages to check for new messages by following the same link you do.</p>
				</li>
			</ul>
		</section>
	`;
}

/**
 * @returns {import('../../shared/html.js').Raw}
 */
export const home = () => {
	return layout({
		title: 'Home',
		path: paths.home,
		description: 'I’m Jesse Hattabaugh. Read my posts, send me a message on Jessages or try some of my other web apps.',
		body: homeFragment(),
	});
};
