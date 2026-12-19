/** Shared fragment fetch-and-swap enhancement with cancellation and View Transitions. */

/** @type {WeakMap<Element, AbortController>} */
const inflight = new WeakMap();

/** @typedef {Element & { setHTMLUnsafe?: (html: string) => void }} DeclarativeElement */
/** @typedef {typeof Document & { parseHTMLUnsafe?: (html: string) => Document }} DeclarativeDocument */

/**
 * Replace an element's markup while preserving Declarative Shadow DOM templates.
 * Falls back to `innerHTML` on browsers without `setHTMLUnsafe`.
 * @param {Element} target
 * @param {string} markup
 */
export function setHTML(target, markup) {
	const element = /** @type {DeclarativeElement} */ (target);
	if (typeof element.setHTMLUnsafe === 'function') {
		element.setHTMLUnsafe(markup);
		return;
	}
	target.innerHTML = markup;
}

/**
 * Parse an HTML string while preserving Declarative Shadow DOM templates.
 * Falls back to `DOMParser.parseFromString` on browsers without `Document.parseHTMLUnsafe`.
 * @param {string} markup
 * @returns {Document}
 */
export function parseHTML(markup) {
	const ctor = /** @type {DeclarativeDocument} */ (Document);
	if (typeof ctor.parseHTMLUnsafe === 'function') {
		return ctor.parseHTMLUnsafe(markup);
	}
	return new DOMParser().parseFromString(markup, 'text/html');
}

/**
 * @typedef {object} SwapFragmentOptions
 * @property {Element} target
 * @property {string} [method]
 * @property {FormData} [body]
 * @property {AbortSignal} [signal]
 * @property {boolean} [requireOk]
 * @property {boolean} [allowRedirect]
 * @property {boolean} [pushState]
 * @property {boolean} [focusHeading]
 * @property {() => boolean} [canSwap]
 * @property {() => void} [onAfterSwap]
 */

/**
 * Fetch an HTML fragment and swap it into a target element inside a View Transition.
 * Cancels any prior in-flight swap targeting the same element.
 * Returns false if the request was superseded or aborted before swapping.
 * @param {string | URL} url
 * @param {SwapFragmentOptions} options
 * @returns {Promise<boolean>}
 */
export async function swapFragment(url, options) {
	const {
		target,
		method: rawMethod = 'GET',
		body,
		signal,
		requireOk = false,
		allowRedirect = true,
		focusHeading = false,
		canSwap,
		onAfterSwap,
	} = options;
	const method = rawMethod.toUpperCase();
	const shouldPush = options.pushState ?? method === 'GET';
	const requestUrl = new URL(url, location.href);
	if (method === 'GET' && body) {
		requestUrl.search = '';
		for (const [name, value] of body) {
			requestUrl.searchParams.append(name, String(value));
		}
	}

	inflight.get(target)?.abort();
	const controller = new AbortController();
	inflight.set(target, controller);
	const onExternalAbort = () => {
		controller.abort(signal?.reason);
	};
	if (signal) {
		if (signal.aborted) {
			controller.abort(signal.reason);
			if (inflight.get(target) === controller) { inflight.delete(target); }
			return false;
		}
		signal.addEventListener('abort', onExternalAbort, { once: true });
	}

	try {
		const response = await fetch(requestUrl, {
			method,
			body: method === 'GET' ? undefined : body,
			headers: { 'X-Fragment': 'true', Accept: 'text/html' },
			signal: controller.signal,
		});
		if (controller.signal.aborted) { return false; }
		if (response.redirected) {
			if (!allowRedirect) { throw new Error('Unexpected fragment redirect'); }
			location.assign(response.url);
			return true;
		}
		if (requireOk && !response.ok) { throw new Error('Fragment request failed'); }
		if (!response.headers.get('Content-Type')?.includes('text/html')) { throw new Error('Expected HTML'); }
		const markup = await response.text();
		if (controller.signal.aborted) { return false; }
		// Unformatted infrastructure errors use native navigation. Server-rendered
		// fragments (including validation/conflict/unavailable responses) stay visible.
		if (/<!doctype|<html[\s>]/i.test(markup)) { throw new Error('Expected a fragment'); }
		let swapped = false;
		const applySwap = () => {
			if (controller.signal.aborted || (canSwap && !canSwap())) { return; }
			if (signal) { signal.removeEventListener('abort', onExternalAbort); }
			setHTML(target, markup);
			if (shouldPush) { history.pushState(null, '', requestUrl); }
			document.dispatchEvent(new Event('fragment-loaded'));
			swapped = true;
		};
		if ('startViewTransition' in document && typeof document.startViewTransition === 'function') {
			const transition = document.startViewTransition(applySwap);
			// Await updateCallbackDone so an aborted transition animation after a successful
			// DOM swap never rejects and triggers a duplicate native form submission.
			await transition.updateCallbackDone;
		} else {
			applySwap();
		}
		if (!swapped || controller.signal.aborted) { return false; }
		if (focusHeading) {
			const heading = target.querySelector('h1');
			if (heading instanceof HTMLElement) {
				heading.tabIndex = -1;
				heading.focus();
			}
		}
		onAfterSwap?.();
		return true;
	} catch (error) {
		if (controller.signal.aborted) { return false; }
		throw error;
	} finally {
		if (signal) { signal.removeEventListener('abort', onExternalAbort); }
		if (inflight.get(target) === controller) { inflight.delete(target); }
	}
}
