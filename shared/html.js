/** Marks a string as already-safe HTML so it is not re-escaped. */
export class Raw {
	/** @param {string} value */
	constructor(value) {
		this.value = value;
	}
}

/** @type {Record<string, string>} */
const HTML_ESCAPES = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;',
};

const HTML_ESCAPE_RE = /[&<>"']/g;

/** @param {string} char */
function replaceHtmlChar(char) {
	return HTML_ESCAPES[char] ?? char;
}

/** @param {string} s */
function escapeHtml(s) {
	return s.replace(HTML_ESCAPE_RE, replaceHtmlChar);
}

/** @typedef {string | number | boolean | null | undefined | Raw} HtmlValue */

/**
 * Auto-escaping HTML tagged template. Returns a Raw so templates can nest.
 * Treats null, undefined, and false as empty so conditional interpolations
 * can omit empty fallbacks.
 * @param {TemplateStringsArray} strings
 * @param {...(HtmlValue | Array<HtmlValue>)} values
 * @returns {Raw}
 */
export function html(strings, ...values) {
	const [firstChunk = ''] = strings;
	let out = firstChunk;
	for (let i = 0; i < values.length; i++) {
		const v = values[i];
		if (v instanceof Raw) {
			out += v.value;
		} else if (v === null || v === undefined || v === false) {
			// Empty conditional interpolation.
		} else if (Array.isArray(v)) {
			for (let j = 0; j < v.length; j++) {
				const item = v[j];
				if (item instanceof Raw) {
					out += item.value;
				} else if (item !== null && item !== undefined && item !== false) {
					out += escapeHtml(String(item));
				}
			}
		} else {
			out += escapeHtml(String(v));
		}
		out += strings[i + 1];
	}
	return new Raw(out);
}

/**
 * Render a Raw (or string) to a final HTML string.
 * @param {Raw | string} node
 * @returns {string}
 */
export const render = (node) => {
	return node instanceof Raw ? node.value : escapeHtml(String(node));
};
