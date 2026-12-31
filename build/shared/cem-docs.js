/** Shared Custom Elements Manifest lookup and API table rendering for build docs. */
import { html } from '../../shared/html.js';

/** @typedef {{ name: string, description?: string, type?: { text: string } | string, default?: string }} ApiEntry */
/** @typedef {{ tagName?: string, description?: string, attributes?: ApiEntry[], members?: ApiEntry[], events?: ApiEntry[], slots?: ApiEntry[], cssProperties?: ApiEntry[], cssParts?: ApiEntry[], 'x-listens'?: ApiEntry[], 'x-markup'?: ApiEntry[] }} ManifestDeclaration */

/** @param {{ modules: Array<{ declarations?: ManifestDeclaration[] }> }} manifest @param {string} tag */
export function declarationFor(manifest, tag) {
	const entry = manifest.modules
		.flatMap(({ declarations = [] }) => { return declarations; })
		.find(({ tagName }) => { return tagName === tag; });
	if (!entry) { throw new Error(`Missing CEM declaration for ${tag}`); }
	return entry;
}

/** @param {string} label @param {ApiEntry[]} [entries] */
let tableSequence = 0;

/** @param {string} label @param {ApiEntry[]} [entries] @param {string} [idPrefix] */
export function apiTable(label, entries, idPrefix) {
	if (!entries?.length) { return html`<h3>${label}</h3><p>None.</p>`; }
	const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
	const captionId = idPrefix ? `${idPrefix}-${slug}` : `api-table-${slug}-${++tableSequence}`;
	return html`<div data-table-wrap tabindex="0" role="region" aria-labelledby="${captionId}"><table class="card">
		<caption id="${captionId}">${label}</caption>
		<thead><tr><th scope="col">Name</th><th scope="col">Type or default</th><th scope="col">Behavior</th></tr></thead>
		<tbody>${entries.map(({ name, description = '', type, default: initial }) => {
			const typeText = typeof type === 'string' ? type : type?.text;
			return html`<tr><th scope="row"><code>${name}</code></th>
				<td>${typeText && html`<code>${typeText}</code>`}
					${initial === undefined ? html`` : html`<span>Default <code>${initial}</code></span>`}</td>
				<td>${description}</td></tr>`;
		})}</tbody>
	</table></div>`;
}
