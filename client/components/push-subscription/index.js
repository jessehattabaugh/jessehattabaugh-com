/** Browser push is optional; its server affordance is a real form. */

const PUSH_UNAVAILABLE_ERRORS = new Set([
	'AbortError',
	'NotAllowedError',
	'NotSupportedError',
	'SecurityError',
	'InvalidStateError',
]);

/** @param {unknown} error */
function isPushUnavailableError(error) {
	return error instanceof DOMException && PUSH_UNAVAILABLE_ERRORS.has(error.name);
}

/** @param {string} b64url */
function base64urlToBytes(b64url) {
	const padded = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=');
	return Uint8Array.from(atob(padded), (character) => {
		return character.charCodeAt(0);
	});
}

/** @type {Map<string, Promise<ServiceWorkerRegistration | null>>} */
const workerRegistrations = new Map();

/** @param {HTMLElement} element @returns {Promise<ServiceWorkerRegistration | null>} */
function resolveWorker(element) {
	if (!('serviceWorker' in navigator)) {
		return Promise.resolve(null);
	}
	const script = document.querySelector('script[data-service-worker]');
	const workerUrl = element.getAttribute('service-worker') ?? script?.getAttribute('data-service-worker');
	const scope = element.getAttribute('scope') ?? script?.getAttribute('data-scope') ?? './';
	if (!workerUrl) {
		return navigator.serviceWorker.getRegistration().then((reg) => { return reg ?? null; }).catch(() => { return null; });
	}
	const key = `${workerUrl}\0${scope}`;
	let pending = workerRegistrations.get(key);
	if (!pending) {
		pending = navigator.serviceWorker.register(workerUrl, { scope, type: 'module' }).catch(() => {
			workerRegistrations.delete(key);
			return null;
		});
		workerRegistrations.set(key, pending);
	}
	return pending;
}

/** @type {Promise<{ id: string, name: string } | null> | null} */
let cachedBrowser = null;

/** @returns {Promise<{ id: string, name: string } | null>} */
function detectBrowser() {
	if (!cachedBrowser) {
		cachedBrowser = (async () => {
			try {
				const nav = /** @type {Navigator & { brave?: { isBrave?: () => Promise<boolean> } }} */ (navigator);
				if (await nav.brave?.isBrave?.()) {
					return { id: 'brave', name: 'Brave' };
				}
			} catch {
				// Ignore non-standard Brave detection failures.
			}
			const { userAgent, maxTouchPoints } = navigator;
			if (/iPad|iPhone|iPod/.test(userAgent) || (maxTouchPoints > 1 && /Macintosh/.test(userAgent))) {
				return { id: 'ios', name: 'Safari on iPhone or iPad' };
			}
			if (/Edg\//.test(userAgent)) {
				return { id: 'edge', name: 'Microsoft Edge' };
			}
			if (/Firefox\//.test(userAgent)) {
				return { id: 'firefox', name: 'Firefox' };
			}
			if (/Chrome\/|CriOS\//.test(userAgent) && !/OPR\/|Vivaldi\/|SamsungBrowser\//.test(userAgent)) {
				return { id: 'chrome', name: 'Chrome' };
			}
			if (/Safari\//.test(userAgent) && !/Chrome\/|Chromium\//.test(userAgent)) {
				return { id: 'safari', name: 'Safari' };
			}
			return null;
		})();
	}
	return cachedBrowser;
}

