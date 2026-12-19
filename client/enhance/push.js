/** Browser push is optional; its server affordance is a real form. */
import { base64urlToBytes } from './base64url.js';
import { registerAppWorker } from './worker.js';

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
 * @markup data-key - Base64url-encoded VAPID application server public key on the child form.
 * @markup data-return - Expected redirect pathname after a successful subscribe or unsubscribe POST.
 * @markup data-browser-status - Status region updated with subscription progress and error messages.
 * @markup data-push-unavailable - Fallback container revealed when the browser cannot subscribe to push notifications.
 * @markup data-push-instructions - Anchor inside the fallback container whose href and text are tailored to the detected browser.
 * @fires {CustomEvent<{ fields: Record<string, string>, tasks: Array<Promise<unknown>>, error: string }>} push-before-subscribe - Bubbles, composed, and cancelable. Dispatched before requesting permission and subscribing so an app can validate inputs, attach extra form fields, or schedule async prep tasks.
 * @fires {CustomEvent<{ tasks: Array<Promise<unknown>> }>} push-unsubscribe - Bubbles and is composed. Dispatched after unsubscribing from PushManager so an app can clean up local state.
 * @fires {CustomEvent<{ subscribed: boolean }>} push-change - Bubbles and is composed. Emitted whenever the reflected subscription state is updated.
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
		this.#enableLabel ??= button.textContent ?? 'Enable notifications';
		this.#instructionsHref ??= this.#instructionsLink()?.getAttribute('href') ?? null;
		this.#syncController?.abort();
		this.#syncController = null;
		this.#submitting = false;
		this.#pendingSync = false;
		this.#pendingPermission = null;
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const unavailable = this.#unavailable();
		if (
			!window.isSecureContext ||
			!('PushManager' in window) ||
			!('Notification' in window) ||
			!('serviceWorker' in navigator) ||
			!('fetch' in window) ||
			!('FormData' in window)
		) {
			void this.#showUnavailable(form, unavailable, signal);
			return;
		}
		form.addEventListener('submit', (event) => {
			void this.#onSubmit(event, form, button, unavailable, signal);
		}, { signal });
		this.#watchPermission(form, button, unavailable, signal);
		void this.#sync(form, button, unavailable, signal);
	}

	/** @internal */
	disconnectedCallback() {
		this.#syncController?.abort();
		this.#syncController = null;
		this.#submitting = false;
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

	#unavailable() {
		const el = this.querySelector('[data-push-unavailable]');
		return el instanceof HTMLElement ? el : null;
	}

	#instructionsLink() {
		const el = this.querySelector('[data-push-instructions]');
		return el instanceof HTMLAnchorElement ? el : null;
	}

	/** @param {HTMLFormElement} form @param {HTMLElement | null} unavailable */
	#showAvailable(form, unavailable) {
		form.hidden = false;
		if (unavailable) { unavailable.hidden = true; }
	}

	/** @param {HTMLFormElement} form @param {HTMLElement | null} unavailable @param {AbortSignal} signal */
	async #showUnavailable(form, unavailable, signal) {
		form.hidden = true;
		const browser = await detectBrowser();
		if (signal.aborted || !this.isConnected) { return; }
		const link = this.#instructionsLink();
		if (link && this.#instructionsHref) {
			link.href = browser ? `${this.#instructionsHref}#${browser.id}` : this.#instructionsHref;
			link.textContent = browser
				? `How to enable push notifications in ${browser.name}`
				: 'How to enable push notifications in your browser';
		}
		if (unavailable) {
			unavailable.hidden = false;
		}
		this.dispatchEvent(new CustomEvent('push-change', {
			bubbles: true,
			composed: true,
			detail: { subscribed: false },
		}));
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

	/** @param {HTMLFormElement} form @param {HTMLButtonElement} button @param {HTMLElement | null} unavailable @param {AbortSignal} signal */
	#watchPermission(form, button, unavailable, signal) {
		navigator.permissions?.query({ name: 'notifications' })
			.then((permissionStatus) => {
				if (signal.aborted || !this.isConnected) { return; }
				permissionStatus.addEventListener('change', () => {
					if (this.#submitting) {
						this.#pendingPermission = permissionStatus.state;
						return;
					}
					void this.#sync(form, button, unavailable, signal);
				}, { signal });
			})
			.catch(() => { return undefined; });
		window.addEventListener('pageshow', (event) => {
			if (!event.persisted) { return; }
			if (this.#submitting) {
				this.#pendingSync = true;
				return;
			}
			void this.#sync(form, button, unavailable, signal);
		}, { signal });
	}

	/** @param {HTMLButtonElement} button @param {boolean} enabled */
	#reflect(button, enabled) {
		button.setAttribute('aria-pressed', String(enabled));
		button.textContent = enabled ? 'Disable notifications' : (this.#enableLabel ?? 'Enable notifications');
		this.dispatchEvent(new CustomEvent('push-change', {
			bubbles: true,
			composed: true,
			detail: { subscribed: enabled },
		}));
	}

	/** @param {HTMLFormElement} form @param {HTMLButtonElement} button @param {HTMLElement | null} unavailable @param {AbortSignal} signal */
	async #sync(form, button, unavailable, signal) {
		if (this.#submitting || signal.aborted || !this.isConnected) { return; }
		this.#syncController?.abort();
		const syncController = new AbortController();
		this.#syncController = syncController;
		const onDisconnect = () => {
			syncController.abort(signal.reason);
		};
		signal.addEventListener('abort', onDisconnect, { once: true });
		const { signal: syncSignal } = syncController;
		try {
			const reg = await registerAppWorker();
			if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
			if (!reg || !('pushManager' in reg)) {
				await this.#showUnavailable(form, unavailable, syncSignal);
				return;
			}
			button.disabled = true;
			const subscription = await reg.pushManager.getSubscription();
			if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
			if (!subscription) {
				if (!(await this.#canSubscribe(reg, form))) {
					await this.#showUnavailable(form, unavailable, syncSignal);
					return;
				}
				if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
				this.#showAvailable(form, unavailable);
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
				await this.#showUnavailable(form, unavailable, syncSignal);
				return;
			}
			if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
			this.#showAvailable(form, unavailable);
			this.#reflect(button, enabled);
			button.disabled = false;
		} catch (error) {
			if (syncSignal.aborted || this.#submitting || !this.isConnected) { return; }
			if (isPushUnavailableError(error)) {
				await this.#showUnavailable(form, unavailable, syncSignal);
				return;
			}
			const status = this.#status();
			if (status) { status.textContent = error instanceof Error ? error.message : 'Could not check notification settings.'; }
			button.disabled = false;
		} finally {
			signal.removeEventListener('abort', onDisconnect);
			if (this.#syncController === syncController) { this.#syncController = null; }
		}
	}

	/** @param {SubmitEvent} event @param {HTMLFormElement} form @param {HTMLButtonElement} button @param {HTMLElement | null} unavailable @param {AbortSignal} signal */
	async #onSubmit(event, form, button, unavailable, signal) {
		event.preventDefault();
		if (this.#submitting || button.disabled) { return; }
		this.#submitting = true;
		this.#pendingSync = false;
		this.#pendingPermission = null;
		this.#syncController?.abort();
		this.#syncController = null;
		button.disabled = true;
		const status = this.#status();
		/** @type {NotificationPermission} */
		let observedPermission = Notification.permission;
		try {
			const reg = await registerAppWorker();
			if (signal.aborted || !this.isConnected) { return; }
			if (!reg || !('pushManager' in reg)) {
				if (status) { status.textContent = ''; }
				await this.#showUnavailable(form, unavailable, signal);
				return;
			}
			// Wait for the actual registration, rather than any other app's worker.
			if (!reg.active) {
				await new Promise((resolve, reject) => {
					const worker = reg.installing ?? reg.waiting;
					if (!worker) { reject(new Error('Service worker is unavailable.')); return; }
					const listener = new AbortController();
					let timeout = 0;
					const onDisconnect = () => {
						clearTimeout(timeout);
						listener.abort();
						reject(signal.reason);
					};
					timeout = window.setTimeout(() => {
						listener.abort();
						signal.removeEventListener('abort', onDisconnect);
						reject(new Error('Service worker activation timed out.'));
					}, 15000);
					signal.addEventListener('abort', onDisconnect, { once: true });
					worker.addEventListener('statechange', () => {
						if (worker.state === 'activated') {
							clearTimeout(timeout);
							listener.abort();
							signal.removeEventListener('abort', onDisconnect);
							resolve(undefined);
						}
						if (worker.state === 'redundant') {
							clearTimeout(timeout);
							listener.abort();
							signal.removeEventListener('abort', onDisconnect);
							reject(new Error('Service worker activation failed.'));
						}
					}, { signal: listener.signal });
				});
			}
			if (signal.aborted || !this.isConnected) { return; }
			let subscription = await reg.pushManager.getSubscription();
			if (signal.aborted || !this.isConnected) { return; }
			const disabling = button.getAttribute('aria-pressed') === 'true';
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
					await this.#showUnavailable(form, unavailable, signal);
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
							await this.#showUnavailable(form, unavailable, signal);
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
					await this.#showUnavailable(form, unavailable, signal);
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
					void this.#sync(form, button, unavailable, signal);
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
		const form = this.querySelector('form[data-push]');
		if (!(form instanceof HTMLFormElement)) { return false; }
		const reg = await registerAppWorker();
		const subscription = await reg?.pushManager.getSubscription();
		if (!subscription || signal?.aborted || !this.isConnected) { return false; }
		const body = new FormData(form);
		body.set('endpoint', subscription.endpoint);
		body.set('operation', 'subscribe');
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
