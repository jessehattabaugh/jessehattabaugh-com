import { highlightCodeAsync } from '../../../shared/code-highlight.js';

/**
 * Highlights the source text in a native pre and code pair. Place source in a direct pre containing a code element before connection. Changing language recolors the current source.
 * @attr {string} [language=html] - Highlight.js grammar. Supports HTML, CSS, JavaScript and Bash. Unknown languages display as plain text.
 * @cssprop [--space-md=1rem] - Padding around the source.
 * @cssprop [--color-border-strong=#3f3758] - Border color of the source panel.
 * @cssprop [--radius=.625rem] - Corner radius of the source panel.
 */
export class CodeBlock extends HTMLElement {
	/** @internal */
	static observedAttributes = ['language'];
	#renderId = 0;

	/** @internal */
	connectedCallback() {
		void this.#render();
	}

	/** @internal */
	disconnectedCallback() {
		this.#renderId++;
	}

	/** @internal */
	attributeChangedCallback() {
		if (this.isConnected) {
			void this.#render();
		}
	}

	async #render() {
		const language = this.getAttribute('language') ?? 'html';
		if (this.dataset.highlighted === language) {
			return;
		}
		const code = this.querySelector('pre > code');
		if (!code) {
			return;
		}
		const renderId = ++this.#renderId;
		const source = code.textContent ?? '';
		const highlighted = await highlightCodeAsync(source, language);
		if (renderId !== this.#renderId || !this.isConnected) {
			return;
		}
		if (highlighted === undefined) {
			code.textContent = source;
		} else {
			const doc = new DOMParser().parseFromString(highlighted, 'text/html');
			code.replaceChildren(...doc.body.childNodes);
		}
		this.dataset.highlighted = language;
	}
}
