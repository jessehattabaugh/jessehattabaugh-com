import { swapFragment } from './fragments.js';

/** @param {Response} response @param {string} fallbackMessage */
async function errorMessage(response, fallbackMessage) {
	if (response.headers.get('Content-Type')?.includes('application/json')) {
		try {
			const data = await response.json();
			if (data && typeof data === 'object' && typeof data.error === 'string' && data.error) {
				return data.error;
			}
		} catch { /* fall back to default message */ }
	}
	return fallbackMessage;
}

/** @param {HTMLFormElement} form */
async function openFallback(form) {
	const fallback = form.getAttribute('data-fallback');
	if (!fallback) { return false; }
	const target = document.querySelector('#main');
	if (target && 'startViewTransition' in document) {
		try {
			await swapFragment(fallback, { target, pushState: true, focusHeading: true });
			return true;
		} catch { /* fall back to native navigation */ }
	}
	location.assign(fallback);
	return true;
}

/** @param {HTMLFormElement} form @param {AbortSignal} signal */
async function passkey(form, signal) {
	const registering = form.dataset.passkey === 'register';
	const [webauthn, response] = await Promise.all([
		import('./webauthn.js'),
		fetch(form.action, { method: form.method, headers: { Accept: 'application/json' }, body: new FormData(form), signal }),
	]);
	if (signal.aborted || !form.isConnected) { return; }
	if (response.redirected) { location.assign(response.url); return; }
	if (!response.ok) { throw new Error(await errorMessage(response, 'Could not start the passkey request. Use email sign-in instead.')); }
	const { options, challengeId, returnTo } = await response.json();
	if (signal.aborted || !form.isConnected) { return; }
	let credential;
	try {
		credential = registering
			? await navigator.credentials.create({ publicKey: webauthn.parseRegistrationOptions(options) })
			: await navigator.credentials.get({ publicKey: webauthn.parseAuthenticationOptions(options) });
	} catch (error) {
		if (signal.aborted || !form.isConnected) { return; }
		if (!registering && await openFallback(form)) { return; }
		throw error;
	}
	if (signal.aborted || !form.isConnected) { return; }
	if (!(credential instanceof window.PublicKeyCredential)) {
		if (!registering && await openFallback(form)) { return; }
		throw new Error('No passkey was selected.');
	}
	const complete = form.getAttribute('data-complete');
	if (!complete) { throw new Error('Missing credential control'); }
	const result = await fetch(complete, {
		method: form.method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
		signal,
		body: JSON.stringify({
			challengeId, returnTo,
			credential: registering
				? webauthn.serializeRegistrationCredential(credential)
				: webauthn.serializeAuthenticationCredential(credential),
		}),
	});
	if (signal.aborted || !form.isConnected) { return; }
	if (result.redirected) { location.assign(result.url); return; }
	if (!result.ok || !result.headers.get('Content-Type')?.includes('application/json')) {
		if (!registering && result.status === 422 && await openFallback(form)) { return; }
		throw new Error(await errorMessage(result, 'The passkey request failed. Try again or use email sign-in.'));
	}
	const data = await result.json();
	if (signal.aborted || !form.isConnected) { return; }
	location.assign(data.location);
}


/** Shared passkey enhancement for the site account elements. */
export class AccountControl extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#busy = false;

	/** @internal */
	connectedCallback() {
		if (!('PublicKeyCredential' in window) || !navigator.credentials || !('fetch' in window)) {
			return;
		}
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		for (const form of this.querySelectorAll('form[data-passkey]')) {
			if (form instanceof HTMLFormElement) { form.hidden = false; }
		}
		this.addEventListener('submit', this.#onSubmit, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}

	/** @param {SubmitEvent} event */
	#onSubmit = async (event) => {
		const form = event.target;
		if (!(form instanceof HTMLFormElement) || !form.hasAttribute('data-passkey')) { return; }
		event.preventDefault();
		const signal = this.#connection?.signal;
		if (this.#busy || !signal) { return; }
		this.#busy = true;
		const submit = event.submitter instanceof HTMLButtonElement || event.submitter instanceof HTMLInputElement
			? event.submitter
			: form.querySelector('button[type="submit"], button:not([type])');
		if (submit instanceof HTMLButtonElement || submit instanceof HTMLInputElement) { submit.disabled = true; }
		try {
			await passkey(form, signal);
		} catch (error) {
			if (!signal.aborted && this.isConnected) {
				const status = this.querySelector('[data-auth-status]');
				if (status) { status.textContent = error instanceof Error ? error.message : 'Use email sign-in instead.'; }
			}
		} finally {
			this.#busy = false;
			if (!signal.aborted && this.isConnected && (submit instanceof HTMLButtonElement || submit instanceof HTMLInputElement)) {
				submit.disabled = false;
			}
		}
	};
}
/** Hosts the site account navigation and its signed-in or signed-out links. */
class SiteAccount extends AccountControl {}

/**
 * Hosts account and sign-out controls. Reveals passkey registration when the browser supports it.
 * @markup data-passkey - Mark the registration form with register.
 * @markup data-complete - Server-supplied completion URL on the passkey form.
 * @markup data-auth-status - Status element that announces passkey errors. Email remains available.
 */
class AccountSettings extends AccountControl {}

/**
 * Hosts the email sign-in link or form. Reveals optional passkey sign-in when supported.
 * @markup data-passkey - Mark the sign-in form with login or register.
 * @markup data-complete - Server-supplied completion URL on the passkey form.
 * @markup data-fallback - Optional URL to open when no valid passkey is found.
 * @markup data-auth-status - Status element that announces passkey errors. Email remains available.
 */
class EmailSignIn extends AccountControl {}

if (!customElements.get('site-account')) { customElements.define('site-account', SiteAccount); }
if (!customElements.get('account-settings')) { customElements.define('account-settings', AccountSettings); }
if (!customElements.get('email-sign-in')) { customElements.define('email-sign-in', EmailSignIn); }
