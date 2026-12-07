/// <reference path="./highlightjs.d.ts" />

/** @typedef {'xml' | 'css' | 'javascript' | 'bash'} CanonicalLanguage */
/** @typedef {typeof import('@highlightjs/cdn-assets/es/core.min.js').default} HljsCore */

const LANGUAGE_LOADERS = /** @type {const} */ ({
	xml: {
		load: () => { return import('@highlightjs/cdn-assets/es/languages/xml.min.js'); },
		extraAliases: ['markup'],
	},
	css: {
		load: () => { return import('@highlightjs/cdn-assets/es/languages/css.min.js'); },
		extraAliases: [],
	},
	javascript: {
		load: () => { return import('@highlightjs/cdn-assets/es/languages/javascript.min.js'); },
		extraAliases: [],
	},
	bash: {
		load: () => { return import('@highlightjs/cdn-assets/es/languages/bash.min.js'); },
		extraAliases: ['shell'],
	},
});

/** @type {Record<string, CanonicalLanguage>} */
const LANGUAGE_ALIASES = {
	xml: 'xml',
	html: 'xml',
	xhtml: 'xml',
	svg: 'xml',
	markup: 'xml',
	css: 'css',
	javascript: 'javascript',
	js: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	jsx: 'javascript',
	bash: 'bash',
	sh: 'bash',
	shell: 'bash',
};

/** @type {HljsCore | null} */
let core = null;
/** @type {Promise<HljsCore> | null} */
let corePromise = null;
/** @type {Map<CanonicalLanguage, Promise<void>>} */
const loadedLanguages = new Map();

/** @param {string} language @returns {CanonicalLanguage | null} */
function resolveLanguage(language) {
	return LANGUAGE_ALIASES[language.trim().toLowerCase()] ?? null;
}

/** @returns {Promise<HljsCore>} */
function loadCore() {
	if (core) {
		return Promise.resolve(core);
	}
	if (!corePromise) {
		corePromise = import('@highlightjs/cdn-assets/es/core.min.js').then((module) => {
			core = module.default;
			return core;
		}).catch((error) => {
			corePromise = null;
			throw error;
		});
	}
	return corePromise;
}

/**
 * Lazily import and register only the requested Highlight.js grammars.
 * Cached per canonical grammar so each language is fetched and registered once.
 * @param {Iterable<string>} languages
 * @returns {Promise<void>}
 */
export async function loadLanguages(languages) {
	/** @type {Set<CanonicalLanguage>} */
	const canonicals = new Set();
	for (const language of languages) {
		const canonical = resolveLanguage(language);
		if (canonical) {
			canonicals.add(canonical);
		}
	}
	if (canonicals.size === 0) {
		return;
	}
	const hljs = await loadCore();
	await Promise.all(
		[...canonicals].map((canonical) => {
			let pending = loadedLanguages.get(canonical);
			if (!pending) {
				const entry = LANGUAGE_LOADERS[canonical];
				pending = entry.load().then((module) => {
					hljs.registerLanguage(canonical, module.default);
					for (const alias of entry.extraAliases) {
						hljs.registerAliases(alias, { languageName: canonical });
					}
				}).catch((error) => {
					loadedLanguages.delete(canonical);
					throw error;
				});
				loadedLanguages.set(canonical, pending);
			}
			return pending;
		}),
	);
}

/** Highlight.js escapes source text and emits its own token spans.
 * Requires the language grammar to have been loaded via loadLanguages().
 * @param {string} source
 * @param {string} language
 * @returns {string | undefined} */
export function highlightCode(source, language) {
	if (!core) {
		return undefined;
	}
	const name = language.trim().toLowerCase();
	return core.getLanguage(name)
		? core.highlight(source, { language: name, ignoreIllegals: true }).value
		: undefined;
}

/** Lazily load the requested language grammar and highlight source text.
 * @param {string} source
 * @param {string} language
 * @returns {Promise<string | undefined>} */
export async function highlightCodeAsync(source, language) {
	await loadLanguages([language]);
	return highlightCode(source, language);
}
