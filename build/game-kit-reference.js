import manifest from '../client/components/game-kit/custom-elements.json' with { type: 'json' };
import { gameKitElements } from '../shared/routes.js';
import { declarationFor } from './shared/cem-docs.js';
import { gameKitElement } from './templates/game-kit.js';

/** @param {import('../shared/routes.js').PageContext} [context] */
export function reference({ route } = {}) {
	if (!route) { throw new Error('Missing Game Kit reference route'); }
	const tag = gameKitElements.find((name) => { return name === route.name; });
	if (!tag) { throw new Error(`Unknown Game Kit element: ${route.name}`); }
	const declaration = declarationFor(manifest, route.name);
	return gameKitElement(tag, declaration);
}
