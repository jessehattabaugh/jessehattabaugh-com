/** Enhance server-rendered Jessages; never remove the baseline. */
import { parseHTML } from '../../enhance/fragments.js';
import { registerAppWorker } from '../../enhance/worker.js';
import '../../components/post-card/index.js';
import '../../components/post-like/index.js';
import '../../components/post-composer/index.js';
import '../../components/compose-dialog/index.js';
import '../../components/image-carousel/index.js';
import '../../components/image-thumbnail/index.js';
import '../../components/relative-time/index.js';
import { composerKind, composerLabels } from '../../../shared/messages/composer.js';
import { EXIF_HEADER_READ_BYTES, extractImageMetadata, formatPhotoExifItems } from '../../../shared/media/exif.js';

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
 * Applies Jessages-specific titles, labels, hints, and submit copy whenever the shared `<compose-dialog>` opens.
 * @listens compose-open - Updates composer headings, aria labels, placeholders, hints, and submit button text for post, reply, or message mode.
 */
export class MessagesComposeBridge extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		this.addEventListener('compose-open', (event) => {
			if (!(event instanceof CustomEvent) || !event.detail) { return; }
			const { mode, senderName, dialog } = event.detail;
			if (!(dialog instanceof HTMLDialogElement)) { return; }
			const kind = composerKind(this.hasAttribute('data-owner'), mode === 'reply');
			const labels = composerLabels(kind, senderName);
			const title = dialog.querySelector('#compose-dialog-title');
			if (title) { title.textContent = labels.title; }
			const form = dialog.querySelector('form[data-composer]');
			if (!(form instanceof HTMLFormElement)) { return; }
			form.setAttribute('aria-label', labels.ariaLabel);
			const textarea = form.querySelector('textarea');
			if (textarea) {
				textarea.placeholder = labels.cta;
				const [label] = textarea.labels;
				if (label) { label.textContent = labels.cta; }
			}
			const submit = form.querySelector('[data-composer-submit]');
			if (submit) { submit.textContent = labels.submitLabel; }
			const hint = form.querySelector('p[id$="-message-hint"]');
			if (hint) { hint.textContent = labels.hint; }
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

/**
 * Upgrades a server-rendered YouTube link facade into an inline privacy-enhanced player on click.
 * @attr {string} data-video-id - 11-character YouTube video identifier.
 * @attr {string} data-embed-src - Validated `youtube-nocookie.com` embed URL loaded only after interaction.
 * @attr {string} data-video-title - Accessible title applied to the inserted `<iframe>`.
 * @markup data-youtube-facade - Fallback link replaced with a native play button on upgrade.
 */
export class YouTubeEmbed extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		if (this.hasAttribute('data-active')) { return; }
		const embedSrc = this.dataset.embedSrc ?? '';
		if (!embedSrc.startsWith('https://www.youtube-nocookie.com/embed/')) { return; }
		const { signal } = (this.#connection = new AbortController());
		let facade = this.querySelector('a[data-youtube-facade], button[data-youtube-facade]');
		if (facade instanceof HTMLAnchorElement) {
			const button = document.createElement('button');
			button.type = 'button';
			button.setAttribute('data-youtube-facade', '');
			button.append(...facade.childNodes);
			facade.replaceWith(button);
			facade = button;
		}
		if (!(facade instanceof HTMLButtonElement)) { return; }
		facade.addEventListener('click', () => {
			if (this.hasAttribute('data-active')) { return; }
			const iframe = document.createElement('iframe');
			iframe.src = embedSrc;
			iframe.title = this.dataset.videoTitle || 'YouTube video player';
			iframe.width = '560';
			iframe.height = '315';
			iframe.referrerPolicy = 'strict-origin-when-cross-origin';
			iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
			iframe.allowFullscreen = true;
			this.setAttribute('data-active', '');
			this.replaceChildren(iframe);
			iframe.focus();
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

/** @param {Element} list */
function threadSignature(list) {
	const clone = list.cloneNode(true);
	if (clone instanceof Element) {
		for (const embed of clone.querySelectorAll('youtube-embed')) {
			embed.removeAttribute('data-active');
			embed.replaceChildren();
		}
		for (const relative of clone.querySelectorAll('relative-time')) {
			const time = relative.querySelector('time');
			const datetime = relative.getAttribute('datetime') ?? time?.getAttribute('datetime') ?? '';
			relative.replaceChildren(datetime);
		}
		return clone.innerHTML;
	}
	return list.innerHTML;
}

/** @param {Element} element */
function hasActiveMedia(element) {
	if (element.querySelector('youtube-embed[data-active]')) { return true; }
	return Array.from(element.querySelectorAll('video')).some((video) => {
		return !video.paused && !video.ended;
	});
}

/**
 * Update metadata and owner moderation controls on a message whose media player must stay mounted.
 * @param {Element} existing
 * @param {Element} nextItem
 */
function syncActiveMessageMetadata(existing, nextItem) {
	const existingArticle = existing.querySelector('article');
	const nextArticle = nextItem.querySelector('article');
	if (!existingArticle || !nextArticle) { return; }
	const existingMeta = existingArticle.querySelector('p[data-message-meta]');
	const nextMeta = nextArticle.querySelector('p[data-message-meta]');
	if (existingMeta && nextMeta) {
		existingMeta.replaceWith(nextMeta);
	}
	const existingForm = existingArticle.querySelector('form');
	const nextForm = nextArticle.querySelector('form');
	if (existingForm && nextForm) {
		existingForm.replaceWith(nextForm);
	} else if (existingForm) {
		existingForm.remove();
	} else if (nextForm) {
		existingArticle.append(nextForm);
	}
}

/**
 * Reconcile thread list items by message ID so background refreshes do not reload active embeds or videos.
 * @param {Element} current
 * @param {Element} next
 */
function reconcileThreadMessages(current, next) {
	const nextItems = Array.from(next.children);
	const nextIds = new Set(nextItems.map((item) => { return item.getAttribute('data-message-id'); }).filter(Boolean));
	/** @type {Map<string, Element>} */
	const existingById = new Map();
	for (const item of Array.from(current.children)) {
		const id = item.getAttribute('data-message-id');
		if (!id || !nextIds.has(id)) {
			if (!hasActiveMedia(item)) { item.remove(); }
			continue;
		}
		existingById.set(id, item);
	}
	/** @type {Element | null} */
	let anchor = null;
	for (const nextItem of nextItems) {
		const id = nextItem.getAttribute('data-message-id');
		const existing = id ? existingById.get(id) : undefined;
		if (existing) {
			if (threadSignature(existing) !== threadSignature(nextItem)) {
				if (hasActiveMedia(existing)) {
					syncActiveMessageMetadata(existing, nextItem);
				} else {
					existing.replaceWith(nextItem);
					anchor = nextItem;
					continue;
				}
			}
			anchor = existing;
		} else if (anchor) {
			anchor.after(nextItem);
			anchor = nextItem;
		} else {
			current.prepend(nextItem);
			anchor = nextItem;
		}
	}
}

/**
 * Polls a conversation thread in the background and updates messages on push notifications.
 * @markup data-poll - Anchor supplying the fragment URL used to refresh the thread.
 * @markup data-message-id - Message list item identifier used to preserve active media players across updates.
 * @markup data-message-meta - Metadata paragraph updated in place while a message player stays mounted.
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
			if (!next || !current || threadSignature(next) === threadSignature(current) || this.querySelector('a[data-poll]')?.getAttribute('href') !== link.getAttribute('href')) { return; }
			if (!signal.aborted && this.isConnected) {
				reconcileThreadMessages(current, next);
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

/**
 * Previews non-GPS camera and capture-date EXIF fields extracted from a selected photo before submission.
 * @listens composer-file-change - Inspects the selected image header and updates the EXIF preview status text.
 * @markup data-exif-preview - Status region displaying the detected non-GPS photo metadata summary.
 */
export class MessageExifControl extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const input = this.querySelector('input[type="file"][name="media"]');
		const preview = this.querySelector('[data-exif-preview]');
		if (!(input instanceof HTMLInputElement) || !(preview instanceof HTMLElement)) { return; }

		this.addEventListener('composer-file-change', async (event) => {
			if (!(event instanceof CustomEvent) || !event.detail) { return; }
			const file = event.detail.file instanceof File ? event.detail.file : null;
			if (!file || event.detail.error || !file.type.toLowerCase().startsWith('image/')) {
				preview.textContent = '';
				preview.hidden = true;
				return;
			}
			try {
				const meta = extractImageMetadata(await file.slice(0, EXIF_HEADER_READ_BYTES).arrayBuffer());
				if (signal.aborted || !this.isConnected || input.files?.[0] !== file) { return; }
				const items = formatPhotoExifItems(meta.exif);
				preview.textContent = items.length > 0
					? `Detected photo details: ${items.map((item) => { return item.text; }).join(' · ')}`
					: 'No camera or capture-date details found in this photo.';
				preview.hidden = false;
			} catch {
				if (signal.aborted || !this.isConnected || input.files?.[0] !== file) { return; }
				preview.textContent = '';
				preview.hidden = true;
			}
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

if (!customElements.get('message-share')) { customElements.define('message-share', MessageShare); }
if (!customElements.get('message-exif-control')) { customElements.define('message-exif-control', MessageExifControl); }
if (!customElements.get('messages-compose-bridge')) { customElements.define('messages-compose-bridge', MessagesComposeBridge); }
if (!customElements.get('youtube-embed')) { customElements.define('youtube-embed', YouTubeEmbed); }
if (!customElements.get('message-thread')) { customElements.define('message-thread', MessageThread); }
