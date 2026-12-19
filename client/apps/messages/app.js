/** Enhance server-rendered Jessages; never remove the baseline. */
import { parseHTML } from '../../enhance/fragments.js';
import { registerAppWorker } from '../../enhance/worker.js';

void registerAppWorker();

const POLL_WITHOUT_PUSH_MS = 15000;
const POLL_WITH_PUSH_MS = 60000;

/**
 * Enhances a post share disclosure with Web Share API and clipboard copy-link fallback.
 * @markup data-share - Child details element holding share metadata attributes.
 * @markup data-copy-link - Optional button holding the permalink to copy.
 */
export class MessageShare extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		const details = this.querySelector('details[data-share]');
		if (!(details instanceof HTMLDetailsElement)) { return; }
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const summary = details.querySelector('summary');
		const copyButton = details.querySelector('button[data-copy-link]');
		if (copyButton instanceof HTMLButtonElement && navigator.clipboard?.writeText) {
			copyButton.hidden = false;
			copyButton.addEventListener('click', async () => {
				const url = copyButton.dataset.copyLink ?? '';
				const status = this.closest('article[data-messages]')?.querySelector('[data-browser-status]')
					?? document.querySelector('[data-browser-status]');
				try {
					await navigator.clipboard.writeText(url);
					if (status) { status.textContent = 'Post link copied to clipboard.'; }
				} catch {
					if (status) { status.textContent = 'Could not copy link.'; }
				}
			}, { signal });
		}
		if (summary && typeof navigator.share === 'function') {
			summary.addEventListener('click', async (event) => {
				if (details.open) { return; }
				event.preventDefault();
				const title = details.dataset.shareTitle ?? 'Jessages';
				const text = details.dataset.shareText ?? '';
				const url = details.dataset.shareUrl ?? location.href;
				try {
					await navigator.share({ title, text, url });
				} catch (error) {
					// If the user dismissed the share sheet, leave closed; otherwise fall back to links.
					if (!(error instanceof DOMException && error.name === 'AbortError')) {
						details.setAttribute('open', '');
					}
				}
			}, { signal });
		}
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

/**
 * Shows a local preview thumbnail before uploading a photo or video in a message composer.
 * @markup data-media-preview - Container where the local image or video preview is rendered.
 */
