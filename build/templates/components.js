import { codeBlockHead, codeExample } from '../../shared/templates/code-example.js';
import { html } from '../../shared/html.js';
import { layout } from '../../shared/templates/layout.js';
import { webCounter } from '../../shared/templates/web-counter.js';
import { paths } from '../../shared/routes.js';
import { componentCatalog, componentDeclarations, kitCatalog } from '../component-catalog.js';
import { apiTable } from './game-kit.js';

/** @param {string} label @param {string} language @param {string} source */
function code(label, language, source) {
	return codeExample({ caption: `${label} · ${language}`, label, language: language.toLowerCase(), source });
}

/** Component-specific showcases; add a renderer alongside each new catalog entry.
 * @type {Map<string, () => import('../../shared/html.js').Raw>} */
const showcases = new Map([
	['code-block', () => { return code('Sample markup', 'HTML', '<button type="button">Save</button>'); }],
	['web-counter', () => { return html`${webCounter(1234)}`; }],
]);

export function components() {
	return layout({
		head: codeBlockHead,
		title: 'Components',
		path: '/components/',
		description:
			'Reusable Custom Elements by Jesse Hattabaugh. Native HTML, ES modules, attributes down and events up.',
		body: html`<article data-components>
			<h1>Components</h1>
			<p>
				I publish this collection so anyone can use the same Web Standard Custom Elements
				that run this site. They are plain Custom Elements built on native HTML, so they
				work on any page, with a framework, a static site generator, or no JavaScript
				tooling at all. Copy the files, vendor them, or import them as a local package.
			</p>
			${code(
				'Use a component on your own site',
				'HTML',
				`<script type="module" src="/vendor/web-counter/index.js"></script>
<web-counter value="1234"></web-counter>`,
			)}
			<p>
				Copy a component directory into your site and load its ES module. There is no build
				step, framework wrapper, or global stylesheet to adopt. Keep the module, README,
				license, and manifest together so updates stay reviewable.
			</p>
			<p>
				Send state down with attributes. Send data up with events. Keep useful HTML
				underneath.
			</p>
			<p>
				Every component and kit ships a
				<a href="https://custom-elements-manifest.open-wc.org/">Custom Elements Manifest</a
				>, a JSON file named <code>custom-elements.json</code> that describes its tags,
				attributes, events, slots, CSS parts, and exports. The Open Web Components project
				provides the format’s analyzer and plugins: editors and documentation tools read the
				manifest for autocomplete and API reference, while
				<code>@custom-elements-manifest/analyzer</code> regenerates it from source. Each
				entry below links its manifest. Download the
				<a href="/custom-elements.json">site-wide Custom Elements Manifest</a> for all
				registered tags. The
				<a href="/components/catalog.json">component catalog JSON</a> lists every manifest
				URL.
			</p>
			${code(
				'Regenerate a vendored manifest',
				'Shell',
				`npm install --save-dev @custom-elements-manifest/analyzer
npx cem analyze --globs "vendor/web-counter/**/*.js"`,
			)}
			<p>
				Point <code>--globs</code> at the component files you vendored. The analyzer writes
				<code>custom-elements.json</code> and records it in <code>package.json</code>, so
				the same tooling can discover a component you publish yourself.
			</p>
			${componentCatalog.map((component) => {
				const showcase = showcases.get(component.tag);
				return html`<section aria-label="${component.tag}">
					<h3><a href="${component.path}">${component.name ?? component.tag}</a></h3>
					<p>${component.description}</p>
					${showcase && html`<div data-live-example>${showcase()}</div>`}
					<p>
						<a href="${component.path}">Documentation and examples</a> ·
						<a href="${component.source}">Source on GitHub</a> ·
						<a href="${component.manifest}">Custom Elements Manifest</a>
					</p>
				</section>`;
			})}
			<section aria-labelledby="kits">
				<h2 id="kits">Kits</h2>
				<p>
					Kits are separate collections of elements that share a purpose but stand on
					their own. Use one kit by itself, mix elements from different kits, or combine
					them on the same page. Each kit ships its own module and stylesheet and lists
					any kit dependencies.
				</p>
				${kitCatalog.map((kit) => {
					return html`<section aria-label="${kit.name}">
						<h3><a href="${kit.path}">${kit.name}</a></h3>
						<p>${kit.description}</p>
						<p>
							<a href="${kit.path}">Tutorial and element reference</a> ·
							<a href="${kit.manifest}">Custom Elements Manifest</a> ·
							<a href="${kit.module}">ES module</a> ·
							<a href="${kit.stylesheet}">Stylesheet</a>
						</p>
					</section>`;
				})}
			</section>
			<h2>Component files</h2>
			<p>
				Each component and kit ships an ES module, an MIT license, and a Custom Elements
				Manifest. The catalog includes artifact URLs and kit dependencies. See the
				<a href="/components/catalog.json">component catalog JSON</a>.
			</p>
			<p>Find the source on GitHub or use the published files listed in the catalog.</p>
		</article>`,
	});
}

