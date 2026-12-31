/** URL hash matching and browser history state for `<image-thumbnail lightbox>`. */

/**
 * Resolve the item ID used in the URL hash for Back-button dismissal.
 * @param {HTMLElement} thumbnail
 * @returns {string}
 */
export function thumbnailItemId(thumbnail) {
	const item = thumbnail.querySelector('[data-lightbox-item]');
	if (item?.id) { return item.id; }
	const fromAttr = item?.getAttribute('data-lightbox-item');
	if (fromAttr) { return fromAttr; }
	if (thumbnail.id) { return thumbnail.id; }
	const trigger = thumbnail.querySelector('a[data-lightbox-trigger]');
	return trigger instanceof HTMLAnchorElement && trigger.hash.startsWith('#') ? trigger.hash.slice(1) : '';
}

/**
 * Locate an `<image-thumbnail lightbox>` matching a URL hash.
 * Only elements that themselves carry `data-lightbox-item` inside an enabled
 * `image-thumbnail[lightbox]` match so container hashes (such as `#post-...`)
 * never open or reopen the lightbox.
 * @param {string} hash
 * @returns {HTMLElement | null}
 */
export function findThumbnailForHash(hash) {
	if (!hash || hash === '#') { return null; }
	let id = hash.slice(1);
	try {
		id = decodeURIComponent(id);
	} catch {
		return null;
	}
	if (!id) { return null; }
	const item = document.querySelector(`image-thumbnail[lightbox] [data-lightbox-item="${CSS.escape(id)}"]`);
	if (item) {
		const host = item.closest('image-thumbnail[lightbox]');
		return host instanceof HTMLElement ? host : null;
	}
	const byId = document.getElementById(id);
	if (byId && byId.hasAttribute('data-lightbox-item')) {
		const host = byId.closest('image-thumbnail[lightbox]');
		return host instanceof HTMLElement ? host : null;
	}
	return null;
}

/**
 * Coordinate the lightbox URL fragment across carousel steps and whether dismissal
 * should unwind history back to the entry before the lightbox opened.
 */
export function createLightboxHistory() {
	let sessionSeq = 0;
	let activeSession = '';
	let sessionDepth = 0;
	/** @type {Set<string>} */
	const knownSessions = new Set();

	const currentThumbnail = () => {
		return findThumbnailForHash(location.hash);
	};

	/** @param {string} id */
	const push = (id) => {
		if (!id) {
			sessionDepth = 0;
			activeSession = '';
			return;
		}
		try {
			if (sessionDepth > 0 && activeSession) {
				sessionDepth += 1;
				history.pushState({ lightbox: id, session: activeSession, depth: sessionDepth }, '', `#${encodeURIComponent(id)}`);
			} else if (history.state?.lightbox || currentThumbnail()) {
				sessionDepth = 0;
				activeSession = '';
				history.pushState({ lightbox: id }, '', `#${encodeURIComponent(id)}`);
			} else {
				sessionSeq += 1;
				activeSession = `lb-${sessionSeq}`;
				knownSessions.add(activeSession);
				sessionDepth = 1;
				history.pushState({ lightbox: id, session: activeSession, depth: 1 }, '', `#${encodeURIComponent(id)}`);
			}
		} catch {
			sessionDepth = 0;
			activeSession = '';
		}
	};

	/**
	 * Dismiss the active lightbox hash. Returns `true` when history navigation was triggered
	 * (leaving `popstate` to close the dialog) and `false` when the caller must close directly.
	 * @param {string} activeId
	 * @returns {boolean}
	 */
	const dismiss = (activeId) => {
		if (sessionDepth > 0) {
			const steps = sessionDepth;
			sessionDepth = 0;
			if (steps === 1) {
				history.back();
			} else {
				history.go(-steps);
			}
			return true;
		}
		if (activeId && location.hash === `#${encodeURIComponent(activeId)}`) {
			try {
				history.replaceState(null, '', `${location.pathname}${location.search}`);
			} catch {
				// Ignore history restriction errors.
			}
		}
		return false;
	};

	/**
	 * Subscribe to `popstate` changes scoped to `signal`.
	 * @param {(thumbnail: HTMLElement | null) => void} onChange
	 * @param {AbortSignal} signal
	 */
	const observe = (onChange, signal) => {
		window.addEventListener('popstate', () => {
			const thumbnail = currentThumbnail();
			const { state } = history;
			if (
				thumbnail
				&& state?.lightbox === thumbnailItemId(thumbnail)
				&& typeof state.session === 'string'
				&& knownSessions.has(state.session)
				&& typeof state.depth === 'number'
				&& state.depth > 0
			) {
				activeSession = state.session;
				sessionDepth = state.depth;
			} else {
				sessionDepth = 0;
			}
			onChange(thumbnail);
		}, { signal });
	};

	const reset = () => {
		activeSession = '';
		sessionDepth = 0;
		knownSessions.clear();
	};

	return { currentThumbnail, push, dismiss, observe, reset };
}
