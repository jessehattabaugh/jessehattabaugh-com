/** Browser push is optional; its server affordance is a real form. */
import { base64urlToBytes } from './base64url.js';
import { registerAppWorker } from './worker.js';

/**
 * Enhances a server-rendered push toggle form with PushManager subscription sync and submission.
 * @markup data-key - Base64url-encoded VAPID application server public key on the child form.
 * @markup data-return - Expected redirect pathname after a successful subscribe or unsubscribe POST.
 * @markup data-browser-status - Status region updated with subscription progress and error messages.
 * @fires {CustomEvent<{ fields: Record<string, string>, tasks: Array<Promise<unknown>>, error: string }>} push-before-subscribe - Bubbles, composed, and cancelable. Dispatched before requesting permission and subscribing so an app can validate inputs, attach extra form fields, or schedule async prep tasks.
 * @fires {CustomEvent<{ tasks: Array<Promise<unknown>> }>} push-unsubscribe - Bubbles and is composed. Dispatched after unsubscribing from PushManager so an app can clean up local state.
 * @fires {CustomEvent<{ subscribed: boolean }>} push-change - Bubbles and is composed. Emitted whenever the reflected subscription state is updated.
 */
export class PushSubscriptionControl extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {string | null} */
	#enableLabel = null;

	/** @internal */
	connectedCallback() {
		if (!('PushManager' in window) || !('Notification' in window) || !('serviceWorker' in navigator) || !('fetch' in window) || !('FormData' in window)) {
			return;
		}
		const form = this.querySelector('form');
		const button = form?.querySelector('button');
		if (!(form instanceof HTMLFormElement) || !(button instanceof HTMLButtonElement)) {
			return;
		}
		this.#enableLabel ??= button.textContent ?? 'Enable notifications';
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		form.addEventListener('submit', (event) => {
			void this.#onSubmit(event, form, button, signal);
		}, { signal });
		void this.#sync(form, button, signal);
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}

	#status() {
		return this.querySelector('[data-browser-status]')
			?? this.closest('article')?.querySelector('[data-browser-status]')
			?? document.querySelector('[data-browser-status]');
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

	/** @param {HTMLFormElement} form @param {HTMLButtonElement} button @param {AbortSignal} signal */
	async #sync(form, button, signal) {
		try {
			const reg = await registerAppWorker();
			if (!reg || signal.aborted || !this.isConnected) { return; }
			button.disabled = true;
			form.hidden = false;
			const subscription = await reg.pushManager.getSubscription();
			if (signal.aborted || !this.isConnected) { return; }
			if (!subscription) {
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
				signal,
			});
			if (!response.ok || response.redirected || !response.headers.get('Content-Type')?.includes('application/json')) {
				throw new Error('Could not check notification settings. Reload to retry.');
			}
			const data = await response.json();
			if (signal.aborted || !this.isConnected) { return; }
			this.#reflect(button, data.enabled === true);
			button.disabled = false;
		} catch (error) {
			if (signal.aborted || !this.isConnected) { return; }
			const status = this.#status();
			if (status) { status.textContent = error instanceof Error ? error.message : 'Could not check notification settings.'; }
		}
	}

	/** @param {SubmitEvent} event @param {HTMLFormElement} form @param {HTMLButtonElement} button @param {AbortSignal} signal */
	async #onSubmit(event, form, button, signal) {
		event.preventDefault();
		if (button.disabled) { return; }
		button.disabled = true;
		const status = this.#status();
		try {
			const reg = await registerAppWorker();
			if (signal.aborted || !this.isConnected) { return; }
			if (!reg) { throw new Error('Notifications are unavailable in this browser.'); }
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
				if (permission !== 'granted') { throw new Error('Allow notifications in your browser to enable alerts.'); }
				subscription ??= await reg.pushManager.subscribe({
					userVisibleOnly: true,
					applicationServerKey: base64urlToBytes(form.getAttribute('data-key') ?? ''),
				});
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
			}
			if (signal.aborted || !this.isConnected) { return; }
			this.#reflect(button, !disabling);
			if (status) { status.textContent = disabling ? 'Notifications disabled.' : 'Notifications enabled.'; }
		} catch (error) {
			if (signal.aborted || !this.isConnected) { return; }
			if (status) { status.textContent = error instanceof Error ? error.message : 'Notifications are unavailable.'; }
		} finally {
			// Submissions are serialized by the disabled-button guard above.
			// eslint-disable-next-line require-atomic-updates
			if (!signal.aborted && this.isConnected) { button.disabled = false; }
		}
	}
}

if (!customElements.get('push-subscription')) {
	customElements.define('push-subscription', PushSubscriptionControl);
}
