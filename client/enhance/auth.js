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

/**
 * Enhances a 6-field numeric email verification code group with first-field focus,
 * automatic cursor advance while typing, backspace navigation, and multi-digit paste/autofill.
 * @markup data-code-fields - Container holding the six single-digit `input[name="code"]` fields.
 */
export class EmailCodeInput extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const inputs = this.#inputs();
		if (!inputs.length) { return; }
		for (const input of inputs) {
			// Remove maxlength so autocomplete="one-time-code" and programmatic fills are not truncated before input runs.
			input.removeAttribute('maxlength');
		}
		const activeIndex = inputs.findIndex((input) => { return input === document.activeElement; });
		this.#setTabStop(inputs, activeIndex === -1 ? 0 : activeIndex);
		this.addEventListener('focusin', this.#onFocusIn, { signal });
		this.addEventListener('focusout', this.#onFocusOut, { signal });
		this.addEventListener('click', this.#onClick, { signal });
		this.addEventListener('paste', this.#onPaste, { signal });
		this.addEventListener('input', this.#onInput, { signal });
		this.addEventListener('keydown', this.#onKeyDown, { signal });
		this.addEventListener('beforeinput', this.#onBeforeInput, { signal });
		this.closest('form')?.addEventListener('reset', this.#onReset, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}

	/** Focuses the first empty digit field, or the first field when complete.
	 * @param {FocusOptions} [options] */
	focus(options) {
		const inputs = this.#inputs();
		if (!inputs.length) { return; }
		const firstEmpty = this.#firstEmptyIndex(inputs);
		const target = firstEmpty === -1 ? 0 : firstEmpty;
		this.#focusField(inputs, target, { select: Boolean(inputs[target].value), options });
	}

	/** @returns {HTMLInputElement[]} */
	#inputs() {
		return Array.from(this.querySelectorAll('input[name="code"]')).filter((element) => {
			return element instanceof HTMLInputElement;
		});
	}

	/** @param {HTMLInputElement[]} inputs @param {number} activeIndex */
	#setTabStop(inputs, activeIndex) {
		for (const [index, input] of inputs.entries()) {
			input.tabIndex = index === activeIndex ? 0 : -1;
		}
	}

	/** @param {HTMLInputElement[]} inputs */
	#firstEmptyIndex(inputs) {
		return inputs.findIndex((input) => { return !input.value; });
	}

	/** @param {HTMLInputElement[]} inputs */
	#clearInvalid(inputs) {
		for (const input of inputs) {
			input.removeAttribute('aria-invalid');
		}
	}

	/** @param {HTMLInputElement[]} inputs @param {number} index @param {{ select?: boolean, options?: FocusOptions }} [config] */
	#focusField(inputs, index, { select = true, options } = {}) {
		const clamped = Math.max(0, Math.min(index, inputs.length - 1));
		this.#setTabStop(inputs, clamped);
		inputs[clamped].focus(options);
		if (select && inputs[clamped].value) {
			inputs[clamped].select();
		}
	}

	/** @param {HTMLInputElement[]} inputs @param {number} startIndex @param {string} digits */
	#applyDigits(inputs, startIndex, digits) {
		if (!digits) { return; }
		const effectiveStart = digits.length >= inputs.length ? 0 : startIndex;
		const chars = Array.from(digits);
		for (let offset = 0; offset < chars.length && effectiveStart + offset < inputs.length; offset += 1) {
			inputs[effectiveStart + offset].value = chars[offset];
		}
		this.#clearInvalid(inputs);
		const nextIndex = Math.min(effectiveStart + chars.length, inputs.length - 1);
		this.#focusField(inputs, nextIndex, { select: Boolean(inputs[nextIndex].value) });
	}

	/** @param {FocusEvent} event */
	#onFocusIn = (event) => {
		const inputs = this.#inputs();
		const index = event.target instanceof HTMLInputElement ? inputs.indexOf(event.target) : -1;
		if (index === -1) { return; }
		const firstEmpty = this.#firstEmptyIndex(inputs);
		if (firstEmpty !== -1 && index > firstEmpty) {
			this.#focusField(inputs, firstEmpty, { select: false });
			return;
		}
		this.#setTabStop(inputs, index);
		if (inputs[index].value) {
			inputs[index].select();
		}
	};

	/** @param {FocusEvent} event */
	#onFocusOut = (event) => {
		if (event.relatedTarget instanceof Node && this.contains(event.relatedTarget)) { return; }
		queueMicrotask(() => {
			if (this.isConnected && document.hasFocus() && !this.contains(document.activeElement)) {
				const inputs = this.#inputs();
				if (inputs.length) { this.#setTabStop(inputs, 0); }
			}
		});
	};

	/** @param {MouseEvent} event */
	#onClick = (event) => {
		const inputs = this.#inputs();
		if (event.target instanceof HTMLInputElement && inputs.includes(event.target)) {
			if (event.target.value) { event.target.select(); }
			return;
		}
		this.focus();
	};

	/** @param {ClipboardEvent} event */
	#onPaste = (event) => {
		const inputs = this.#inputs();
		if (!inputs.length) { return; }
		const index = event.target instanceof HTMLInputElement ? inputs.indexOf(event.target) : 0;
		event.preventDefault();
		const digits = (event.clipboardData?.getData('text') ?? '').replace(/\D/g, '');
		this.#applyDigits(inputs, index === -1 ? 0 : index, digits);
	};

	/** @param {Event} event */
	#onInput = (event) => {
		const inputs = this.#inputs();
		const index = event.target instanceof HTMLInputElement ? inputs.indexOf(event.target) : -1;
		if (index === -1) { return; }
		const field = inputs[index];
		if (
			event instanceof InputEvent &&
			(event.inputType === 'insertText' || event.inputType === 'insertCompositionText') &&
			typeof event.data === 'string' &&
			event.data.replace(/\D/g, '').length <= 1
		) {
			const typed = event.data.replace(/\D/g, '');
			if (typed.length === 1) {
				field.value = typed;
				this.#clearInvalid(inputs);
				if (index < inputs.length - 1) {
					this.#focusField(inputs, index + 1);
				}
			} else {
				field.value = field.value.replace(/\D/g, '').slice(0, 1);
			}
			return;
		}
		if (event instanceof InputEvent && event.inputType.startsWith('delete')) {
			field.value = field.value.replace(/\D/g, '').slice(0, 1);
			this.#clearInvalid(inputs);
			return;
		}
		const digits = field.value.replace(/\D/g, '');
		if (digits.length === 0) {
			field.value = '';
			this.#clearInvalid(inputs);
		} else if (digits.length === 1) {
			field.value = digits;
			this.#clearInvalid(inputs);
			if (index < inputs.length - 1) {
				this.#focusField(inputs, index + 1);
			}
		} else {
			this.#applyDigits(inputs, index, digits);
		}
	};

	/** @param {KeyboardEvent} event */
	#onKeyDown = (event) => {
		if (event.isComposing) { return; }
		const inputs = this.#inputs();
		const index = event.target instanceof HTMLInputElement ? inputs.indexOf(event.target) : -1;
		if (index === -1) { return; }
		const field = inputs[index];
		const firstEmpty = this.#firstEmptyIndex(inputs);
		const limit = firstEmpty === -1 ? inputs.length - 1 : firstEmpty;
		if (event.key === 'Backspace') {
			event.preventDefault();
			if (field.value) {
				field.value = '';
				this.#clearInvalid(inputs);
			} else if (index > 0) {
				inputs[index - 1].value = '';
				this.#clearInvalid(inputs);
				this.#focusField(inputs, index - 1, { select: false });
			}
		} else if (event.key === 'Delete') {
			event.preventDefault();
			field.value = '';
			this.#clearInvalid(inputs);
		} else if (event.key === 'ArrowLeft') {
			event.preventDefault();
			if (index > 0) { this.#focusField(inputs, index - 1); }
		} else if (event.key === 'ArrowRight') {
			event.preventDefault();
			if (index < limit) { this.#focusField(inputs, index + 1); }
		} else if (event.key === 'Home') {
			event.preventDefault();
			this.#focusField(inputs, 0);
		} else if (event.key === 'End') {
			event.preventDefault();
			this.#focusField(inputs, limit);
		}
	};

	/** @param {InputEvent} event */
	#onBeforeInput = (event) => {
		if (event.inputType !== 'deleteContentBackward' || !(event.target instanceof HTMLInputElement)) { return; }
		const inputs = this.#inputs();
		const index = inputs.indexOf(event.target);
		if (index > 0 && !inputs[index].value) {
			event.preventDefault();
			inputs[index - 1].value = '';
			this.#clearInvalid(inputs);
			this.#focusField(inputs, index - 1, { select: false });
		}
	};

	#onReset = () => {
		const inputs = this.#inputs();
		this.#clearInvalid(inputs);
		if (inputs.length) { this.#setTabStop(inputs, 0); }
	};
}

if (!customElements.get('account-settings')) { customElements.define('account-settings', AccountSettings); }
if (!customElements.get('email-sign-in')) { customElements.define('email-sign-in', EmailSignIn); }
if (!customElements.get('email-code-input')) { customElements.define('email-code-input', EmailCodeInput); }
