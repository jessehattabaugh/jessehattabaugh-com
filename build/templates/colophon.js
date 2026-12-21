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
			<article data-prose>
				<p data-eyebrow class="chip">Colophon</p>
				<h1>How this site is built</h1>
				<p>
					How do you know if I’ve replied to a message you sent me on
					<a href="${paths.messages}">Jessages</a>? You could just keep hitting
					refresh. That gets old pretty quick, so I taught the browser to do it
					for you—without writing a JSON API.
				</p>
				<dl data-specs aria-label="Site architecture">
					<div class="card"><dt class="meta">Runtime</dt><dd>Cloudflare Workers</dd></div>
					<div class="card"><dt class="meta">Database</dt><dd>Cloudflare D1</dd></div>
					<div class="card"><dt class="meta">Static Pages</dt><dd>Hono SSG</dd></div>
					<div class="card"><dt class="meta">Bundler</dt><dd>None</dd></div>
					<div class="card"><dt class="meta">Framework</dt><dd>None</dd></div>
					<div class="card"><dt class="meta">Templates</dt><dd>Tagged HTML</dd></div>
				</dl>
				<h2>What do you refresh?</h2>
				<p>
					In your conversation there’s a plain link called “Refresh messages”.
					Follow it and the server returns a web page containing an ordered list,
					one <code>&lt;li&gt;</code> per message.
				</p>
				<p>
					If I were going to build a separate API to fetch messages, what would I
					want it to return? A list of messages. Turns out I already had one of those.
				</p>
				<p>
					So the <code>&lt;message-thread&gt;</code> custom element grabs the URL
					from that exact link and calls <code>fetch()</code> with an
					<code>X-Fragment: true</code> header. That tells the server to skip the
					chrome and send back just the fragment. If anything changed, the element
					swaps in the new list.
				</p>
				<p>
					Turn off JavaScript and you’re right back to clicking the link yourself.
					That’s pretty much how I approach progressive enhancement everywhere on this site.
				</p>
				<h2>Where does the HTML come from?</h2>
				<p>
					Every template here is a plain JavaScript function that takes data and
					returns escaped HTML from a tagged template literal. Static pages run once
					in Node.js at build time; live apps run the exact same pattern on
					<a href="https://workers.cloudflare.com/" rel="noopener noreferrer">Cloudflare Workers</a>
					backed by
					<a href="https://developers.cloudflare.com/d1/" rel="noopener noreferrer">Cloudflare D1</a>.
				</p>
				<p>
					The browser gets the JavaScript and CSS byte-for-byte as I wrote them:
					native ES modules, CSS nesting, <code>@layer</code>, View Transitions,
					and Declarative Shadow DOM. No bundler, no transpiler, no CSS preprocessor.
				</p>
				<p>
					<a
						href="https://github.com/jessehattabaugh/jessehattabaugh-com"
						rel="noopener noreferrer"
						class="btn btn--outline"
					>
						Source code on GitHub
					</a>
				</p>
			</article>
		`,
	});
};
