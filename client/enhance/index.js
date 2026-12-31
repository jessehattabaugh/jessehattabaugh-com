/** Optional navigation acceleration. The markup owns URLs, methods and targets. */
import { swapFragment } from './fragments.js';

/** Load custom-element definitions only when matching markup is in the document. */
function upgradeElements() {
	if (!customElements.get('app-install') && document.querySelector('app-install')) {
		import('../components/app-install/index.js').catch((error) => { console.error('Install enhancement unavailable', error); });
	}
	if (!customElements.get('web-counter') && document.querySelector('web-counter')) {
		import('../components/web-counter/index.js').catch((error) => { console.error('Web Counter unavailable', error); });
	}
	if (!customElements.get('site-account') && document.querySelector('site-account')) {
		import('../components/site-account/index.js').catch((error) => { console.error('Account menu enhancement unavailable', error); });
	}
	if (!customElements.get('post-card') && document.querySelector('post-card')) {
		import('../components/post-card/index.js').catch((error) => { console.error('Post card enhancement unavailable', error); });
	}
	if (!customElements.get('post-like') && document.querySelector('post-like')) {
		import('../components/post-like/index.js').catch((error) => { console.error('Like button enhancement unavailable', error); });
	}
	if (!customElements.get('post-composer') && document.querySelector('post-composer')) {
		import('../components/post-composer/index.js').catch((error) => { console.error('Composer enhancement unavailable', error); });
	}
	if (!customElements.get('compose-dialog') && document.querySelector('compose-dialog')) {
		import('../components/compose-dialog/index.js').catch((error) => { console.error('Compose dialog enhancement unavailable', error); });
	}
	if (!customElements.get('geo-location') && document.querySelector('geo-location')) {
		import('../components/geo-location/index.js').catch((error) => { console.error('Geo location enhancement unavailable', error); });
	}
	if (!customElements.get('image-carousel') && document.querySelector('image-carousel')) {
		import('../components/image-carousel/index.js').catch((error) => { console.error('Image carousel enhancement unavailable', error); });
	}
	if (!customElements.get('image-thumbnail') && document.querySelector('image-thumbnail')) {
		import('../components/image-thumbnail/index.js').catch((error) => { console.error('Image thumbnail enhancement unavailable', error); });
	}
	if (!customElements.get('relative-time') && document.querySelector('relative-time')) {
		import('../components/relative-time/index.js').catch((error) => { console.error('Relative time enhancement unavailable', error); });
	}
	if ((!customElements.get('account-settings') || !customElements.get('email-sign-in') || !customElements.get('email-code-input'))
		&& document.querySelector('account-settings, email-sign-in, email-code-input')) {
		import('./auth.js').catch((error) => { console.error('Account enhancement unavailable', error); });
	}
	if (!customElements.get('push-subscription') && document.querySelector('push-subscription')) {
		import('../components/push-subscription/index.js').catch((error) => { console.error('Push notification enhancement unavailable', error); });
	}
	// Server-rendered examples already have their syntax colors.
	if (!customElements.get('code-block') && document.querySelector('code-block:not([data-highlighted])')) {
		import('../components/code-block/index.js').catch((error) => { console.error('Syntax highlighting unavailable', error); });
	}
}

/** @param {MouseEvent} event */
function activatedLink(event) {
	if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) { return null; }
	const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
	return link instanceof HTMLAnchorElement && !link.target && !link.hasAttribute('download') ? link : null;
}

// Load before `load` settles so early beforeinstallprompt events are never missed.
const { appScope } = document.body.dataset;
if (appScope) {
	const app = await import('../components/app-install/index.js').catch((error) => { console.error('Install enhancement unavailable', error); });
	// Let the browser dispatch the original link to another installed app or tab.
	// This must precede fragment handling and work without View Transitions.
	document.addEventListener('click', (event) => {
		if (!app?.isStandalone()) { return; }
		const link = activatedLink(event);
		if (!link || link.protocol !== location.protocol || link.origin !== location.origin) { return; }
		if (link.pathname.startsWith(appScope) || link.pathname === appScope.slice(0, -1)) { return; }
		link.target = '_blank';
		link.relList.add('noopener');
		// A running app can be moved back into a regular browser tab.
		setTimeout(() => { link.removeAttribute('target'); }, 0);
	});
}
upgradeElements();
document.addEventListener('fragment-loaded', upgradeElements);

let launchingJessages = false;
document.addEventListener('click', (event) => {
	const link = activatedLink(event);
	if (!link?.closest('[data-jessages-launcher]')) { return; }
	launchingJessages = true;
	try {
		sessionStorage.setItem('jessages-launch', String(Date.now()));
	} catch {
		// Ignore storage access errors in restricted browsing contexts.
	}
});
window.addEventListener('pageswap', (event) => {
	const swap = /** @type {Event & { viewTransition?: { types?: { add(type: string): void } } | null }} */ (event);
	if (launchingJessages && swap.viewTransition) {
		swap.viewTransition.types?.add('jessages-launch');
	}
});
window.addEventListener('pageshow', () => {
	launchingJessages = false;
});

if ('startViewTransition' in document && 'fetch' in window && 'FormData' in window) {
	/** @param {HTMLFormElement | HTMLAnchorElement} control @param {FormData} [body] */
	async function follow(control, body) {
		const selector = control.getAttribute('data-target');
		if (!selector) { throw new Error('Missing fragment target'); }
		const target = document.querySelector(selector);
		if (!target) { throw new Error('Fragment target missing'); }
		const form = control instanceof HTMLFormElement;
		const url = form ? control.getAttribute('action') ?? '' : control.getAttribute('href') ?? '';
		const method = form ? (control.getAttribute('method') ?? 'get').toUpperCase() : 'GET';
		await swapFragment(url, { target, method, body, focusHeading: true });
	}

	document.addEventListener('submit', async (event) => {
		if (event.defaultPrevented) { return; }
		const form = event.target;
		if (!(form instanceof HTMLFormElement) || !form.hasAttribute('data-target') || form.hasAttribute('data-no-enhance')) { return; }
		event.preventDefault();
		try {
			await follow(form, new FormData(form, event.submitter));
		} catch {
			// submit() has no submitter. Retain its named action without re-entering
			// this enhancement's submit handler through requestSubmit().
			const {submitter} = event;
			/** @type {HTMLInputElement | null} */
			let injected = null;
			if (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) {
				if (submitter.name) {
					const action = document.createElement('input');
					action.type = 'hidden';
					action.name = submitter.name;
					action.value = submitter.value;
					form.append(action);
					injected = action;
				}
			}
			try {
				HTMLFormElement.prototype.submit.call(form);
			} finally {
				injected?.remove();
			}
		}
	});

	document.addEventListener('click', async (event) => {
		const link = activatedLink(event);
		if (!link?.hasAttribute('data-target')) { return; }
		event.preventDefault();
		try { await follow(link); } catch { location.assign(link.href); }
	});

	let renderedURL = new URL(location.href);
	const rememberURL = () => { renderedURL = new URL(location.href); };
	document.addEventListener('fragment-loaded', rememberURL);
	window.addEventListener('hashchange', rememberURL);
	window.addEventListener('popstate', () => {
		const destination = new URL(location.href);
		// Native fragment links and history state overlays share the current document and its live state.
		if (destination.pathname === renderedURL.pathname && destination.search === renderedURL.search) {
			renderedURL = destination;
			return;
		}
		// Restore the server representation when traversing enhanced responses.
		location.reload();
	});
}
