import { swapFragment } from './fragments.js';

/** @typedef {typeof PublicKeyCredential & { getClientCapabilities?: () => Promise<Record<string, boolean>>, isConditionalMediationAvailable?: () => Promise<boolean>, signalUnknownCredential?: (options: { rpId: string, credentialId: string }) => Promise<void> }} WebAuthnCapabilities */

/** @param {unknown} error @param {boolean} registering */
function webauthnMessage(error, registering) {
	if (error instanceof DOMException) {
		if (error.name === 'NotAllowedError') {
			return registering
				? 'Passkey creation was canceled. Try again or use email sign-in.'
				: 'Passkey prompt was canceled. Try again or use email sign-in.';
		}
		if (error.name === 'InvalidStateError') {
			return 'A passkey for this device is already registered.';
		}
		if (error.name === 'NotSupportedError') {
			return 'Passkeys are not supported on this device. Use email sign-in instead.';
		}
	}
	return error instanceof Error ? error.message : 'Use email sign-in instead.';
}

/** @returns {Promise<boolean>} */
async function supportsConditionalPasskey() {
	const api = /** @type {WebAuthnCapabilities} */ (PublicKeyCredential);
	try {
		if (typeof api.getClientCapabilities === 'function') {
			const caps = await api.getClientCapabilities();
			return caps.conditionalGet === true;
		}
		if (typeof api.isConditionalMediationAvailable === 'function') {
			return await api.isConditionalMediationAvailable();
		}
	} catch { /* fall back to explicit passkey button */ }
	return false;
}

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

/** @param {string} rpId @param {string} credentialId */
async function signalUnknown(rpId, credentialId) {
	const api = /** @type {WebAuthnCapabilities} */ (PublicKeyCredential);
	if (typeof api.signalUnknownCredential === 'function' && rpId && credentialId) {
		try {
			await api.signalUnknownCredential({ rpId, credentialId });
		} catch { /* best-effort credential sync */ }
	}
}

/** @param {HTMLFormElement} form @param {AbortSignal} signal @param {{ conditional?: boolean }} [mode] */
async function passkey(form, signal, { conditional = false } = {}) {
	const registering = form.dataset.passkey === 'register';
	const [webauthn, response] = await Promise.all([
		import('./webauthn.js'),
		fetch(form.action, { method: form.method, headers: { Accept: 'application/json' }, body: new FormData(form), signal }),
	]);
	if (signal.aborted || !form.isConnected) { return; }
	if (response.redirected) { location.assign(response.url); return; }
	if (!response.ok) {
		if (conditional) { return; }
		throw new Error(await errorMessage(response, 'Could not start the passkey request. Use email sign-in instead.'));
	}
	const { options, challengeId, returnTo } = await response.json();
	if (signal.aborted || !form.isConnected) { return; }
	let credential;
	try {
		credential = registering
			? await navigator.credentials.create({ publicKey: webauthn.parseRegistrationOptions(options), signal })
			: await navigator.credentials.get({
				publicKey: webauthn.parseAuthenticationOptions(options),
				signal,
				...(conditional ? { mediation: 'conditional' } : {}),
			});
	} catch (error) {
		if (signal.aborted || !form.isConnected) { return; }
		if (conditional) { return; }
		if (!registering && await openFallback(form)) { return; }
		throw error;
	}
	if (signal.aborted || !form.isConnected) { return; }
	if (!(credential instanceof window.PublicKeyCredential)) {
		if (conditional) { return; }
		if (!registering && await openFallback(form)) { return; }
		throw new Error('No passkey was selected.');
	}
	const complete = form.getAttribute('data-complete');
	if (!complete) { throw new Error('Missing credential control'); }
	const serialized = registering
		? webauthn.serializeRegistrationCredential(credential)
		: webauthn.serializeAuthenticationCredential(credential);
	const result = await fetch(complete, {
		method: form.method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
		signal,
		body: JSON.stringify({ challengeId, returnTo, credential: serialized }),
	});
	if (signal.aborted || !form.isConnected) { return; }
	if (result.redirected) { location.assign(result.url); return; }
	if (!result.ok || !result.headers.get('Content-Type')?.includes('application/json')) {
		if (!registering && result.status === 404) {
			const encodedId = 'id' in serialized && typeof serialized.id === 'string' ? serialized.id : '';
			const rpId = options && typeof options === 'object' && 'rpId' in options && typeof options.rpId === 'string' ? options.rpId : '';
			await signalUnknown(rpId, encodedId);
		}
		if (!registering && !conditional && (result.status === 404 || result.status === 422) && await openFallback(form)) { return; }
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
	/** @type {AbortController | null} */
	#conditional = null;
	#busy = false;

	/** @internal */
	connectedCallback() {
		if (!('PublicKeyCredential' in window) || !navigator.credentials || !('fetch' in window)) {
			return;
		}
		this.#connection?.abort();
		this.#conditional?.abort();
		const { signal } = (this.#connection = new AbortController());
		for (const form of this.querySelectorAll('form[data-passkey]')) {
			if (form instanceof HTMLFormElement) { form.hidden = false; }
		}
		this.addEventListener('submit', this.#onSubmit, { signal });
		const autofillInput = this.querySelector('input[autocomplete~="webauthn"]');
		if (autofillInput instanceof HTMLInputElement) {
			autofillInput.addEventListener('focus', () => {
				if (!this.#busy && !this.#conditional) { void this.#armConditional(signal); }
			}, { signal });
		}
	}

	/** @internal */
	disconnectedCallback() {
		this.#conditional?.abort();
		this.#conditional = null;
		this.#connection?.abort();
		this.#connection = null;
	}

	/** @param {AbortSignal} signal */
	async #armConditional(signal) {
		const loginForm = this.querySelector('form[data-passkey="login"]');
		const autofillInput = this.querySelector('input[autocomplete~="webauthn"]');
		if (!(loginForm instanceof HTMLFormElement) || !(autofillInput instanceof HTMLInputElement)) { return; }
		if (!(await supportsConditionalPasskey()) || signal.aborted || !this.isConnected || this.#busy) { return; }
		this.#conditional?.abort();
		const conditional = new AbortController();
		this.#conditional = conditional;
		const combined = AbortSignal.any([signal, conditional.signal]);
		try {
			await passkey(loginForm, combined, { conditional: true });
		} catch (error) {
			if (!combined.aborted && this.isConnected) {
				const status = this.querySelector('[data-auth-status]');
				if (status) { status.textContent = webauthnMessage(error, false); }
			}
		} finally {
			if (this.#conditional === conditional) { this.#conditional = null; }
		}
	}

	/** @param {SubmitEvent} event */
	#onSubmit = async (event) => {
		const form = event.target;
		if (!(form instanceof HTMLFormElement) || !form.hasAttribute('data-passkey')) { return; }
		event.preventDefault();
		const signal = this.#connection?.signal;
		if (this.#busy || !signal) { return; }
		this.#busy = true;
		this.#conditional?.abort();
		this.#conditional = null;
		const registering = form.dataset.passkey === 'register';
		const submit = event.submitter instanceof HTMLButtonElement || event.submitter instanceof HTMLInputElement
			? event.submitter
			: form.querySelector('button[type="submit"], button:not([type])');
		if (submit instanceof HTMLButtonElement || submit instanceof HTMLInputElement) { submit.disabled = true; }
		try {
			await passkey(form, signal);
		} catch (error) {
			if (!signal.aborted && this.isConnected) {
				const status = this.querySelector('[data-auth-status]');
				if (status) { status.textContent = webauthnMessage(error, registering); }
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
