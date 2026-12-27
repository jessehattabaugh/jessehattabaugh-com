/** Progressive enhancement for post and message composer forms with local media preview and upload progress. */

const DEFAULT_ACCEPT_TYPES = [
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/gif',
	'video/mp4',
	'video/webm',
	'video/quicktime',
];
const DEFAULT_MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
const DEFAULT_MAX_VIDEO_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_RAW_VIDEO_BYTES = 90 * 1024 * 1024;
const DEFAULT_MAX_VIDEO_SECONDS = 60;
const DEFAULT_ERROR_SELECTOR = '#compose-error, #messages-error, [data-form-error]';

/** @param {number} bytes @param {number} [digits] */
function formatMegabytes(bytes, digits) {
	const size = bytes / (1024 * 1024);
	return `${digits === undefined ? size : size.toFixed(digits)} MB`;
}

/** @param {number} seconds */
function formatDuration(seconds) {
	const minutes = seconds / 60;
	if (Number.isInteger(minutes)) { return `${minutes} minute${minutes === 1 ? '' : 's'}`; }
	return `${seconds} second${seconds === 1 ? '' : 's'}`;
}

/** @param {Element} target @param {string} markup */
function setHTML(target, markup) {
	const element = /** @type {Element & { setHTMLUnsafe?: (html: string) => void }} */ (target);
	if (typeof element.setHTMLUnsafe === 'function') {
		element.setHTMLUnsafe(markup);
		return;
	}
	target.innerHTML = markup;
}

/** @param {string} markup @returns {Document} */
function parseHTML(markup) {
	const ctor = /** @type {typeof Document & { parseHTMLUnsafe?: (html: string) => Document }} */ (Document);
	return typeof ctor.parseHTMLUnsafe === 'function'
		? ctor.parseHTMLUnsafe(markup)
		: new DOMParser().parseFromString(markup, 'text/html');
}

