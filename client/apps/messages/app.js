/** Enhance server-rendered Jessages; never remove the baseline. */
import { parseHTML, setHTML } from '../../enhance/fragments.js';
import { registerAppWorker } from '../../enhance/worker.js';

void registerAppWorker();

const POLL_WITHOUT_PUSH_MS = 15000;
const POLL_WITH_PUSH_MS = 60000;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 10 * 1024 * 1024;
const MAX_RAW_VIDEO_BYTES = 90 * 1024 * 1024;
const MAX_CONVERTIBLE_VIDEO_SECONDS = 60;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

/** @param {number} bytes */
function formatMegabytes(bytes) {
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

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
 * Shows a local preview thumbnail, validates media immediately before upload, prevents
 * duplicate submissions, and reports live upload/conversion progress via `<progress>`.
 * @markup data-media-preview - Container where the local image or video preview is rendered.
 * @markup data-media-alt - Description fields shown when a post has an attachment.
 * @markup data-remove-media - Clears the selected or pasted attachment.
 * @markup data-upload-progress - Wrapper revealed while uploading or converting media.
 * @markup data-upload-label - Label associated with the `<progress>` indicator.
 * @markup data-upload-status - Polite live region reporting percentage and conversion status.
 * @markup data-client-error - Inline alert region for instant client-side or edge upload errors.
 */
export class MessageComposer extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#objectUrl = '';
	/** @type {XMLHttpRequest | null} */
	#xhr = null;
	/** @type {number | null} */
	#videoDuration = null;

	/** @internal */
	connectedCallback() {
		const form = this.querySelector('form[data-composer]');
		if (!(form instanceof HTMLFormElement)) { return; }
		const input = form.querySelector('input[type="file"][name="media"]');
		const container = form.querySelector('[data-media-preview]');
		const progressWrap = form.querySelector('[data-upload-progress]');
		const progressEl = progressWrap?.querySelector('progress');
		const progressLabel = progressWrap?.querySelector('[data-upload-label]');
		const progressStatus = progressWrap?.querySelector('[data-upload-status]');
		const errorEl = form.querySelector('[data-client-error]');
		const dialog = form.closest('dialog');
		const closer = dialog?.querySelector('a[data-dialog-close]');
		const controls = form.querySelectorAll('button:enabled, input:enabled, textarea:enabled, select:enabled');
		const baseDescribedBy = input instanceof HTMLInputElement ? (input.getAttribute('aria-describedby') ?? '').trim() : '';
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());

		/** @param {string} message @param {boolean} [invalidFile] */
		const showError = (message, invalidFile = false) => {
			if (errorEl instanceof HTMLElement) {
				errorEl.textContent = message;
				errorEl.hidden = false;
			}
			if (invalidFile && input instanceof HTMLInputElement) {
				input.setAttribute('aria-invalid', 'true');
				if (errorEl instanceof HTMLElement && errorEl.id) {
					input.setAttribute('aria-describedby', [baseDescribedBy, errorEl.id].filter(Boolean).join(' '));
				}
			}
		};

		const clearError = () => {
			if (errorEl instanceof HTMLElement) {
				errorEl.textContent = '';
				errorEl.hidden = true;
			}
			if (input instanceof HTMLInputElement) {
				input.removeAttribute('aria-invalid');
				if (baseDescribedBy) {
					input.setAttribute('aria-describedby', baseDescribedBy);
				} else {
					input.removeAttribute('aria-describedby');
				}
			}
		};

		/** @param {string} message */
		const showNotice = (message) => {
			if (progressStatus instanceof HTMLElement) {
				progressStatus.textContent = message;
			}
			if (progressWrap instanceof HTMLElement && !this.#xhr) {
				progressWrap.hidden = !message;
				if (progressLabel instanceof HTMLElement) { progressLabel.hidden = true; }
				if (progressEl instanceof HTMLProgressElement) { progressEl.hidden = true; }
			}
		};

		/** @param {boolean} busy */
		const setBusy = (busy) => {
			for (const control of controls) { control.toggleAttribute('disabled', busy); }
			if (closer) {
				if (busy) { closer.setAttribute('aria-disabled', 'true'); }
				else { closer.removeAttribute('aria-disabled'); }
			}
		};
		dialog?.addEventListener('cancel', (event) => {
			if (this.#xhr) { event.preventDefault(); }
		}, { signal });

		const resetSubmitting = () => {
			this.#xhr = null;
			setBusy(false);
			if (progressWrap instanceof HTMLElement) { progressWrap.hidden = true; }
			if (progressLabel instanceof HTMLElement) { progressLabel.hidden = false; }
			if (progressEl instanceof HTMLProgressElement) {
				progressEl.hidden = false;
				progressEl.removeAttribute('value');
			}
			if (progressStatus instanceof HTMLElement) { progressStatus.textContent = ''; }
		};
		signal.addEventListener('abort', () => {
			this.#xhr?.abort();
			resetSubmitting();
		}, { once: true });

		/** @param {string} message */
		const fail = (message) => {
			resetSubmitting();
			showError(message);
			if (errorEl instanceof HTMLElement) {
				errorEl.tabIndex = -1;
				errorEl.focus();
			}
		};

		/** @param {File | undefined} file @returns {string | null} */
		const validateSelectedFile = (file) => {
			if (!file || file.size === 0) { return null; }
			const mime = file.type.toLowerCase();
			if (mime && !ALLOWED_IMAGE_TYPES.has(mime) && !ALLOWED_VIDEO_TYPES.has(mime)) {
				return 'Choose a JPEG, PNG, WebP, or GIF photo up to 20 MB or an MP4, WebM, or MOV video up to 90 MB.';
			}
			if (ALLOWED_IMAGE_TYPES.has(mime) && file.size > MAX_RAW_IMAGE_BYTES) {
				return `This image is ${formatMegabytes(file.size)}. Choose a JPEG, PNG, WebP, or GIF photo up to 20 MB.`;
			}
			if (ALLOWED_VIDEO_TYPES.has(mime)) {
				if (file.size > MAX_RAW_VIDEO_BYTES) {
					return `This video is ${formatMegabytes(file.size)}. Choose an MP4, WebM, or MOV video up to 90 MB.`;
				}
				if (file.size > MAX_VIDEO_BYTES && this.#videoDuration !== null && Number.isFinite(this.#videoDuration) && this.#videoDuration > MAX_CONVERTIBLE_VIDEO_SECONDS) {
					return `This video is ${Math.ceil(this.#videoDuration)} seconds long (${formatMegabytes(file.size)}). Videos over 10 MB must be 1 minute or shorter so the server can compress them.`;
				}
			}
			return null;
		};

		if (input instanceof HTMLInputElement && container instanceof HTMLElement) {
			const altFields = form.querySelector('[data-media-alt]');
			const alt = form.querySelector('input[name="alt"]');
			const remove = form.querySelector('[data-remove-media]');
			const updateAttachment = () => {
				this.#revoke();
				this.#videoDuration = null;
				clearError();
				showNotice('');
				container.replaceChildren();
				container.hidden = true;
				const file = input.files?.[0];
				const validationError = validateSelectedFile(file);
				if (remove instanceof HTMLButtonElement) { remove.hidden = !file; }
				if (altFields instanceof HTMLElement) { altFields.hidden = !file?.size || Boolean(validationError); }
				if (!file?.size) { return; }
				if (validationError) {
					showError(validationError, true);
					return;
				}
				if (ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase()) && file.size > MAX_IMAGE_BYTES) {
					showNotice(`This image (${formatMegabytes(file.size)}) will be compressed on the server when you post.`);
				} else if (ALLOWED_VIDEO_TYPES.has(file.type.toLowerCase()) && file.size > MAX_VIDEO_BYTES) {
					showNotice(`This video (${formatMegabytes(file.size)}) will be compressed to MP4 on the server when you post.`);
				}
				this.#objectUrl = URL.createObjectURL(file);
				if (file.type.startsWith('video/')) {
					const video = document.createElement('video');
					video.src = this.#objectUrl;
					video.controls = true;
					video.muted = true;
					video.playsInline = true;
					video.addEventListener('loadedmetadata', () => {
						if (input.files?.[0] !== file) { return; }
						this.#videoDuration = Number.isFinite(video.duration) ? video.duration : null;
						const metaError = validateSelectedFile(file);
						if (metaError && !this.#xhr) {
							showNotice('');
							showError(metaError, true);
						}
					}, { signal });
					container.append(video);
					container.hidden = false;
				} else if (file.type.startsWith('image/')) {
					const img = document.createElement('img');
					img.src = this.#objectUrl;
					img.alt = 'Selected media preview';
					container.append(img);
					container.hidden = false;
				}
			};
			updateAttachment();
			input.addEventListener('change', () => {
				if (alt instanceof HTMLInputElement) { alt.value = ''; }
				updateAttachment();
			}, { signal });
			remove?.addEventListener('click', () => {
				input.value = '';
				input.dispatchEvent(new Event('change', { bubbles: true }));
				input.focus();
			}, { signal });
			form.addEventListener('reset', () => { queueMicrotask(updateAttachment); }, { signal });
			form.addEventListener('paste', (event) => {
				if (event.defaultPrevented || input.disabled || !event.clipboardData || typeof DataTransfer !== 'function') { return; }
				const image = Array.from(event.clipboardData.files).find((file) => { return file.type.startsWith('image/'); });
				if (!image) { return; }
				const transfer = new DataTransfer();
				transfer.items.add(image);
				input.files = transfer.files;
				event.preventDefault();
				input.dispatchEvent(new Event('change', { bubbles: true }));
			}, { signal });
		}

		form.addEventListener('submit', (event) => {
			if (!('XMLHttpRequest' in window) || !('FormData' in window)) { return; }
			event.preventDefault();
			if (this.#xhr) { return; }
			const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
			const validationError = validateSelectedFile(file);
			if (validationError) {
				showError(validationError, true);
				if (input instanceof HTMLInputElement) { input.focus(); }
				return;
			}
			clearError();
			try {
				const formData = new FormData(form, event.submitter);
				const xhr = new XMLHttpRequest();
				this.#xhr = xhr;
				// Disabled controls are omitted from FormData, including the selected file.
				setBusy(true);
				const isVideo = file && file.type.startsWith('video/');
				if (progressWrap instanceof HTMLElement) { progressWrap.hidden = false; }
				if (progressLabel instanceof HTMLElement) {
					progressLabel.hidden = false;
					const uploadLabel = isVideo ? 'Uploading video…' : 'Uploading media…';
					progressLabel.textContent = file ? uploadLabel : 'Sending…';
				}
				if (progressEl instanceof HTMLProgressElement) {
					progressEl.hidden = false;
					progressEl.removeAttribute('value');
				}
				if (progressStatus instanceof HTMLElement) {
					progressStatus.textContent = file ? '0%' : '';
				}
				progressWrap?.scrollIntoView({ block: 'nearest' });

				const targetSelector = form.getAttribute('data-target') ?? '#main';
				const target = document.querySelector(targetSelector);
				const method = (form.getAttribute('method') ?? 'post').toUpperCase();
				const action = form.getAttribute('action') ?? location.href;
				xhr.open(method, action);
				xhr.setRequestHeader('X-Fragment', 'true');
				xhr.setRequestHeader('Accept', 'text/html');

				xhr.upload.addEventListener('progress', (progressEvent) => {
					if (!file || !(progressEl instanceof HTMLProgressElement) || !progressEvent.lengthComputable || progressEvent.total <= 0) { return; }
					progressEl.max = progressEvent.total;
					progressEl.value = progressEvent.loaded;
					const percent = Math.min(100, Math.round((progressEvent.loaded / progressEvent.total) * 100));
					if (progressStatus instanceof HTMLElement) {
						progressStatus.textContent = `${percent}% (${formatMegabytes(progressEvent.loaded)} / ${formatMegabytes(progressEvent.total)})`;
					}
				});

				xhr.upload.addEventListener('load', () => {
					if (progressEl instanceof HTMLProgressElement) { progressEl.removeAttribute('value'); }
					let label = 'Saving…';
					if (isVideo && file.size > MAX_VIDEO_BYTES) { label = 'Converting video…'; }
					if (file?.type.startsWith('image/') && file.size > MAX_IMAGE_BYTES) { label = 'Compressing image…'; }
					if (progressLabel instanceof HTMLElement) { progressLabel.textContent = label; }
					if (progressStatus instanceof HTMLElement) { progressStatus.textContent = file ? 'Upload complete.' : ''; }
				});

				xhr.addEventListener('load', async () => {
					try {
						const contentType = xhr.getResponseHeader('Content-Type') ?? '';
						const bodyText = xhr.responseText ?? '';
						const isFragment = contentType.includes('text/html') && !/<!doctype|<html[\s>]/i.test(bodyText);
						const responseUrl = xhr.responseURL ? new URL(xhr.responseURL, location.href) : null;
						const redirectedElsewhere = Boolean(responseUrl && responseUrl.origin === location.origin && responseUrl.pathname !== new URL(action, location.href).pathname);

						if (xhr.status >= 400) {
							// Keep the original form. A fragment swap would discard the file selection.
							const reason = contentType.includes('text/html')
								? parseHTML(bodyText).querySelector('#compose-error, #messages-error')?.textContent?.trim()
								: '';
							if (reason) { fail(reason); }
							else if (xhr.status === 413) { fail('The upload was too large. Choose a photo up to 20 MB or a video up to 90 MB.'); }
							else { fail(`The server rejected the request (HTTP ${xhr.status}). Please try again.`); }
							return;
						}
						if (redirectedElsewhere) {
							location.assign(responseUrl?.href ?? action);
							return;
						}
						if (!isFragment || !target) {
							location.assign(responseUrl?.href ?? action);
							return;
						}

						let swapped = false;
						const applySwap = () => {
							if (signal.aborted) { return; }
							setHTML(target, bodyText);
							if (responseUrl && responseUrl.origin === location.origin && responseUrl.href !== location.href) {
								history.pushState(null, '', responseUrl.href);
							}
							document.dispatchEvent(new Event('fragment-loaded'));
							swapped = true;
						};
						if ('startViewTransition' in document && typeof document.startViewTransition === 'function') {
							const transition = document.startViewTransition(applySwap);
							await transition.updateCallbackDone;
						} else {
							applySwap();
						}
						if (swapped) {
							const focusTarget = target.querySelector('[role="alert"]:not([hidden]), h1, h2') ?? (target instanceof HTMLElement ? target : null);
							if (focusTarget instanceof HTMLElement) {
								focusTarget.tabIndex = -1;
								focusTarget.focus();
							}
						}
						if (this.isConnected) {
							resetSubmitting();
						}
					} catch {
						if (this.isConnected) {
							fail('Could not display the server response. Please reload and check your post.');
						}
					}
				});

				xhr.addEventListener('error', () => { fail('Network error. Check your connection and try again.'); });
				xhr.addEventListener('timeout', () => { fail('The request timed out. Please try again.'); });
				xhr.addEventListener('abort', () => {
					if (!signal.aborted) { fail('The request was interrupted. Please try again.'); }
				});

				xhr.send(formData);
			} catch {
				fail('Could not start sending. Check your connection and try again.');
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

const REPLY_NON_OWNER_HINT = 'Only you and I can see this reply at first. I can publish your reply and any attachment under your name on the public feed and in RSS.';

/**
 * Populate the modal reply preview box using safe DOM nodes from a rendered post card.
 * @param {HTMLElement} contextEl
 * @param {Element} article
 * @returns {string} The target post author's display name.
 */
function populateReplyContext(contextEl, article) {
	const senderName = article.querySelector('header strong')?.textContent?.trim() ?? '';
	const avatarWrap = document.createElement('div');
	avatarWrap.setAttribute('data-reply-context-avatar', '');
	const sourceAvatar = article.querySelector('[data-post-avatar] > img, [data-post-avatar] > span:not([data-thread-line])');
	if (sourceAvatar) {
		const clonedAvatar = sourceAvatar.cloneNode(true);
		if (clonedAvatar instanceof HTMLImageElement) {
			clonedAvatar.removeAttribute('loading');
		}
		avatarWrap.append(clonedAvatar);
	}
	const threadLine = document.createElement('span');
	threadLine.setAttribute('data-reply-thread-line', '');
	threadLine.setAttribute('aria-hidden', 'true');
	avatarWrap.append(threadLine);

	const mainWrap = document.createElement('div');
	mainWrap.setAttribute('data-reply-context-main', '');
	const headerEl = document.createElement('header');
	const nameEl = document.createElement('strong');
	nameEl.textContent = senderName;
	headerEl.append(nameEl);
	const adminBadge = article.querySelector('header [data-badge="admin"]');
	if (adminBadge) {
		headerEl.append(adminBadge.cloneNode(true));
	}
	const timeEl = article.querySelector('header time');
	if (timeEl) {
		headerEl.append(timeEl.cloneNode(true));
	}
	mainWrap.append(headerEl);

	const bodyText = article.querySelector('[data-post-body]')?.textContent;
	if (bodyText) {
		const bodyEl = document.createElement('p');
		bodyEl.setAttribute('data-reply-context-body', '');
		bodyEl.textContent = bodyText;
		mainWrap.append(bodyEl);
	}

	const sourceImg = article.querySelector('figure[data-media="image"] img');
	const sourceVideo = article.querySelector('figure[data-media="video"]');
	if (sourceImg instanceof HTMLImageElement) {
		const mediaWrap = document.createElement('div');
		mediaWrap.setAttribute('data-reply-context-media', '');
		const img = document.createElement('img');
		img.src = sourceImg.currentSrc || sourceImg.src;
		img.alt = sourceImg.alt;
		const width = sourceImg.getAttribute('width');
		const height = sourceImg.getAttribute('height');
		if (width && height) {
			img.setAttribute('width', width);
			img.setAttribute('height', height);
		}
		mediaWrap.append(img);
		mainWrap.append(mediaWrap);
	} else if (sourceVideo) {
		const caption = sourceVideo.querySelector('figcaption')?.textContent?.trim();
		const mediaNote = document.createElement('p');
		mediaNote.setAttribute('data-reply-context-media', '');
		mediaNote.textContent = caption ? `Video attachment: ${caption}` : 'Video attachment';
		mainWrap.append(mediaNote);
	}

	const replyingTo = document.createElement('p');
	replyingTo.setAttribute('data-replying-to', '');
	const targetStrong = document.createElement('strong');
	targetStrong.textContent = senderName;
	replyingTo.append('Replying to ', targetStrong);
	mainWrap.append(replyingTo);

	contextEl.replaceChildren(avatarWrap, mainWrap);
	contextEl.hidden = false;
	return senderName;
}

/**
 * Clear inline validation errors shown inside the compose modal when switching modes or target posts.
 * @param {HTMLDialogElement} dialog
 */
function clearDialogErrors(dialog) {
	dialog.querySelector('#compose-error')?.remove();
	const clientError = dialog.querySelector('[data-client-error]');
	if (clientError instanceof HTMLElement) {
		clientError.textContent = '';
		clientError.hidden = true;
	}
	const textarea = dialog.querySelector('textarea');
	if (textarea instanceof HTMLTextAreaElement) {
		textarea.removeAttribute('aria-invalid');
	}
}

/**
 * Upgrades the compose dialog to a true modal and intercepts open/close/reply links to avoid a page reload.
 * @markup data-compose-trigger - Link opening the compose modal for a new post or message.
 * @markup data-reply-trigger - Post action link opening the compose modal prefilled with the target post context.
 * @markup data-reply-context - Container inside the dialog displaying the post being replied to.
 * @markup data-dialog-close - Link inside the dialog closing the modal and clearing `?compose=1` or `?replyTo=` from the URL.
 */
export class ComposeDialog extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		const dialog = this.querySelector('dialog');
		if (!(dialog instanceof HTMLDialogElement)) { return; }
		const openedOnLoad = dialog.open;
		const initialReplyTo = new URL(location.href).searchParams.get('replyTo');
		if (dialog.open && !dialog.matches(':modal')) {
			dialog.close();
			dialog.showModal();
		}
		if (dialog.open) { dialog.querySelector('textarea')?.focus(); }
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const scope = this.closest('[data-messages]') ?? document;

		/** @param {HTMLAnchorElement} trigger @param {Element} article @param {string} postId */
		const openReplyModal = (trigger, article, postId) => {
			const contextEl = dialog.querySelector('[data-reply-context]');
			const senderName = contextEl instanceof HTMLElement
				? populateReplyContext(contextEl, article)
				: (article.querySelector('header strong')?.textContent?.trim() ?? '');
			const titleEl = dialog.querySelector('#compose-dialog-title');
			if (titleEl) { titleEl.textContent = 'Reply'; }
			clearDialogErrors(dialog);
			const form = dialog.querySelector('form[data-composer]');
			if (form instanceof HTMLFormElement) {
				const replyToInput = form.querySelector('input[name="replyTo"]');
				const returnToInput = form.querySelector('input[name="returnTo"]');
				const returnPostInput = form.querySelector('input[name="returnPostId"]');
				if (replyToInput instanceof HTMLInputElement) { replyToInput.value = postId; }
				if (returnToInput instanceof HTMLInputElement) { returnToInput.value = trigger.dataset.replyReturn ?? 'feed'; }
				if (returnPostInput instanceof HTMLInputElement) { returnPostInput.value = trigger.dataset.replyReturnPost ?? ''; }
				form.setAttribute('aria-label', `Reply to ${senderName}`);
				const textarea = form.querySelector('textarea');
				if (textarea instanceof HTMLTextAreaElement) {
					textarea.placeholder = 'Write your reply';
					const label = form.querySelector(`label[for="${textarea.id}"]`);
					if (label) { label.textContent = 'Write your reply'; }
				}
				const submitBtn = form.querySelector('button[data-composer-submit]');
				if (submitBtn) { submitBtn.textContent = 'Reply'; }
				const hintEl = form.querySelector('[data-hint]');
				if (hintEl) { hintEl.textContent = REPLY_NON_OWNER_HINT; }
			}
			if (!dialog.open) { dialog.showModal(); }
			dialog.querySelector('textarea')?.focus();
		};

		const openDefaultModal = () => {
			const contextEl = dialog.querySelector('[data-reply-context]');
			if (contextEl instanceof HTMLElement) {
				contextEl.replaceChildren();
				contextEl.hidden = true;
			}
			const titleEl = dialog.querySelector('#compose-dialog-title');
			if (titleEl instanceof HTMLElement && titleEl.dataset.defaultTitle) {
				titleEl.textContent = titleEl.dataset.defaultTitle;
			}
			clearDialogErrors(dialog);
			const form = dialog.querySelector('form[data-composer]');
			if (form instanceof HTMLFormElement) {
				const replyToInput = form.querySelector('input[name="replyTo"]');
				if (replyToInput instanceof HTMLInputElement) { replyToInput.value = ''; }
				if (form.dataset.defaultAriaLabel) {
					form.setAttribute('aria-label', form.dataset.defaultAriaLabel);
				}
				const textarea = form.querySelector('textarea');
				if (textarea instanceof HTMLTextAreaElement && form.dataset.defaultCta) {
					textarea.placeholder = form.dataset.defaultCta;
					const label = form.querySelector(`label[for="${textarea.id}"]`);
					if (label) { label.textContent = form.dataset.defaultCta; }
				}
				const submitBtn = form.querySelector('button[data-composer-submit]');
				if (submitBtn && form.dataset.defaultSubmit) {
					submitBtn.textContent = form.dataset.defaultSubmit;
				}
				const hintEl = form.querySelector('[data-hint]');
				if (hintEl && form.dataset.defaultHint) {
					hintEl.textContent = form.dataset.defaultHint;
				}
			}
			if (!dialog.open) { dialog.showModal(); }
			dialog.querySelector('textarea')?.focus();
		};

		scope.addEventListener('click', (event) => {
			if (!(event instanceof MouseEvent) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) { return; }
			if (!(event.target instanceof Element)) { return; }
			const replyTrigger = event.target.closest('a[data-reply-trigger]');
			if (replyTrigger instanceof HTMLAnchorElement) {
				const article = replyTrigger.closest('article[data-post]');
				const postId = replyTrigger.dataset.replyTrigger;
				if (!article || !postId) { return; }
				event.preventDefault();
				openReplyModal(replyTrigger, article, postId);
				return;
			}
			const opener = event.target.closest('a[data-compose-trigger]');
			if (opener instanceof HTMLAnchorElement) {
				event.preventDefault();
				openDefaultModal();
				return;
			}
			const closer = event.target.closest('a[data-dialog-close]');
			if (closer instanceof HTMLAnchorElement && this.contains(closer)) {
				event.preventDefault();
				if (closer.getAttribute('aria-disabled') !== 'true') { dialog.close(); }
			}
		}, { signal });

		if (!('closedBy' in HTMLDialogElement.prototype)) {
			/** @param {PointerEvent} e */
			const outside = (e) => {
				const r = dialog.getBoundingClientRect();
				return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
			};
			let pressedOutside = false;
			dialog.addEventListener('pointerdown', (e) => {
				pressedOutside = e.target === dialog && outside(e);
			}, { signal });
			dialog.addEventListener('pointerup', (e) => {
				const closer = dialog.querySelector('a[data-dialog-close]');
				if (pressedOutside && outside(e) && closer?.getAttribute('aria-disabled') !== 'true') {
					dialog.close();
				}
				pressedOutside = false;
			}, { signal });
		}

		dialog.addEventListener('close', () => {
			if (openedOnLoad) {
				const matchingReply = initialReplyTo
					? scope.querySelector(`a[data-reply-trigger="${CSS.escape(initialReplyTo)}"]`)
					: null;
				const trigger = matchingReply ?? scope.querySelector('a[data-compose-trigger]');
				if (trigger instanceof HTMLElement) { trigger.focus(); }
			}
			const { searchParams } = new URL(location.href);
			if (searchParams.get('compose') !== '1' && !searchParams.has('replyTo')) { return; }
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
 * Enhances a post like toggle form with optimistic inline updates and a sparkle animation.
 * @markup data-like-form - Child form targeting the like endpoint.
 * @markup data-like-button - Submit button reflecting pressed state.
 * @markup data-like-count - Element displaying the post's like total.
 * @markup data-like-tooltip - Hover/focus pill showing "Like" or "Unlike".
 * @markup data-sparkle - Attribute applied briefly to trigger the CSS burst animation on like.
 */
export class MessageLike extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#inFlight = false;
	/** @type {boolean | null} */
	#queuedLiked = null;
	#sparkleTimer = 0;

	/** @internal */
	connectedCallback() {
		const form = this.querySelector('form[data-like-form]');
		if (!(form instanceof HTMLFormElement) || !('fetch' in window) || !('FormData' in window)) { return; }
		this.#connection?.abort();
		this.#inFlight = false;
		this.#queuedLiked = null;
		const { signal } = (this.#connection = new AbortController());

		form.addEventListener('submit', (event) => {
			event.preventDefault();
			const button = form.querySelector('button[data-like-button]');
			const likedInput = form.querySelector('input[name="liked"]');
			const countEl = form.querySelector('[data-like-count]');
			const tooltipEl = form.querySelector('[data-like-tooltip]');
			if (!(button instanceof HTMLButtonElement) || !(likedInput instanceof HTMLInputElement)) {
				HTMLFormElement.prototype.submit.call(form);
				return;
			}

			const prevCount = Number.parseInt(countEl?.textContent ?? '0', 10) || 0;
			const nextLiked = likedInput.value === '1';
			const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

			this.#applyState(button, likedInput, countEl, tooltipEl, nextLiked, nextCount);
			this.#setSparkle(button, nextLiked);
			this.#queuedLiked = nextLiked;
			void this.#drain(form, button, likedInput, countEl, tooltipEl, signal);
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
		this.#inFlight = false;
		this.#queuedLiked = null;
		if (this.#sparkleTimer) {
			window.clearTimeout(this.#sparkleTimer);
			this.#sparkleTimer = 0;
		}
	}

	/**
	 * Send queued like mutations one at a time, coalescing rapid toggles to the latest intent
	 * so an earlier in-flight write can never race ahead of a later one in D1.
	 * Falls back to native form submission if a fragment request fails or returns an unexpected response.
	 * @param {HTMLFormElement} form
	 * @param {HTMLButtonElement} button
	 * @param {HTMLInputElement} likedInput
	 * @param {Element | null} countEl
	 * @param {Element | null} tooltipEl
	 * @param {AbortSignal} signal
	 */
	async #drain(form, button, likedInput, countEl, tooltipEl, signal) {
		if (this.#inFlight || this.#queuedLiked === null || signal.aborted || !this.isConnected) { return; }
		this.#inFlight = true;
		const targetLiked = this.#queuedLiked;
		this.#queuedLiked = null;
		let shouldContinue = false;
		try {
			const body = new FormData(form);
			body.set('liked', targetLiked ? '1' : '0');
			const action = form.getAttribute('action') ?? location.href;
			const response = await fetch(action, {
				method: 'POST',
				body,
				headers: { 'X-Fragment': 'true', Accept: 'text/html' },
				signal,
			});
			if (signal.aborted || !this.isConnected) { return; }
			if (response.redirected) {
				location.assign(response.url);
				return;
			}
			if (!response.ok || !response.headers.get('Content-Type')?.includes('text/html')) {
				throw new Error('Like request failed');
			}
			const parsed = parseHTML(await response.text());
			if (signal.aborted || !this.isConnected) { return; }
			const nextButton = parsed.querySelector('button[data-like-button]');
			const nextInput = parsed.querySelector('input[name="liked"]');
			const nextCountEl = parsed.querySelector('[data-like-count]');
			if (!(nextButton instanceof HTMLButtonElement) || !(nextInput instanceof HTMLInputElement)) {
				throw new Error('Unexpected like response');
			}
			const confirmedLiked = nextButton.getAttribute('aria-pressed') === 'true';
			const confirmedCount = Number.parseInt(nextCountEl?.textContent ?? '0', 10) || 0;
			if (this.#queuedLiked === confirmedLiked) {
				this.#queuedLiked = null;
			}
			if (this.#queuedLiked === null) {
				this.#applyState(button, likedInput, countEl, tooltipEl, confirmedLiked, confirmedCount);
			} else {
				shouldContinue = true;
			}
		} catch {
			if (!signal.aborted && this.isConnected) {
				const fallbackLiked = this.#queuedLiked ?? targetLiked;
				this.#queuedLiked = null;
				this.#setSparkle(button, false);
				likedInput.value = fallbackLiked ? '1' : '0';
				HTMLFormElement.prototype.submit.call(form);
			}
		} finally {
			this.#inFlight = false;
			if (shouldContinue && !signal.aborted && this.isConnected) {
				void this.#drain(form, button, likedInput, countEl, tooltipEl, signal);
			}
		}
	}

	/**
	 * @param {HTMLButtonElement} button
	 * @param {HTMLInputElement} likedInput
	 * @param {Element | null} countEl
	 * @param {Element | null} tooltipEl
	 * @param {boolean} liked
	 * @param {number} count
	 */
	#applyState(button, likedInput, countEl, tooltipEl, liked, count) {
		button.setAttribute('aria-pressed', liked ? 'true' : 'false');
		likedInput.value = liked ? '0' : '1';
		if (countEl) { countEl.textContent = String(count); }
		if (tooltipEl) { tooltipEl.textContent = liked ? 'Unlike' : 'Like'; }
	}

	/** @param {HTMLButtonElement} button @param {boolean} active */
	#setSparkle(button, active) {
		if (this.#sparkleTimer) {
			window.clearTimeout(this.#sparkleTimer);
			this.#sparkleTimer = 0;
		}
		button.removeAttribute('data-sparkle');
		if (!active) { return; }
		void button.offsetWidth;
		button.setAttribute('data-sparkle', '');
		this.#sparkleTimer = window.setTimeout(() => {
			button.removeAttribute('data-sparkle');
			this.#sparkleTimer = 0;
		}, 650);
	}
}

if (!customElements.get('message-share')) { customElements.define('message-share', MessageShare); }
if (!customElements.get('message-like')) { customElements.define('message-like', MessageLike); }
if (!customElements.get('message-composer')) { customElements.define('message-composer', MessageComposer); }
if (!customElements.get('compose-dialog')) { customElements.define('compose-dialog', ComposeDialog); }
if (!customElements.get('youtube-embed')) { customElements.define('youtube-embed', YouTubeEmbed); }
if (!customElements.get('message-thread')) { customElements.define('message-thread', MessageThread); }
