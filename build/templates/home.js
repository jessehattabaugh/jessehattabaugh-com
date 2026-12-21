import { html } from '../../shared/html.js';
import { layout } from '../../shared/templates/layout.js';
import { paths, routes } from '../../shared/routes.js';

function homeFragment() {
	return html`
		<section data-hero>
			<div data-hero-copy>
				<p data-eyebrow class="chip">Jesse Hattabaugh &middot; Software Engineer</p>
				<h1>${routes.home.heading}</h1>
				<p>
					I build web apps, browser games, and standalone HTML components&mdash;no frameworks,
					no bundlers, and they still work with JavaScript turned off.
				</p>
				<p>
					Want to say hi? I could’ve just dropped my email address here. Actually,
					<a href="${paths.about}">I did</a>. But then I wouldn’t have had an excuse
					to write a messaging app and call it <a href="${paths.messages}">Jessages</a>.
				</p>
				<nav aria-label="Quick links">
					<a href="${paths.messages}" class="btn">Send me a message</a>
					<a href="${paths.apps}" class="btn btn--outline">Explore the apps</a>
				</nav>
			</div>
			<figure data-hero-art>
				<picture>
					<source srcset="${paths.heroArtDark}" media="(prefers-color-scheme: dark)" type="image/webp" />
					<img
						src="${paths.heroArtLight}"
						alt="Translucent glass water globe with koi fish and lotus flowers, encircled by an iridescent ring, floating bubbles, and optical discs"
						width="880"
						height="542"
						fetchpriority="high"
					/>
				</picture>
				<figcaption>
					<span class="chip">0 bundlers</span>
					<span class="chip">4 PWAs</span>
					<span class="chip">1 HTML arcade game</span>
				</figcaption>
			</figure>
		</section>
		<section aria-labelledby="explore-heading" data-bento>
			<h2 id="explore-heading">Start somewhere fun</h2>
			<ul class="list-plain">
				<li>
					<article data-card="wide" class="card card-lift">
						<div>
							<p data-eyebrow class="chip">Browser Game</p>
							<h3><a href="${paths.aetherWing}">Aether Wing</a></h3>
							<p>
								A faux-3D arcade shooter written in plain HTML. Fly three sectors with
								keyboard, touch, gamepad&mdash;or radio buttons with JavaScript off.
							</p>
							<span data-card-action class="meta" aria-hidden="true">Play Aether Wing &rarr;</span>
						</div>
						<div data-card-art>
							<img
								src="${paths.aetherWing}cover.png"
								alt="Aether Wing pixel-art flight over a perspective grid"
								width="640"
								height="400"
								loading="lazy"
							/>
						</div>
					</article>
				</li>
				<li>
					<article data-card="apps" class="card card-lift">
						<div>
							<p data-eyebrow class="chip">Installable PWAs</p>
							<h3><a href="${paths.apps}">Apps</a></h3>
							<p>
								Private messaging with passkeys, local rainbow alerts, a sit-up-powered
								pocket pet, and a holiday lights route planner.
							</p>
						</div>
						<div data-icon-dock aria-hidden="true">
							<img src="${paths.messages}icon.svg" alt="" width="48" height="48" loading="lazy" />
							<img src="${paths.rainbow}icon.svg" alt="" width="48" height="48" loading="lazy" />
							<img src="${paths.crunch}icon.svg" alt="" width="48" height="48" loading="lazy" />
							<img src="${paths.lightsfinder}icon.svg" alt="" width="48" height="48" loading="lazy" />
						</div>
						<span data-card-action class="meta" aria-hidden="true">Open all four apps &rarr;</span>
					</article>
				</li>
				<li>
					<article data-card="standard" class="card card-lift">
						<div>
							<p data-eyebrow class="chip">Custom Elements</p>
							<h3><a href="${paths.components}">Components</a></h3>
							<p>
								Drop-in Web Standard Custom Elements&mdash;including the odometer in
								the footer and the kit behind Aether Wing.
							</p>
						</div>
						<span data-card-action class="meta" aria-hidden="true">Browse components &rarr;</span>
					</article>
				</li>
				<li>
					<article data-card="standard" class="card card-lift">
						<div>
							<p data-eyebrow class="chip">Colophon</p>
							<h3><a href="${paths.colophon}">How this site works</a></h3>
							<p>
								How Jessages checks for replies by fetching the same HTML link you
								click, with zero JSON APIs or build bundlers.
							</p>
						</div>
						<span data-card-action class="meta" aria-hidden="true">Read the architecture &rarr;</span>
					</article>
				</li>
				<li>
					<article data-card="standard" class="card card-lift">
						<div>
							<p data-eyebrow class="chip">Background</p>
							<h3><a href="${paths.about}">About me</a></h3>
							<p>
								What I do for a living, why I obsess over turning JavaScript off, and
								where to find my code.
							</p>
						</div>
						<span data-card-action class="meta" aria-hidden="true">Meet Jesse &rarr;</span>
					</article>
				</li>
			</ul>
		</section>
		<section aria-labelledby="principles-heading" data-principles>
			<h2 id="principles-heading">How everything here is built</h2>
			<ol class="list-plain">
				<li class="card">
					<span data-num class="chip">01</span>
					<h3>No-JS baseline</h3>
					<p>Every form, message thread, map, and even the arcade shooter works with plain HTML before any script loads.</p>
				</li>
				<li class="card">
					<span data-num class="chip">02</span>
					<h3>Raw web platform</h3>
					<p>ES modules, CSS nesting, <code>@layer</code>, View Transitions, and Custom Elements&mdash;shipped to your browser byte-for-byte.</p>
				</li>
				<li class="card">
					<span data-num class="chip">03</span>
					<h3>Edge-rendered HTML</h3>
					<p>Static pages pre-rendered at build time; live apps rendered on Cloudflare Workers and D1 from the exact same templates.</p>
				</li>
			</ol>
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
		description: 'Jesse Hattabaugh — web apps, an HTML arcade game, and standalone Custom Elements that work even with JavaScript off.',
		body: homeFragment(),
	});
};
