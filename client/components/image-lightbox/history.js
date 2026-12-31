/** URL hash matching and browser history state for `<image-lightbox>`. */

/**
 * Resolve the item ID used in the URL hash for Back-button dismissal.
 * @param {HTMLAnchorElement} trigger
 * @returns {string}
 */
export function triggerItemId(trigger) {
	const item = trigger.closest('[data-lightbox-item]');
	if (item?.id) { return item.id; }
	const fromAttr = item?.getAttribute('data-lightbox-item');
	if (fromAttr) { return fromAttr; }
	return trigger.hash.startsWith('#') ? trigger.hash.slice(1) : '';
}

/**
 * Locate a lightbox trigger inside `scope` matching a URL hash.
 * Only elements that themselves carry `data-lightbox-item` match so container hashes
 * (such as `#post-...`) never open or reopen the lightbox.
 * @param {ParentNode} scope
 * @param {string} hash
 * @returns {HTMLAnchorElement | null}
 */
export function findTriggerForHash(scope, hash) {
	if (!hash || hash === '#') { return null; }
	let id = hash.slice(1);
	try {
		id = decodeURIComponent(id);
	} catch {
		return null;
	}
	if (!id) { return null; }
	const item = scope.querySelector(`[data-lightbox-item="${CSS.escape(id)}"]`);
	if (item) {
		const trigger = item.querySelector('a[data-lightbox-trigger]');
		return trigger instanceof HTMLAnchorElement ? trigger : null;
	}
	const byId = document.getElementById(id);
	if (byId && byId.hasAttribute('data-lightbox-item') && scope.contains(byId)) {
		const trigger = byId.querySelector('a[data-lightbox-trigger]');
		return trigger instanceof HTMLAnchorElement ? trigger : null;
	}
	return null;
}

/**
 * Coordinate the lightbox URL fragment across carousel steps and whether dismissal
 * should unwind history back to the entry before the lightbox opened.
 * @param {ParentNode} scope
 */
export function createLightboxHistory(scope) {
	let sessionSeq = 0;
	let activeSession = '';
	let sessionDepth = 0;
	/** @type {Set<string>} */
	const knownSessions = new Set();

	const currentTrigger = () => {
		return findTriggerForHash(scope, location.hash);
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
			} else if (history.state?.lightbox || currentTrigger()) {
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
	 * @param {(trigger: HTMLAnchorElement | null) => void} onChange
	 * @param {AbortSignal} signal
	 */
	const observe = (onChange, signal) => {
		window.addEventListener('popstate', () => {
			const trigger = currentTrigger();
			const { state } = history;
			if (
				trigger
				&& state?.lightbox === triggerItemId(trigger)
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
			onChange(trigger);
		}, { signal });
	};

	const reset = () => {
		activeSession = '';
		sessionDepth = 0;
		knownSessions.clear();
	};

	return { currentTrigger, push, dismiss, observe, reset };
}
