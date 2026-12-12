import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';

/**
 * @returns {import('../../shared/html.js').Raw}
 */
export const colophon = () => {
	return layout({
		title: 'Colophon',
		path: paths.colophon,
		description: 'How I use the same HTML to show you a page of messages and to check for new ones in the background.',
		body: html`
			<article>
				<h1>How this site is built</h1>
				<p>
					How do you know if I've replied to a message you sent me on
					<a href="${paths.messages}">Jessages</a>? Well, you could just
					keep hitting the refresh button.
				</p>
				<p>
					That gets old pretty quick. So I wrote some JavaScript to do it for you.
				</p>
				<h2>What do you refresh?</h2>
				<p>
					There's a link in your conversation called “Refresh messages”.
					Follow that link and you get a web page with all the messages in
					our conversation. Somewhere in there is an ordered list, one
					<code>&lt;li&gt;</code> per message.
				</p>
				<p>
					Now if I were going to write an API to get a list of messages,
					what would I want it to return? A list of messages. Seems like
					I've already got one of those.
				</p>
				<p>
					So the <code>&lt;message-thread&gt;</code> custom element gets the
					URL from that same link and calls <code>fetch()</code> with an
					<code>X-Fragment: true</code> header. That tells the server it can
					leave off the rest of the page. If the list has changed I replace
					the contents of the old list with the contents of the new one.
				</p>
				<p>
					If you turn off JavaScript, or your browser doesn't support view
					transitions, you're back to clicking the link yourself. That's
					pretty much how I go about doing progressive enhancement.
				</p>
				<h2>Where does the HTML come from?</h2>
				<p>
					I wrote a JavaScript function that takes some data and returns HTML
					using a tagged template literal. Actually I wrote a bunch of them.
					For pages like this one I run them once in Node.js when I build the site.
					For things like your conversation I run them on
					<a href="https://workers.cloudflare.com/" rel="noopener noreferrer">Cloudflare Workers</a>
					when you ask for the page. I store the messages in
					<a href="https://developers.cloudflare.com/d1/" rel="noopener noreferrer">Cloudflare D1</a>.
				</p>
				<p>
					The browser gets the JavaScript and CSS pretty much the way I wrote
					them. I use ES modules, CSS nesting and <code>@layer</code>. There's
					no bundler, transpiler or CSS preprocessor.
				</p>
				<p>
					<a
						href="https://github.com/jessehattabaugh/jessehattabaugh-com"
						rel="noopener noreferrer"
					>
						Source code on GitHub
					</a>
				</p>
			</article>
		`,
	});
};
