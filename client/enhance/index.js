/** Optional navigation acceleration. The markup owns URLs, methods and targets. */
import './install.js';

/** Load custom-element definitions only when matching markup is in the document. */
function upgradeElements() {
	if (document.querySelector('rpg-actor')) {
		import('../components/rpg-actor/index.js').catch((error) => { console.error('RPG Actor unavailable', error); });
	}
	if (document.querySelector('web-counter')) {
		import('../components/web-counter/index.js').catch((error) => { console.error('Web Counter unavailable', error); });
	}
	if (document.querySelector('site-account, account-settings, email-sign-in')) {
		import('./auth.js').catch((error) => { console.error('Account enhancement unavailable', error); });
	}
	// Showcase pages install their event listener before registering the element.
	// Other pages only need the portable registration entry for installation help.
	if (document.getElementById('demo-panel')) {
		import('../components/disclosure-panel/docs/demo.js').catch((error) => { console.error('Disclosure panel demo unavailable', error); });
	} else if (document.querySelector('disclosure-panel')) {
		import('../components/disclosure-panel/index.js').catch((error) => { console.error('Disclosure panel unavailable', error); });
	}
	// Server-rendered examples already have their syntax colors.
	if (document.querySelector('code-block:not([data-highlighted])')) {
		import('../components/code-block/index.js').catch((error) => { console.error('Syntax highlighting unavailable', error); });
	}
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
		const url = new URL(form ? control.getAttribute('action') ?? '' : control.getAttribute('href') ?? '', location.href);
		const method = form ? (control.getAttribute('method') ?? 'get').toUpperCase() : 'GET';
		if (method === 'GET' && body) {
			for (const [name, value] of body) { url.searchParams.set(name, String(value)); }
		}
		const response = await fetch(url, {
			method, body: method === 'GET' ? undefined : body,
			headers: { 'X-Fragment': 'true', Accept: 'text/html' },
		});
		if (response.redirected) { location.assign(response.url); return; }
		if (!response.headers.get('Content-Type')?.includes('text/html')) { throw new Error('Expected HTML'); }
		const markup = await response.text();
		// Unformatted infrastructure errors use native navigation. Server-rendered
		// fragments (including validation/conflict/unavailable responses) stay visible.
		if (/<!doctype|<html[\s>]/i.test(markup)) { throw new Error('Expected a fragment'); }
		await document.startViewTransition(() => {
			target.innerHTML = markup;
		}).finished;
		if (method === 'GET') { history.pushState(null, '', url); }
		document.dispatchEvent(new Event('fragment-loaded'));
		const heading = target.querySelector('h1');
		if (heading instanceof HTMLElement) {
			heading.tabIndex = -1;
			heading.focus();
		}
	}

	document.addEventListener('submit', async (event) => {
		const form = event.target;
		if (!(form instanceof HTMLFormElement) || !form.hasAttribute('data-target') || form.hasAttribute('data-no-enhance')) { return; }
		event.preventDefault();
		try {
			await follow(form, new FormData(form, event.submitter));
		} catch {
			// submit() has no submitter. Retain its named action without re-entering
			// this enhancement's submit handler through requestSubmit().
			const {submitter} = event;
			if (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) {
				if (submitter.name) {
					const action = document.createElement('input');
					action.type = 'hidden';
					action.name = submitter.name;
					action.value = submitter.value;
					form.append(action);
				}
			}
			HTMLFormElement.prototype.submit.call(form);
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
