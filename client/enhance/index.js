/** Optional navigation acceleration. The markup owns URLs, methods and targets. */
import { swapFragment } from './fragments.js';

/** Load custom-element definitions only when matching markup is in the document. */
function upgradeElements() {
	if (!customElements.get('app-install') && document.querySelector('app-install')) {
		import('./install.js').catch((error) => { console.error('Install enhancement unavailable', error); });
	}
	if (!customElements.get('web-counter') && document.querySelector('web-counter')) {
		import('../components/web-counter/index.js').catch((error) => { console.error('Web Counter unavailable', error); });
	}
	if ((!customElements.get('site-account') || !customElements.get('account-settings') || !customElements.get('email-sign-in'))
		&& document.querySelector('site-account, account-settings, email-sign-in')) {
		import('./auth.js').catch((error) => { console.error('Account enhancement unavailable', error); });
	}
	if (!customElements.get('push-subscription') && document.querySelector('push-subscription')) {
		import('./push.js').catch((error) => { console.error('Push notification enhancement unavailable', error); });
	}
	// Server-rendered examples already have their syntax colors.
	if (!customElements.get('code-block') && document.querySelector('code-block:not([data-highlighted])')) {
		import('../components/code-block/index.js').catch((error) => { console.error('Syntax highlighting unavailable', error); });
	}
}

// Load install prompt handling before `load` settles on app pages so early
// `beforeinstallprompt` events are never missed, while non-app pages skip it.
if (document.querySelector('app-install')) {
	await import('./install.js').catch((error) => { console.error('Install enhancement unavailable', error); });
}
upgradeElements();
document.addEventListener('fragment-loaded', upgradeElements);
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
		if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) { return; }
		const link = event.target instanceof Element ? event.target.closest('a[data-target]') : null;
		if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute('download')) { return; }
		event.preventDefault();
		try { await follow(link); } catch { location.assign(link.href); }
	});

	let renderedURL = new URL(location.href);
	const rememberURL = () => { renderedURL = new URL(location.href); };
	document.addEventListener('fragment-loaded', rememberURL);
	window.addEventListener('hashchange', rememberURL);
	window.addEventListener('popstate', () => {
		const destination = new URL(location.href);
		// Native fragment links share the current document and its live state.
		if (destination.pathname === renderedURL.pathname && destination.search === renderedURL.search && destination.href !== renderedURL.href) {
			renderedURL = destination;
			return;
		}
		// Restore the server representation when traversing enhanced responses.
		location.reload();
	});
}
