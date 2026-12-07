/** @typedef {import('custom-elements-manifest/schema').Package} Manifest */

/** Rebase local module references inside a cloned manifest module to a subdirectory.
 * @param {unknown} value @param {string} prefix */
function rebaseReferences(value, prefix) {
	if (Array.isArray(value)) {
		for (const item of value) { rebaseReferences(item, prefix); }
		return;
	}
	if (!value || typeof value !== 'object') { return; }
	const record = /** @type {Record<string, unknown>} */ (value);
	if (
		typeof record.module === 'string' &&
		!record.package &&
		record.module.startsWith(prefix)
	) {
		record.module = record.module.slice(prefix.length);
	}
	for (const child of Object.values(record)) {
		rebaseReferences(child, prefix);
	}
}

/** Project a subdirectory's Custom Elements Manifest from the single analyzed root manifest.
 * @param {Manifest} manifest @param {string} directory @param {string} [readme]
 * @returns {Manifest} */
export function projectManifest(manifest, directory, readme = '') {
	const prefix = `${directory.replaceAll('\\', '/').replace(/\/+$/, '')}/`;
	const modules = manifest.modules
		.filter((mod) => { return mod.path.startsWith(prefix); })
		.map((mod) => {
			const cloned = structuredClone(mod);
			cloned.path = cloned.path.slice(prefix.length);
			rebaseReferences(cloned, prefix);
			return cloned;
		});
	return {
		schemaVersion: manifest.schemaVersion,
		readme,
		modules,
	};
}