export class MessageComposer extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#objectUrl = '';

	/** @internal */
	connectedCallback() {
		const form = this.querySelector('form[data-composer]');
		if (!(form instanceof HTMLFormElement)) { return; }
		const input = form.querySelector('input[type="file"][name="media"]');
		const container = form.querySelector('[data-media-preview]');
		if (!(input instanceof HTMLInputElement) || !(container instanceof HTMLElement)) { return; }
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		input.addEventListener('change', () => {
			this.#revoke();
			container.replaceChildren();
			const file = input.files?.[0];
			if (!file) { container.hidden = true; return; }
			this.#objectUrl = URL.createObjectURL(file);
			if (file.type.startsWith('video/')) {
				const video = document.createElement('video');
				video.src = this.#objectUrl;
				video.controls = true;
				video.muted = true;
				video.playsInline = true;
				container.append(video);
				container.hidden = false;
			} else if (file.type.startsWith('image/')) {
				const img = document.createElement('img');
				img.src = this.#objectUrl;
				img.alt = 'Selected media preview';
				container.append(img);
				container.hidden = false;
			} else {
				container.hidden = true;
			}
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
		this.#revoke();
	}

	#revoke() {
		if (this.#objectUrl) {
			URL.revokeObjectURL(this.#objectUrl);
			this.#objectUrl = '';
		}
	}
}

/**
 * Upgrades the compose dialog to a true modal and intercepts open/close links to avoid a page reload.
 * @markup data-compose-trigger - Link opening the compose modal on click when JavaScript is enabled.
 * @markup data-dialog-close - Link inside the dialog closing the modal and clearing `?compose=1` from the URL.
 */
export class ComposeDialog extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		const dialog = this.querySelector('dialog');
		if (!(dialog instanceof HTMLDialogElement)) { return; }
		const openedOnLoad = dialog.open;
		if (dialog.open && !dialog.matches(':modal')) {
			dialog.close();
			dialog.showModal();
		}
		if (dialog.open) { dialog.querySelector('textarea')?.focus(); }
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const scope = this.closest('[data-messages]') ?? document;
		scope.addEventListener('click', (event) => {
			if (!(event instanceof MouseEvent) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) { return; }
			if (!(event.target instanceof Element)) { return; }
			const opener = event.target.closest('a[data-compose-trigger]');
			if (opener instanceof HTMLAnchorElement) {
				event.preventDefault();
				if (!dialog.open) { dialog.showModal(); }
				dialog.querySelector('textarea')?.focus();
				return;
			}
			const closer = event.target.closest('a[data-dialog-close]');
			if (closer instanceof HTMLAnchorElement && this.contains(closer)) {
				event.preventDefault();
				dialog.close();
			}
		}, { signal });
		dialog.addEventListener('close', () => {
			if (openedOnLoad) {
				const trigger = scope.querySelector('a[data-compose-trigger]');
				if (trigger instanceof HTMLElement) { trigger.focus(); }
			}
			if (new URL(location.href).searchParams.get('compose') !== '1') { return; }
			const closer = this.querySelector('a[data-dialog-close]');
			if (closer instanceof HTMLAnchorElement) {
				history.replaceState(null, '', closer.href);
			}
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

/**
 * Polls a conversation thread in the background and updates messages on push notifications.
 * @markup data-poll - Anchor supplying the fragment URL used to refresh the thread.
 * @listens push-change - Adjusts polling cadence when push subscription state changes.
 */
export class MessageThread extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#polling = false;
	#pollTimer = 0;
	#pollIntervalMs = 0;
	#pushSubscribed = false;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		document.addEventListener('visibilitychange', () => {
			this.#syncPolling();
			if (!document.hidden) { void this.#refreshMessages(signal); }
		}, { signal });
		document.addEventListener('push-change', (event) => {
			if (event instanceof CustomEvent) {
				this.#pushSubscribed = Boolean(event.detail?.subscribed);
				this.#syncPolling();
			}
		}, { signal });
		if ('serviceWorker' in navigator) {
			navigator.serviceWorker.addEventListener('message', (event) => {
				if (event.data?.type === 'PUSH_RECEIVED') {
					this.#pushSubscribed = true;
					this.#syncPolling();
					void this.#refreshMessages(signal);
				}
			}, { signal });
		}
		void this.#checkPushState(signal);
		this.#syncPolling();
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
		if (this.#pollTimer) {
			clearInterval(this.#pollTimer);
			this.#pollTimer = 0;
		}
		this.#pollIntervalMs = 0;
		this.#polling = false;
	}

	/** @param {AbortSignal} signal */
	async #refreshMessages(signal) {
		const link = this.querySelector('a[data-poll]');
		if (!(link instanceof HTMLAnchorElement) || document.hidden || this.#polling) { return; }
		this.#polling = true;
		try {
			const response = await fetch(link.href, { headers: { 'X-Fragment': 'true' }, signal });
			if (!response.ok || response.redirected || signal.aborted || !this.isConnected) { return; }
			const parsed = parseHTML(await response.text());
			const next = parsed.querySelector('ol[aria-label="Messages"]');
			const current = this.querySelector('ol[aria-label="Messages"]');
			if (!next || !current || next.innerHTML === current.innerHTML || this.querySelector('a[data-poll]')?.getAttribute('href') !== link.getAttribute('href')) { return; }
			// Don't disrupt active video playback or trigger full-document view transitions during background polls.
			const playingVideo = Array.from(current.querySelectorAll('video')).some((video) => { return !video.paused && !video.ended; });
			if (playingVideo) { return; }
			if (!signal.aborted && this.isConnected) {
				current.replaceChildren(...next.childNodes);
			}
		} catch { /* The refresh link remains usable after a network failure. */ }
		// The polling flag prevents another refresh from acquiring this lock.
		finally { this.#polling = false; }
	}

	#syncPolling() {
		const hasThread = this.querySelector('a[data-poll]') instanceof HTMLAnchorElement;
		let targetMs = 0;
		if (this.isConnected && !document.hidden && hasThread) {
			targetMs = this.#pushSubscribed ? POLL_WITH_PUSH_MS : POLL_WITHOUT_PUSH_MS;
		}
		if (targetMs === this.#pollIntervalMs) { return; }
		if (this.#pollTimer) { clearInterval(this.#pollTimer); this.#pollTimer = 0; }
		this.#pollIntervalMs = targetMs;
		const signal = this.#connection?.signal;
		if (targetMs && signal) {
			this.#pollTimer = window.setInterval(() => { void this.#refreshMessages(signal); }, targetMs);
		}
	}

	/** @param {AbortSignal} signal */
	async #checkPushState(signal) {
		try {
			const button = document.querySelector('push-subscription form button[aria-pressed]');
			if (button instanceof HTMLButtonElement) {
				this.#pushSubscribed = button.getAttribute('aria-pressed') === 'true';
			} else {
				const reg = await registerAppWorker();
				const sub = await reg?.pushManager?.getSubscription();
				if (signal.aborted || !this.isConnected) { return; }
				// Without a server-verified button state, stay responsive instead of assuming
				// a browser-level subscription belongs to the current signed-in user.
				this.#pushSubscribed = false;
				void sub;
			}
		} catch {
			if (signal.aborted || !this.isConnected) { return; }
			this.#pushSubscribed = false;
		}
		this.#syncPolling();
	}
}

if (!customElements.get('message-share')) { customElements.define('message-share', MessageShare); }
if (!customElements.get('message-composer')) { customElements.define('message-composer', MessageComposer); }
if (!customElements.get('compose-dialog')) { customElements.define('compose-dialog', ComposeDialog); }
if (!customElements.get('message-thread')) { customElements.define('message-thread', MessageThread); }