/**
 * Enhances a server-rendered push toggle form with PushManager subscription sync and submission.
 * @attr {string} service-worker - Optional URL of the module service worker to register for PushManager. Falls back to `script[data-service-worker]`, then an existing registration.
 * @attr {string} [scope=./] - Optional service worker registration scope paired with `service-worker`.
 * @markup data-key - Base64url-encoded VAPID application server public key on the child form.
 * @markup data-return - Expected redirect pathname after a successful subscribe or unsubscribe POST.
 * @markup data-browser-status - Status region updated with subscription progress and error messages.
 * @markup data-push-instructions - Fallback link shown (or navigated to on denial) when push notifications are disabled in a supported browser, with href tailored to the detected browser.
 * @markup data-label - Optional child element whose text is updated instead of replacing the button or link's full contents.
 * @fires {CustomEvent<{ fields: Record<string, string>, tasks: Array<Promise<unknown>>, error: string }>} push-before-subscribe - Bubbles, composed, and cancelable. Dispatched before requesting permission and subscribing so an app can validate inputs, attach extra form fields, or schedule async prep tasks.
 * @fires {CustomEvent<{ tasks: Array<Promise<unknown>> }>} push-unsubscribe - Bubbles and is composed. Dispatched after unsubscribing from PushManager so an app can clean up local state.
 * @fires {CustomEvent<{ subscribed: boolean }>} push-change - Bubbles and is composed. Emitted whenever the reflected subscription state is updated.
 * @cssprop --push-subscription-text - Text color for the button and fallback link.
 * @cssprop --push-subscription-border - Border color for the button and fallback link.
 * @cssprop --push-subscription-accent - Hover border, hover text, and active (`aria-pressed="true"`) color.
 * @cssprop --push-subscription-accent-soft - Hover background color for the button and fallback link.
 * @cssprop --push-subscription-radius - Corner radius for the button and fallback link.
 * @cssprop --push-subscription-font - Font family for the button and fallback link.
 */