export function webCounterPage() {
	const api = componentDeclarations.get('web-counter');
	return layout({ head: codeBlockHead, title: 'Web Counter', path: paths.webCounter,
		description: 'Display a page view count with a reusable custom element and native HTML fallback.',
		body: html`<article data-components>
			<p><a href="${paths.components}">All components</a> / Web Counter</p>
			<h1>Web Counter</h1>
			<p>${api?.description ?? 'Display a page-view count on rolling digits styled like a mechanical odometer.'}</p>
			<section aria-label="Sample counter"><h2>Sample counter</h2><div data-live-example>${webCounter(1234, '2')}</div></section>
			<section aria-labelledby="web-counter-usage">
				<h2 id="web-counter-usage">Usage</h2>
				${code('Web Counter HTML', 'HTML', `<script type="module" src="./index.js"></script>
<web-counter value="1234"></web-counter>`)}
				<p>Keep <code>styles.css</code> next to <code>index.js</code>; the element loads the stylesheet inside its shadow root. <code>value</code> accepts decimal integers from <code>0</code> through <code>Number.MAX_SAFE_INTEGER</code>, starting blank until a valid count is supplied and preserving the displayed count on invalid updates.</p>
				<p>Set <code>leading-zeros</code> to an integer from <code>0</code> through <code>16</code> (<code>0</code> omits leading zeros; absent or invalid values default to one). The stylesheet rolls each wheel once on arrival and skips motion under <code>prefers-reduced-motion: reduce</code>.</p>
			</section>
			<section aria-labelledby="web-counter-ssr">
				<h2 id="web-counter-ssr">Server rendering and fallback</h2>
				<p>For zero-JS server rendering, place a <code>&lt;template shadowrootmode="open"&gt;</code> directly inside <code>&lt;web-counter&gt;</code> with the stylesheet link, an <code>&lt;output aria-label="Page views"&gt;</code> containing the initial count (and optionally pre-rendered digit wheels), and <code>&lt;slot name="label"&gt;Page views&lt;/slot&gt;</code>. The element reuses that output on upgrade. A light-DOM <code>&lt;output&gt;</code> child provides a plain fallback without Declarative Shadow DOM, and a child with <code>slot="label"</code> overrides the caption.</p>
			</section>
			${api && html`<section aria-labelledby="web-counter-api">
				<h2 id="web-counter-api">API</h2>
				${apiTable('Attributes', api.attributes)}
				${apiTable('Slots', api.slots)}
			</section>`}
			<p><a href="${paths.webCounter}index.js">ES module</a> · <a href="${paths.webCounter}styles.css">Stylesheet</a> · <a href="${paths.webCounter}custom-elements.json">Custom Elements Manifest</a> · <a href="${paths.webCounter}README.md">Component README</a> · <a href="${paths.webCounter}LICENSE">MIT License</a></p>
		</article>` });
}

export function codeBlockPage() {
	const api = componentDeclarations.get('code-block');
	return layout({ head: codeBlockHead, title: 'Code Block', path: paths.codeBlock,
		description: 'Display syntax-highlighted source with the code-block custom element.',
		body: html`<article data-components>
			<p><a href="${paths.components}">All components</a> / Code Block</p>
			<h1>Code Block</h1>
			<p>${api?.description ?? 'Use <code-block> to display source that readers can select, copy, and scroll with the keyboard.'}</p>
			<section aria-labelledby="code-block-examples">
				<h2 id="code-block-examples">Examples</h2>
				<div data-live-example>${code('HTML source', 'HTML', '<button type="button" class="save">Save</button>')}</div>
				<div data-live-example>${code('CSS source', 'CSS', 'button.save { color: #173760; }')}</div>
				<div data-live-example>${code('JavaScript source', 'JavaScript', "const label = 'Save';")}</div>
				<div data-live-example>${code('Shell source', 'Shell', "printf '%s' Ready")}</div>
			</section>
			<section aria-labelledby="code-block-usage">
				<h2 id="code-block-usage">Use Code Block</h2>
				<p>Put escaped source inside <code>&lt;pre&gt;&lt;code&gt;</code>. Give the <code>&lt;pre&gt;</code> a label and <code>tabindex="0"</code> so keyboard users can scroll long lines.</p>
				${code('Code Block markup', 'HTML', `<link rel="stylesheet" href="/components/code-block/styles.css">
<script type="importmap">
	{"imports":{"@highlightjs/cdn-assets/es/":"/vendor/highlightjs/"}}
</script>
<script type="module" src="/components/code-block/index.js"></script>

<code-block language="html">
	<pre tabindex="0" aria-label="Button source"><code>&lt;button type="button"&gt;Save&lt;/button&gt;</code></pre>
</code-block>`)}
				<p>Set <code>language</code> to <code>html</code> (<code>markup</code>), <code>css</code>, <code>javascript</code> (<code>js</code>), or <code>bash</code> (<code>shell</code>, <code>sh</code>). Unknown languages display as plain text. When creating a block dynamically in JavaScript, assign source with <code>textContent</code> before connecting the element; changing <code>language</code> recolors the current text.</p>
				<p>Authored examples rendered via the site’s <code>codeExample</code> template already contain syntax spans and stay colored with JavaScript disabled, while browser-created blocks load the same Highlight.js ES grammars on demand. For standalone self-hosting, copy <code>/components/code-block/</code> (<code>index.js</code>, <code>code-block.js</code>, <code>styles.css</code>), <code>/shared/code-highlight.js</code>, and <code>core.min.js</code> plus <code>languages/xml.min.js</code>, <code>css.min.js</code>, <code>javascript.min.js</code>, and <code>bash.min.js</code> from <code>@highlightjs/cdn-assets/es/</code> (with its BSD-3-Clause <code>LICENSE</code>) into <code>/vendor/highlightjs/</code>.</p>
			</section>
			${api && html`<section aria-labelledby="code-block-api">
				<h2 id="code-block-api">API</h2>
				${apiTable('Attributes', api.attributes)}
				${apiTable('CSS custom properties', api.cssProperties)}
			</section>`}
			<p><a href="${paths.codeBlock}README.md">Component README</a> · <a href="${paths.codeBlock}index.js">ES module</a> · <a href="${paths.codeBlock}styles.css">Stylesheet</a> · <a href="${paths.codeBlock}custom-elements.json">Custom Elements Manifest</a> · <a href="${paths.codeBlock}LICENSE">MIT License</a></p>
		</article>` });
}
