import sheet from './styles.css' with { type: 'css' };

/**
 * Renders a supplied page view count on rolling digits inside a shadow root.
 * @attr {string} value - A decimal nonnegative safe integer. Starts blank until a valid count is supplied. Invalid updates preserve the displayed count.
 * @attr {string} [leading-zeros=1] - Number of zero wheels before the count, from 0 through 16. An absent or invalid setting uses one.
 * @slot label - Optional visible caption. Defaults to Page views.
 * @cssprop --web-counter-surface - Wheel surface background color (falls back to host `--color-surface` or a tint of `Canvas`).
 * @cssprop --web-counter-ink - Digit text color (falls back to host `--color-text` or `currentColor`).
 * @cssprop --web-counter-accent - Accent color used to tint and underline the ones wheel (falls back to host `--color-accent` or `AccentColor`).
 * @cssprop --web-counter-ones-surface - Ones wheel background color (defaults to a subtle blend of `--web-counter-accent` and `--web-counter-surface`).
 * @cssprop --web-counter-border - Outer border color of the reel housing (falls back to host `--color-border-strong`, `--color-border`, or a tint of `currentColor`).
 * @cssprop --web-counter-divider - Vertical divider background visible between digit wheels (falls back to host `--color-border` or a tint of `currentColor`).
 * @cssprop --web-counter-radius - Corner radius of the reel housing (falls back to a clamped fraction of host `--radius`).
 * @cssprop --web-counter-font - Font family for digits (falls back to host `--font-mono` or `ui-monospace, monospace`).
 * @cssprop --web-counter-size - Font size for digits.
 */
export class WebCounter extends HTMLElement {
	/** @internal */
	static observedAttributes = ['value', 'leading-zeros'];
	/** @type {HTMLOutputElement} */
	#output;

	constructor() {
		super();
		const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
		/** @internal */
		root.adoptedStyleSheets = [sheet];
		root.querySelector('link')?.remove();
		const renderedOutput = root.querySelector('output');
		if (renderedOutput) {
			this.#output = renderedOutput;
			return;
		}
		this.#output = document.createElement('output');
		this.#output.setAttribute('aria-label', 'Page views');
		const reels = document.createElement('span');
		/** @internal */
		reels.dataset.reels = '';
		reels.setAttribute('aria-hidden', 'true');
		const blank = document.createElement('span');
		/** @internal */
		blank.dataset.empty = '';
		reels.append(blank);
		this.#output.append(reels);
		const label = document.createElement('slot');
		/** @internal */
		label.name = 'label';
		/** @internal */
		label.textContent = 'Page views';
		root.append(this.#output, label);
	}

	/** @internal */
	attributeChangedCallback() {
		this.#update();
	}

	#update() {
		const raw = this.getAttribute('value');
		if (!raw || !/^\d+$/.test(raw)) {
			return;
		}
		const count = Number(raw);
		if (!Number.isSafeInteger(count)) {
			return;
		}

		const formatted = count.toLocaleString('en-US');
		const rawPadding = this.getAttribute('leading-zeros');
		const padding =
			rawPadding !== null && /^\d+$/.test(rawPadding) && Number(rawPadding) <= 16
				? Number(rawPadding)
				: 1;
		const digits = '0'.repeat(padding) + count;
		if (
			this.#output.querySelector('[data-count]')?.textContent === formatted &&
			this.#output.querySelector('[data-reels]')?.childElementCount === digits.length
		) {
			return;
		}
		const text = document.createElement('span');
		text.dataset.count = '';
		text.textContent = formatted;
		const reels = document.createElement('span');
		reels.dataset.reels = '';
		reels.setAttribute('aria-hidden', 'true');
		for (const [index, digit] of [...digits].entries()) {
			const wheel = document.createElement('span');
			wheel.style.setProperty('--digit', digit);
			wheel.style.setProperty('--wheel', String(index));
			reels.append(wheel);
		}
		this.#output.replaceChildren(text, reels);
	}
}

if (!customElements.get('web-counter')) {
	customElements.define('web-counter', WebCounter);
}
