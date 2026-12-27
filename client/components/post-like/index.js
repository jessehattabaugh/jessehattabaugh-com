/** Optimistic inline like toggle button with serialized requests and a sparkle burst animation. */

/**
 * Parse an HTML fragment string without external dependencies.
 * @param {string} markup
 * @returns {Document}
 */
function parseHTML(markup) {
	const ctor = /** @type {typeof Document & { parseHTMLUnsafe?: (html: string) => Document }} */ (Document);
	return typeof ctor.parseHTMLUnsafe === 'function'
		? ctor.parseHTMLUnsafe(markup)
		: new DOMParser().parseFromString(markup, 'text/html');
}

/**
 * Enhances a post like toggle form with optimistic inline updates and a sparkle animation.
 * Falls back to native form submission when JavaScript is unavailable or a fragment request fails.
 * @fires {CustomEvent<{ liked: boolean, count: number }>} post-like-change - Dispatched after the reflected like state or count changes.
 * @markup data-like-form - Child form targeting the like endpoint.
 * @markup data-like-button - Submit button reflecting pressed state.
 * @markup data-like-count - Element displaying the post's like total.
 * @markup data-action-tooltip - Hover/focus pill showing "Like" or "Unlike".
 * @markup data-sparkle - Attribute applied briefly to trigger the CSS burst animation on like.
 * @cssprop --post-like-color - Active and hover color for the heart icon and count.
 * @cssprop --post-like-subtle - Hover background tint behind the heart icon.
 * @cssprop --post-like-ring - Ring burst animation color when liking a post.
 * @cssprop --post-like-muted - Default idle color for the heart icon and count.
 * @cssprop --post-like-tooltip-bg - Background color of the hover/focus tooltip pill.
 * @cssprop --post-like-tooltip-color - Text color of the hover/focus tooltip pill.
 */