export class PushSubscriptionControl extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {AbortController | null} */
	#syncController = null;
	/** @type {string | null} */
	#enableLabel = null;
	/** @type {string | null} */
	#instructionsHref = null;
	#submitting = false;
	#subscribed = false;
	#pendingSync = false;
	/** @type {PermissionState | null} */
	#pendingPermission = null;

	/** @internal */
	connectedCallback() {
		const form = this.querySelector('form');
		const button = form?.querySelector('button');
		if (!(form instanceof HTMLFormElement) || !(button instanceof HTMLButtonElement)) {
			return;
		}
		this.#enableLabel ??= (button.querySelector('[data-label]') ?? button).textContent?.trim() ?? 'Enable notifications';
		this.#instructionsHref ??= this.#instructionsLink()?.getAttribute('href') ?? null;
		this.#syncController?.abort();
		this.#syncController = null;
		this.#submitting = false;
		this.#subscribed = false;
		this.#pendingSync = false;
		this.#pendingPermission = null;
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const instructions = this.#instructionsLink();
		if (!window.isSecureContext) {
			return;
		}
		const supportsPush =
			'PushManager' in window &&
			'Notification' in window &&
			'serviceWorker' in navigator &&
			'fetch' in window &&
			'FormData' in window;
		if (!supportsPush) {
			void this.#showUnavailable(form, instructions, signal, false);
			return;
		}
		form.addEventListener('submit', (event) => {
			void this.#onSubmit(event, form, button, instructions, signal);
		}, { signal });
		this.#watchPermission(form, button, instructions, signal);
		void this.#sync(form, button, instructions, signal);
	}

	/** @internal */
	disconnectedCallback() {
		this.#syncController?.abort();
		this.#syncController = null;
		this.#submitting = false;
		this.#subscribed = false;
		this.#pendingSync = false;
		this.#pendingPermission = null;
		this.#connection?.abort();
		this.#connection = null;
	}

	#status() {
		return this.querySelector('[data-browser-status]')
			?? this.closest('article')?.querySelector('[data-browser-status]')
			?? document.querySelector('[data-browser-status]');
	}

	#instructionsLink() {
		const el = this.querySelector('[data-push-instructions]');
		return el instanceof HTMLAnchorElement ? el : null;
	}

	/** @param {HTMLFormElement} form @param {HTMLAnchorElement | null} instructions */
	#showAvailable(form, instructions) {
		form.hidden = false;
		if (instructions) { instructions.hidden = true; }
	}

	/** @param {HTMLFormElement} form @param {HTMLAnchorElement | null} instructions @param {AbortSignal} signal @param {boolean} [supported] */
	async #showUnavailable(form, instructions, signal, supported = true) {
		form.hidden = true;
		const browser = await detectBrowser();
		if (signal.aborted || !this.isConnected) { return null; }
		const canShowHelp = supported || browser !== null;
		if (instructions) {
			if (canShowHelp && this.#instructionsHref) {
				instructions.href = browser ? `${this.#instructionsHref}#${browser.id}` : this.#instructionsHref;
				instructions.hidden = false;
			} else {
				instructions.hidden = true;
			}
		}
		this.#subscribed = false;
		this.dispatchEvent(new CustomEvent('push-change', {
			bubbles: true,
			composed: true,
			detail: { subscribed: false },
		}));
		return canShowHelp && instructions ? instructions.href : null;
	}

	/** @param {HTMLFormElement} form @param {HTMLAnchorElement | null} instructions @param {AbortSignal} signal */
	async #redirectToInstructions(form, instructions, signal) {
		const href = await this.#showUnavailable(form, instructions, signal);
		if (href && !signal.aborted && this.isConnected) {
			location.assign(href);
		}
	}

	/** @param {ServiceWorkerRegistration} reg @param {HTMLFormElement} form */
	async #canSubscribe(reg, form) {
		if (!('pushManager' in reg) || Notification.permission === 'denied') {
			return false;
		}
		const key = form.getAttribute('data-key');
		/** @type {PushSubscriptionOptionsInit} */
		const options = key
			? { userVisibleOnly: true, applicationServerKey: base64urlToBytes(key) }
			: { userVisibleOnly: true };
		try {
			const state = await reg.pushManager.permissionState(options);
			return state !== 'denied';
		} catch {
			return true;
		}
	}

	/** @param {HTMLFormElement} form @param {HTMLButtonElement} button @param {HTMLAnchorElement | null} instructions @param {AbortSignal} signal */
	#watchPermission(form, button, instructions, signal) {
		navigator.permissions?.query({ name: 'notifications' })
			.then((permissionStatus) => {
				if (signal.aborted || !this.isConnected) { return; }
				permissionStatus.addEventListener('change', () => {
					if (this.#submitting) {
						this.#pendingPermission = permissionStatus.state;
						return;
					}
					void this.#sync(form, button, instructions, signal);
				}, { signal });
			})
			.catch(() => { return undefined; });
		window.addEventListener('pageshow', (event) => {
			if (!event.persisted) { return; }
			if (this.#submitting) {
				this.#pendingSync = true;
				return;
			}
			void this.#sync(form, button, instructions, signal);
		}, { signal });
	}

	/** @param {HTMLButtonElement} button @param {boolean} enabled */
	#reflect(button, enabled) {
		this.#subscribed = enabled;
		button.setAttribute('aria-pressed', String(enabled));
		const label = button.querySelector('[data-label]') ?? button;
		label.textContent = enabled ? 'Disable notifications' : (this.#enableLabel ?? 'Enable notifications');
		this.dispatchEvent(new CustomEvent('push-change', {
			bubbles: true,
			composed: true,
			detail: { subscribed: enabled },
		}));
	}

	/** @param {HTMLFormElement} form @param {HTMLButtonElement} button @param {HTMLAnchorElement | null} instructions @param {AbortSignal} signal */
	async #sync(form, button, instructions, signal) {
		if (this.#submitting || signal.aborted || !this.isConnected) { return; }
		this.#syncController?.abort();
		const syncController = new AbortController();
		this.#syncController = syncController;
		const syncSignal = AbortSignal.any([signal, syncController.signal]);
		try {
			const reg = await resolveWorker(this);
			if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
			if (!reg || !('pushManager' in reg)) {
				await this.#showUnavailable(form, instructions, syncSignal);
				return;
			}
			button.disabled = true;
			const subscription = await reg.pushManager.getSubscription();
			if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
			if (!subscription) {
				if (!(await this.#canSubscribe(reg, form))) {
					await this.#showUnavailable(form, instructions, syncSignal);
					return;
				}
				if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
				this.#showAvailable(form, instructions);
				this.#reflect(button, false);
				button.disabled = false;
				return;
			}
			// A service-worker subscription belongs to the browser, not its signed-in
			// user. Check the server before claiming this account receives alerts.
			const body = new FormData(form);
			body.set('endpoint', subscription.endpoint);
			body.set('operation', 'status');
			const response = await fetch(form.getAttribute('action') ?? '', {
				method: form.getAttribute('method') ?? 'post',
				body,
				signal: syncSignal,
			});
			if (!response.ok || response.redirected || !response.headers.get('Content-Type')?.includes('application/json')) {
				throw new Error('Could not check notification settings. Reload to retry.');
			}
			const data = await response.json();
			if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
			const enabled = data.enabled === true;
			if (!enabled && !(await this.#canSubscribe(reg, form))) {
				await this.#showUnavailable(form, instructions, syncSignal);
				return;
			}
			if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
			this.#showAvailable(form, instructions);
			this.#reflect(button, enabled);
			button.disabled = false;
		} catch (error) {
			if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
			if (isPushUnavailableError(error)) {
				await this.#showUnavailable(form, instructions, syncSignal);
				return;
			}
			const status = this.#status();
			if (status) { status.textContent = error instanceof Error ? error.message : 'Could not check notification settings.'; }
			button.disabled = false;
		} finally {
			if (this.#syncController === syncController) { this.#syncController = null; }
		}
	}

	/** @param {SubmitEvent} event @param {HTMLFormElement} form @param {HTMLButtonElement} button @param {HTMLAnchorElement | null} instructions @param {AbortSignal} signal */
	async #onSubmit(event, form, button, instructions, signal) {
		event.preventDefault();
		if (this.#submitting || button.disabled) { return; }
		this.#submitting = true;
		this.#pendingSync = false;
		this.#pendingPermission = null;
		this.#syncController?.abort();
		this.#syncController = null;
		button.disabled = true;
		const status = this.#status();
		const disabling = button.getAttribute('aria-pressed') === 'true';
		/** @type {NotificationPermission} */
		let observedPermission = Notification.permission;
		try {
			const reg = await resolveWorker(this);
			if (signal.aborted || !this.isConnected) { return; }
			if (!reg || !('pushManager' in reg)) {
				if (status) { status.textContent = ''; }
				if (disabling) {
					await this.#showUnavailable(form, instructions, signal);
				} else {
					await this.#redirectToInstructions(form, instructions, signal);
				}
				return;
			}
			// Wait for the actual registration, rather than any other app's worker.
			if (!reg.active) {
				await new Promise((resolve, reject) => {
					const worker = reg.installing ?? reg.waiting;
					if (!worker) { reject(new Error('Service worker is unavailable.')); return; }
					const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
					const listener = new AbortController();
					const stop = AbortSignal.any([deadline, listener.signal]);
					deadline.addEventListener('abort', () => {
						listener.abort();
						const { reason } = deadline;
						reject(reason instanceof DOMException && reason.name === 'TimeoutError'
							? new Error('Service worker activation timed out.')
							: reason);
					}, { once: true, signal: listener.signal });
					worker.addEventListener('statechange', () => {
						if (worker.state === 'activated') {
							listener.abort();
							resolve(undefined);
						}
						if (worker.state === 'redundant') {
							listener.abort();
							reject(new Error('Service worker activation failed.'));
						}
					}, { signal: stop });
				});
			}
			if (signal.aborted || !this.isConnected) { return; }
			let subscription = await reg.pushManager.getSubscription();
			if (signal.aborted || !this.isConnected) { return; }
			const body = new FormData(form);
			if (!disabling) {
				/** @type {{ fields: Record<string, string>, tasks: Array<Promise<unknown>>, error: string }} */
				const detail = { fields: {}, tasks: [], error: '' };
				const allowed = this.dispatchEvent(new CustomEvent('push-before-subscribe', {
					bubbles: true,
					composed: true,
					cancelable: true,
					detail,
				}));
				if (!allowed) { throw new Error(detail.error || 'Could not enable notifications.'); }
				if (detail.tasks.length) { await Promise.all(detail.tasks); }
				if (signal.aborted || !this.isConnected) { return; }
				for (const [name, value] of Object.entries(detail.fields)) { body.set(name, value); }
				const permission = await Notification.requestPermission();
				observedPermission = permission;
				if (signal.aborted || !this.isConnected) { return; }
				if (permission === 'denied') {
					if (status) { status.textContent = ''; }
					await this.#redirectToInstructions(form, instructions, signal);
					return;
				}
				if (permission !== 'granted') { throw new Error('Allow notifications in your browser to enable alerts.'); }
				if (!subscription) {
					try {
						subscription = await reg.pushManager.subscribe({
							userVisibleOnly: true,
							applicationServerKey: base64urlToBytes(form.getAttribute('data-key') ?? ''),
						});
					} catch (error) {
						if (isPushUnavailableError(error)) {
							if (status) { status.textContent = ''; }
							await this.#redirectToInstructions(form, instructions, signal);
							return;
						}
						throw error;
					}
				}
			}
			if (signal.aborted || !this.isConnected) { return; }
			if (!subscription) { this.#reflect(button, false); return; }
			body.set('endpoint', subscription.endpoint);
			body.set('operation', disabling ? 'unsubscribe' : 'subscribe');
			const { keys } = subscription.toJSON();
			body.set('p256dh', keys?.p256dh ?? '');
			body.set('auth', keys?.auth ?? '');
			const response = await fetch(form.getAttribute('action') ?? '', {
				method: form.getAttribute('method') ?? 'post',
				body,
				signal,
			});
			const destination = form.getAttribute('data-return');
			if (!response.ok || !response.redirected || !destination || new URL(response.url).pathname !== new URL(destination, location.href).pathname) {
				throw new Error('The notification request failed. Sign in again or retry.');
			}
			if (disabling) {
				await subscription.unsubscribe();
				/** @type {{ tasks: Array<Promise<unknown>> }} */
				const detail = { tasks: [] };
				this.dispatchEvent(new CustomEvent('push-unsubscribe', {
					bubbles: true,
					composed: true,
					detail,
				}));
				if (detail.tasks.length) { await Promise.all(detail.tasks); }
				if (signal.aborted || !this.isConnected) { return; }
				if (!(await this.#canSubscribe(reg, form))) {
					if (status) { status.textContent = 'Notifications disabled.'; }
					await this.#showUnavailable(form, instructions, signal);
					return;
				}
			}
			if (signal.aborted || !this.isConnected) { return; }
			this.#reflect(button, !disabling);
			if (status) { status.textContent = disabling ? 'Notifications disabled.' : 'Notifications enabled.'; }
		} catch (error) {
			if (signal.aborted || !this.isConnected) { return; }
			if (status) { status.textContent = error instanceof Error ? error.message : 'Notifications are unavailable.'; }
		} finally {
			const pendingSync = this.#pendingSync;
			const pendingPermission = this.#pendingPermission;
			this.#submitting = false;
			this.#pendingSync = false;
			this.#pendingPermission = null;
			if (!signal.aborted && this.isConnected) {
				const expectedState = observedPermission === 'default' ? 'prompt' : observedPermission;
				const needsSync = pendingSync || (pendingPermission !== null && pendingPermission !== expectedState);
				if (needsSync) {
					void this.#sync(form, button, instructions, signal);
				} else {
					// Submissions are serialized by the submitting/disabled guard above.
					// eslint-disable-next-line require-atomic-updates
					button.disabled = false;
				}
			}
		}
	}

	/**
	 * Sync extra server-side fields (such as updated coordinates) for an existing active push subscription.
	 * @param {Record<string, string>} fields
	 * @param {AbortSignal} [signal]
	 * @returns {Promise<boolean>}
	 */
	async syncFields(fields, signal) {
		if (!this.#subscribed) { return false; }
		const form = this.querySelector('form[data-push]');
		if (!(form instanceof HTMLFormElement)) { return false; }
		const reg = await resolveWorker(this);
		const subscription = await reg?.pushManager.getSubscription();
		if (!this.#subscribed || !subscription || signal?.aborted || !this.isConnected) { return false; }
		const body = new FormData(form);
		body.set('endpoint', subscription.endpoint);
		body.set('operation', 'update');
		const { keys } = subscription.toJSON();
		body.set('p256dh', keys?.p256dh ?? '');
		body.set('auth', keys?.auth ?? '');
		for (const [name, val] of Object.entries(fields)) { body.set(name, val); }
		const response = await fetch(form.getAttribute('action') ?? '', {
			method: form.getAttribute('method') ?? 'post',
			body,
			signal,
		});
		return response.ok && response.redirected;
	}
}

if (!customElements.get('push-subscription')) {
	customElements.define('push-subscription', PushSubscriptionControl);
}