/** @param {string | null} raw @param {number} fallback */
function parsePositiveInt(raw, fallback) {
	const parsed = Number.parseInt(raw ?? '', 10);
	return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Enhances a composer form with local image/video previews, clipboard image paste,
 * pre-upload validation, duplicate-submit locking, and live upload/conversion progress via `<progress>`.
 * Falls back to native form submission when JavaScript is unavailable.
 * @attr {string} [accept-types] - Comma-separated list of allowed MIME types. Defaults to JPEG, PNG, WebP, GIF, MP4, WebM, and QuickTime MOV.
 * @attr {number} [max-image-bytes=2097152] - Stored image size threshold above which the server compresses the image.
 * @attr {number} [max-raw-image-bytes=20971520] - Maximum raw image upload size accepted in bytes.
 * @attr {number} [max-video-bytes=10485760] - Stored video size threshold above which the server transcodes the clip.
 * @attr {number} [max-raw-video-bytes=94371840] - Maximum raw video upload size accepted in bytes.
 * @attr {number} [max-video-seconds=60] - Maximum duration in seconds for videos larger than `max-video-bytes`.
 * @attr {string} [error-selector=#compose-error, #messages-error, [data-form-error]] - Selector for extracting server validation messages from 4xx HTML fragments.
 * @fires {CustomEvent<{ file: File | null, error: string | null }>} composer-file-change - Dispatched whenever the selected attachment changes, pastes, clears, or resets.
 * @fires {CustomEvent<{ responseUrl: string | null }>} composer-submit-success - Dispatched after a successful fragment swap response.
 * @markup data-composer - Child `<form>` enhanced by the element.
 * @markup data-media-input - File `<input>` for attaching photos or videos.
 * @markup data-media-preview - Container where the local image or video preview is rendered.
 * @markup data-media-alt - Description fields shown when a valid attachment is selected.
 * @markup data-media-image-options - Image-only option fields (such as EXIF publication controls) shown when a valid image is selected.
 * @markup data-remove-media - Button clearing the selected or pasted attachment.
 * @markup data-upload-progress - Wrapper revealed while uploading or converting media.
 * @markup data-upload-label - Label associated with the `<progress>` indicator.
 * @markup data-upload-status - Polite live region reporting percentage and conversion status.
 * @markup data-client-error - Inline alert region for instant client-side or edge upload errors.
 * @cssprop --post-composer-accent - Color for the media trigger icon and focus outlines.
 * @cssprop --post-composer-accent-subtle - Hover tint behind the media trigger icon.
 * @cssprop --post-composer-muted - Text color for hints and upload status messages.
 */
export class PostComposer extends HTMLElement {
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

		const acceptRaw = (this.getAttribute('accept-types') ?? '').trim();
		const allowedList = acceptRaw
			? acceptRaw.split(',').map((item) => { return item.trim().toLowerCase(); }).filter(Boolean)
			: DEFAULT_ACCEPT_TYPES;
		const allowedImages = new Set(allowedList.filter((mime) => { return mime.startsWith('image/'); }));
		const allowedVideos = new Set(allowedList.filter((mime) => { return mime.startsWith('video/'); }));
		const maxImageBytes = parsePositiveInt(this.getAttribute('max-image-bytes'), DEFAULT_MAX_IMAGE_BYTES);
		const maxRawImageBytes = parsePositiveInt(this.getAttribute('max-raw-image-bytes'), DEFAULT_MAX_RAW_IMAGE_BYTES);
		const maxVideoBytes = parsePositiveInt(this.getAttribute('max-video-bytes'), DEFAULT_MAX_VIDEO_BYTES);
		const maxRawVideoBytes = parsePositiveInt(this.getAttribute('max-raw-video-bytes'), DEFAULT_MAX_RAW_VIDEO_BYTES);
		const maxVideoSeconds = parsePositiveInt(this.getAttribute('max-video-seconds'), DEFAULT_MAX_VIDEO_SECONDS);
		const errorSelector = (this.getAttribute('error-selector') ?? '').trim() || DEFAULT_ERROR_SELECTOR;

		const photoUploadLabel = formatMegabytes(maxRawImageBytes);
		const videoUploadLabel = formatMegabytes(maxRawVideoBytes);
		const videoLabel = formatMegabytes(maxVideoBytes);
		const durationLabel = formatDuration(maxVideoSeconds);
		const imageOnly = allowedVideos.size === 0;
		const photoChoice = `a JPEG, PNG, WebP, or GIF photo up to ${photoUploadLabel}`;
		const videoChoice = `an MP4, WebM, or MOV video up to ${videoUploadLabel}`;
		const mediaChoice = imageOnly ? `Choose ${photoChoice}.` : `Choose ${photoChoice} or ${videoChoice}.`;
		const videoDurationRule = `Videos over ${videoLabel} must be ${durationLabel} or shorter`;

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
			if (mime && !allowedImages.has(mime) && !allowedVideos.has(mime)) {
				return mediaChoice;
			}
			if (allowedImages.has(mime) && file.size > maxRawImageBytes) {
				return `This image is ${formatMegabytes(file.size, 1)}. Choose ${photoChoice}.`;
			}
			if (allowedVideos.has(mime)) {
				if (file.size > maxRawVideoBytes) {
					return `This video is ${formatMegabytes(file.size, 1)}. Choose ${videoChoice}.`;
				}
				if (file.size > maxVideoBytes && this.#videoDuration !== null && Number.isFinite(this.#videoDuration) && this.#videoDuration > maxVideoSeconds) {
					return `This video is ${Math.ceil(this.#videoDuration)} seconds long (${formatMegabytes(file.size, 1)}). ${videoDurationRule} so the server can compress them.`;
				}
			}
			return null;
		};

		if (input instanceof HTMLInputElement && container instanceof HTMLElement) {
			const altFields = form.querySelector('[data-media-alt]');
			const imageOptions = form.querySelector('[data-media-image-options]');
			const alt = form.querySelector('input[name="alt"]');
			const remove = form.querySelector('[data-remove-media]');
			const updateAttachment = (emitChange = false) => {
				this.#revoke();
				this.#videoDuration = null;
				clearError();
				showNotice('');
				container.replaceChildren();
				container.hidden = true;
				const file = input.files?.[0];
				const validationError = validateSelectedFile(file);
				const isValidImage = Boolean(file?.size && !validationError && file.type.toLowerCase().startsWith('image/'));
				if (remove instanceof HTMLButtonElement) { remove.hidden = !file; }
				if (altFields instanceof HTMLElement) { altFields.hidden = !file?.size || Boolean(validationError); }
				if (imageOptions instanceof HTMLElement) { imageOptions.hidden = !isValidImage; }
				if (emitChange) {
					this.dispatchEvent(new CustomEvent('composer-file-change', {
						detail: { file: file?.size ? file : null, error: validationError },
						bubbles: true,
						composed: true,
					}));
				}
				if (!file?.size) { return; }
				if (validationError) {
					showError(validationError, true);
					return;
				}
				if (allowedImages.has(file.type.toLowerCase()) && file.size > maxImageBytes) {
					showNotice(`This image (${formatMegabytes(file.size, 1)}) will be compressed on the server when you post.`);
				} else if (allowedVideos.has(file.type.toLowerCase()) && file.size > maxVideoBytes) {
					showNotice(`This video (${formatMegabytes(file.size, 1)}) will be compressed to MP4 on the server when you post.`);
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
			updateAttachment(false);
			input.addEventListener('change', () => {
				if (alt instanceof HTMLInputElement) { alt.value = ''; }
				updateAttachment(true);
			}, { signal });
			remove?.addEventListener('click', () => {
				input.value = '';
				input.dispatchEvent(new Event('change', { bubbles: true }));
				input.focus();
			}, { signal });
			form.addEventListener('reset', () => { queueMicrotask(() => { updateAttachment(true); }); }, { signal });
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
						progressStatus.textContent = `${percent}% (${formatMegabytes(progressEvent.loaded, 1)} / ${formatMegabytes(progressEvent.total, 1)})`;
					}
				});

				xhr.upload.addEventListener('load', () => {
					if (progressEl instanceof HTMLProgressElement) { progressEl.removeAttribute('value'); }
					let label = 'Saving…';
					if (isVideo && file.size > maxVideoBytes) { label = 'Converting video…'; }
					if (file?.type.startsWith('image/') && file.size > maxImageBytes) { label = 'Compressing image…'; }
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
								? parseHTML(bodyText).querySelector(errorSelector)?.textContent?.trim()
								: '';
							if (reason) { fail(reason); }
							else if (xhr.status === 413) {
								fail(imageOnly
									? `The upload was too large. Choose ${photoChoice}.`
									: `The upload was too large. Choose a photo up to ${photoUploadLabel} or a video up to ${videoUploadLabel}.`);
							} else { fail(`The server rejected the request (HTTP ${xhr.status}). Please try again.`); }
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
							this.dispatchEvent(new CustomEvent('composer-submit-success', {
								detail: { responseUrl: responseUrl?.href ?? null },
								bubbles: true,
								composed: true,
							}));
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

if (!customElements.get('post-composer')) {
	customElements.define('post-composer', PostComposer);
}