export class PostLike extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#inFlight = false;
	/** @type {boolean | null} */
	#queuedLiked = null;
	#sparkleTimer = 0;

	/** @internal */
	connectedCallback() {
		const form = this.querySelector('form[data-like-form]');
		if (!(form instanceof HTMLFormElement) || !('fetch' in window) || !('FormData' in window)) { return; }
		this.#connection?.abort();
		this.#inFlight = false;
		this.#queuedLiked = null;
		const { signal } = (this.#connection = new AbortController());

		form.addEventListener('submit', (event) => {
			event.preventDefault();
			const button = form.querySelector('button[data-like-button]');
			const likedInput = form.querySelector('input[name="liked"]');
			const countEl = form.querySelector('[data-like-count]');
			const tooltipEl = form.querySelector('[data-action-tooltip]');
			if (!(button instanceof HTMLButtonElement) || !(likedInput instanceof HTMLInputElement)) {
				HTMLFormElement.prototype.submit.call(form);
				return;
			}

			const prevCount = Number.parseInt(countEl?.textContent ?? '0', 10) || 0;
			const nextLiked = likedInput.value === '1';
			const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

			this.#applyState(button, likedInput, countEl, tooltipEl, nextLiked, nextCount);
			this.#setSparkle(button, nextLiked);
			this.#queuedLiked = nextLiked;
			void this.#drain(form, button, likedInput, countEl, tooltipEl, signal);
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
		this.#inFlight = false;
		this.#queuedLiked = null;
		if (this.#sparkleTimer) {
			window.clearTimeout(this.#sparkleTimer);
			this.#sparkleTimer = 0;
		}
	}

	/**
	 * Send queued like mutations one at a time, coalescing rapid toggles to the latest intent
	 * so an earlier in-flight write can never race ahead of a later one.
	 * @param {HTMLFormElement} form
	 * @param {HTMLButtonElement} button
	 * @param {HTMLInputElement} likedInput
	 * @param {Element | null} countEl
	 * @param {Element | null} tooltipEl
	 * @param {AbortSignal} signal
	 */
	async #drain(form, button, likedInput, countEl, tooltipEl, signal) {
		if (this.#inFlight || this.#queuedLiked === null || signal.aborted || !this.isConnected) { return; }
		this.#inFlight = true;
		const targetLiked = this.#queuedLiked;
		this.#queuedLiked = null;
		let shouldContinue = false;
		try {
			const body = new FormData(form);
			body.set('liked', targetLiked ? '1' : '0');
			const action = form.getAttribute('action') ?? location.href;
			const response = await fetch(action, {
				method: 'POST',
				body,
				headers: { 'X-Fragment': 'true', Accept: 'text/html' },
				signal,
			});
			if (signal.aborted || !this.isConnected) { return; }
			if (response.redirected) {
				location.assign(response.url);
				return;
			}
			if (!response.ok || !response.headers.get('Content-Type')?.includes('text/html')) {
				throw new Error('Like request failed');
			}
			const parsed = parseHTML(await response.text());
			if (signal.aborted || !this.isConnected) { return; }
			const nextButton = parsed.querySelector('button[data-like-button]');
			const nextInput = parsed.querySelector('input[name="liked"]');
			const nextCountEl = parsed.querySelector('[data-like-count]');
			if (!(nextButton instanceof HTMLButtonElement) || !(nextInput instanceof HTMLInputElement)) {
				throw new Error('Unexpected like response');
			}
			const confirmedLiked = nextButton.getAttribute('aria-pressed') === 'true';
			const confirmedCount = Number.parseInt(nextCountEl?.textContent ?? '0', 10) || 0;
			if (this.#queuedLiked === confirmedLiked) {
				this.#queuedLiked = null;
			}
			if (this.#queuedLiked === null) {
				this.#applyState(button, likedInput, countEl, tooltipEl, confirmedLiked, confirmedCount);
			} else {
				shouldContinue = true;
			}
		} catch {
			if (!signal.aborted && this.isConnected) {
				const fallbackLiked = this.#queuedLiked ?? targetLiked;
				this.#queuedLiked = null;
				this.#setSparkle(button, false);
				likedInput.value = fallbackLiked ? '1' : '0';
				HTMLFormElement.prototype.submit.call(form);
			}
		} finally {
			this.#inFlight = false;
			if (shouldContinue && !signal.aborted && this.isConnected) {
				void this.#drain(form, button, likedInput, countEl, tooltipEl, signal);
			}
		}
	}

	/**
	 * @param {HTMLButtonElement} button
	 * @param {HTMLInputElement} likedInput
	 * @param {Element | null} countEl
	 * @param {Element | null} tooltipEl
	 * @param {boolean} liked
	 * @param {number} count
	 */
	#applyState(button, likedInput, countEl, tooltipEl, liked, count) {
		button.setAttribute('aria-pressed', liked ? 'true' : 'false');
		likedInput.value = liked ? '0' : '1';
		if (countEl) { countEl.textContent = String(count); }
		if (tooltipEl) { tooltipEl.textContent = liked ? 'Unlike' : 'Like'; }
		this.dispatchEvent(new CustomEvent('post-like-change', {
			detail: { liked, count },
			bubbles: true,
			composed: true,
		}));
	}

	/** @param {HTMLButtonElement} button @param {boolean} active */
	#setSparkle(button, active) {
		if (this.#sparkleTimer) {
			window.clearTimeout(this.#sparkleTimer);
			this.#sparkleTimer = 0;
		}
		button.removeAttribute('data-sparkle');
		if (!active) { return; }
		void button.offsetWidth;
		button.setAttribute('data-sparkle', '');
		this.#sparkleTimer = window.setTimeout(() => {
			button.removeAttribute('data-sparkle');
			this.#sparkleTimer = 0;
		}, 650);
	}
}

if (!customElements.get('post-like')) {
	customElements.define('post-like', PostLike);
}
