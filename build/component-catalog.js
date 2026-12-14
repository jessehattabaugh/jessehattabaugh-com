import codeBlockManifest from '../client/components/code-block/custom-elements.json' with { type: 'json' };
import gameKitPackage from '../client/components/game-kit/package.json' with { type: 'json' };
import webCounterManifest from '../client/components/web-counter/custom-elements.json' with { type: 'json' };
import { paths } from '../shared/routes.js';

/** @typedef {{ name: string, description?: string, type?: { text: string } | string, default?: string }} ApiEntry */
/** @typedef {{ tagName?: string, description?: string, attributes?: ApiEntry[], events?: ApiEntry[], slots?: ApiEntry[], cssProperties?: ApiEntry[], cssParts?: ApiEntry[], 'x-listens'?: ApiEntry[], 'x-markup'?: ApiEntry[] }} ManifestDeclaration */

/** @param {{ modules: Array<{ declarations?: ManifestDeclaration[] }> }} manifest @param {string} tag */
function declarationFor(manifest, tag) {
	const entry = manifest.modules
		.flatMap(({ declarations = [] }) => { return declarations; })
		.find(({ tagName }) => { return tagName === tag; });
	if (!entry) { throw new Error(`Missing CEM declaration for ${tag}`); }
	return entry;
}

/** @type {Map<string, ManifestDeclaration>} */
export const componentDeclarations = new Map([
	['code-block', declarationFor(codeBlockManifest, 'code-block')],
	['web-counter', declarationFor(webCounterManifest, 'web-counter')],
]);

/** Catalog metadata. Add a component here, its page/route, and its browser tests. */
export const componentCatalog = [{
	tag: 'code-block',
	name: 'Code Block',
	path: paths.codeBlock,
	module: `${paths.codeBlock}index.js`,
	stylesheet: `${paths.codeBlock}styles.css`,
	manifest: `${paths.codeBlock}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/code-block',
	description: 'Syntax-highlighted HTML, CSS, JavaScript, and shell blocks that color-render on the server and re-highlight live.',
}, {
	tag: 'web-counter',
	name: 'Web Counter',
	path: paths.webCounter,
	module: `${paths.webCounter}index.js`,
	stylesheet: `${paths.webCounter}styles.css`,
	manifest: `${paths.webCounter}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/web-counter',
	description: 'A mechanical odometer page-view counter with Declarative Shadow DOM and a plain HTML fallback.',
}];

export const gameKitCatalog = {
	id: 'game-kit',
	name: 'Game Kit',
	path: paths.gameKit,
	module: `${paths.gameKit}index.js`,
	stylesheet: `${paths.gameKit}styles.css`,
	manifest: `${paths.gameKit}custom-elements.json`,
	package: `${paths.gameKit}package.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/game-kit',
	description: 'Custom elements for viewports, parallax layers, sprites, input, and scenes—walk through building Aether Wing piece by piece.',
	dependencies: gameKitPackage.dependencies,
};

export const kitCatalog = [gameKitCatalog];
export const componentEntries = [...componentCatalog, ...kitCatalog];
