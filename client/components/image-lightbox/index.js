/** Full-screen modal image lightbox with EXIF caption, Back-button dismissal, and View Transition zoom. */

const VT_NAME = 'lightbox-image';
const dateTimeFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Remove any temporary lightbox View Transition names so pairs stay unique.
 * @param {ParentNode} root
 */
function clearVtNames(root) {
	for (const element of root.querySelectorAll('[data-lightbox-vt]')) {
		if (element instanceof HTMLElement) {
			element.style.viewTransitionName = '';
			element.removeAttribute('data-lightbox-vt');
		}
	}
}

/**
 * Assign the shared lightbox View Transition name to a single element.
 * @param {HTMLElement} element
 */
function markVtTarget(element) {
	element.setAttribute('data-lightbox-vt', '');
	element.style.viewTransitionName = VT_NAME;
}

/**
 * Check whether an element is currently visible within the viewport bounds.
 * @param {Element | null} element
 * @returns {boolean}
 */
function isInViewport(element) {
	if (!(element instanceof Element) || !element.isConnected) { return false; }
	const rect = element.getBoundingClientRect();
	return rect.width > 0
		&& rect.height > 0
		&& rect.bottom > 0
		&& rect.top < window.innerHeight
		&& rect.right > 0
		&& rect.left < window.innerWidth;
}

/** @returns {boolean} */
function canAnimateViewTransition() {
	return 'startViewTransition' in document
		&& typeof document.startViewTransition === 'function'
		&& !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Derive an aspect ratio string for CSS sizing from loaded dimensions or attributes.
 * @param {HTMLImageElement} img
 * @returns {string}
 */
function imageRatio(img) {
	if (img.naturalWidth > 0 && img.naturalHeight > 0) {
		return `${img.naturalWidth} / ${img.naturalHeight}`;
	}
	const attrW = Number(img.getAttribute('width'));
	const attrH = Number(img.getAttribute('height'));
	if (Number.isFinite(attrW) && attrW > 0 && Number.isFinite(attrH) && attrH > 0) {
		return `${attrW} / ${attrH}`;
	}
	return '1.5';
}

/**
 * Upgrade server-rendered UTC timestamps inside the cloned caption to local time.
 * @param {ParentNode} container
 */
function formatCaptionTimes(container) {
	for (const time of container.querySelectorAll('time[data-local-time="datetime"]')) {
		const iso = time.getAttribute('datetime');
		if (!iso) { continue; }
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) { continue; }
		time.textContent = dateTimeFormatter.format(date);
	}
}

/**
 * Resolve the item ID used in the URL hash for Back-button dismissal.
 * @param {HTMLAnchorElement} trigger
 * @returns {string}
 */
function triggerItemId(trigger) {
	const item = trigger.closest('[data-lightbox-item]');
	if (item?.id) { return item.id; }
	const fromAttr = item?.getAttribute('data-lightbox-item');
	if (fromAttr) { return fromAttr; }
	return trigger.hash.startsWith('#') ? trigger.hash.slice(1) : '';
}

/**
 * Locate a lightbox trigger inside `scope` matching a URL hash.
 * @param {ParentNode} scope
 * @param {string} hash
 * @returns {HTMLAnchorElement | null}
 */
function findTriggerForHash(scope, hash) {
	if (!hash || hash === '#') { return null; }
	let id = hash.slice(1);
	try {
		id = decodeURIComponent(id);
	} catch {
		return null;
	}
	if (!id) { return null; }
	const item = scope.querySelector(`[data-lightbox-item="${CSS.escape(id)}"]`);
	if (item) {
		const trigger = item.querySelector('a[data-lightbox-trigger]');
		return trigger instanceof HTMLAnchorElement ? trigger : null;
	}
	const byId = document.getElementById(id);
	if (byId && byId.hasAttribute('data-lightbox-item') && scope.contains(byId)) {
		const trigger = byId.querySelector('a[data-lightbox-trigger]');
		return trigger instanceof HTMLAnchorElement ? trigger : null;
	}
	return null;
}

/**
 * Upgrades linked images inside its scope into a full-screen modal lightbox with EXIF captions,
 * light-dismiss, a visible Close button, Back-button dismissal, and View Transition zoom.
 * @attr {string} [scope] - Optional CSS selector for the click delegation container. Defaults to the nearest `[data-messages]`, `[data-rainbow]`, or `main` ancestor, falling back to `document`.
 * @fires {CustomEvent<{ id: string, trigger: HTMLAnchorElement, dialog: HTMLDialogElement }>} lightbox-open - Bubbles and is composed. Dispatched when the lightbox opens.
 * @fires {CustomEvent<{ id: string, dialog: HTMLDialogElement }>} lightbox-close - Bubbles and is composed. Dispatched when the lightbox closes.
 * @markup data-lightbox-item - Figure wrapper identifying an expandable image and matching its URL hash target.
 * @markup data-lightbox-trigger - Anchor wrapping the inline image; links to the figure ID for zero-JS `:target` fallback.
 * @markup data-lightbox-exif - Optional caption inside the figure copied into the modal lightbox when opened.
 * @markup data-lightbox-dialog - Native modal `<dialog>` element rendering the enlarged image and backdrop.
 * @markup data-lightbox-image - Target `<img>` element inside the modal dialog.
 * @markup data-lightbox-caption - Target `<figcaption>` element inside the modal dialog.
 * @markup data-lightbox-close - Button closing the modal dialog (or fallback link inside `:target` figures).
 * @cssprop --image-lightbox-backdrop - Translucent backdrop color behind the enlarged image.
 * @cssprop --image-lightbox-surface - Background color for the caption panel and Close button.
 * @cssprop --image-lightbox-text - Primary text color inside the lightbox overlay.
 * @cssprop --image-lightbox-muted - Secondary text color for EXIF metadata items.
 * @cssprop --image-lightbox-border - Border color for the caption panel and Close button.
 * @cssprop --image-lightbox-accent - Focus indicator color inside the lightbox overlay.
 */
export class ImageLightbox extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {HTMLAnchorElement | null} */
	#activeTrigger = null;
	/** @type {string} */
	#activeId = '';
	#pushedHistory = false;
	#openSeq = 0;

	/** @internal */
	connectedCallback() {
		const dialog = this.querySelector('dialog[data-lightbox-dialog]');
		const lightboxImg = this.querySelector('img[data-lightbox-image]');
		const caption = this.querySelector('[data-lightbox-caption]');
		const closeButton = dialog?.querySelector('button[data-lightbox-close]');
		if (!(dialog instanceof HTMLDialogElement) || !(lightboxImg instanceof HTMLImageElement)) { return; }

		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const scopeSelector = (this.getAttribute('scope') ?? '').trim();
		const scope = (scopeSelector ? this.closest(scopeSelector) ?? document.querySelector(scopeSelector) : null)
			?? this.closest('[data-messages], [data-rainbow], main')
			?? document;

		/**
		 * Populate modal image and caption from the clicked figure.
		 * @param {HTMLAnchorElement} trigger
		 * @param {HTMLImageElement} sourceImg
		 */
		const populateModal = (trigger, sourceImg) => {
			const src = sourceImg.currentSrc || sourceImg.src;
			lightboxImg.src = src;
			lightboxImg.alt = sourceImg.alt;
			lightboxImg.style.setProperty('--img-ratio', imageRatio(sourceImg));

			if (caption instanceof HTMLElement) {
				const item = trigger.closest('[data-lightbox-item]');
				const exif = item?.querySelector('[data-lightbox-exif]');
				if (exif) {
					const nodes = Array.from(exif.childNodes, (node) => { return node.cloneNode(true); });
					caption.replaceChildren(...nodes);
					formatCaptionTimes(caption);
					caption.hidden = (caption.textContent ?? '').trim() === '';
				} else {
					caption.replaceChildren();
					caption.hidden = true;
				}
			}
		};

		const cleanupAfterClose = ({ restoreFocus = true, returnTrigger = this.#activeTrigger, closedId = this.#activeId, clearDom = true, emitEvent = true } = {}) => {
			if (clearDom) {
				clearVtNames(document);
				lightboxImg.removeAttribute('src');
				lightboxImg.alt = '';
				if (caption instanceof HTMLElement) {
					caption.replaceChildren();
					caption.hidden = true;
				}
			}
			if (restoreFocus && returnTrigger?.isConnected) {
				returnTrigger.focus();
			}
			if (emitEvent) {
				this.dispatchEvent(new CustomEvent('lightbox-close', {
					detail: { id: closedId, dialog },
					bubbles: true,
					composed: true,
				}));
			}
		};

		/**
		 * @param {HTMLAnchorElement} trigger
		 * @param {{ pushHistory?: boolean, animate?: boolean, fromHistory?: boolean }} [options]
		 */
		const openLightbox = async (trigger, { pushHistory = true, animate = true, fromHistory = false } = {}) => {
			const sourceImg = trigger.querySelector('img');
			if (!(sourceImg instanceof HTMLImageElement)) { return; }
			const id = triggerItemId(trigger);
			const seq = ++this.#openSeq;

			populateModal(trigger, sourceImg);
			if (!lightboxImg.complete && typeof lightboxImg.decode === 'function') {
				try {
					await lightboxImg.decode();
				} catch {
					// Continue opening even if decoding rejects (browser displays image fallback).
				}
			}
			if (seq !== this.#openSeq || signal.aborted || !this.isConnected) { return; }

			if (pushHistory && id) {
				try {
					history.pushState({ lightbox: id }, '', `#${encodeURIComponent(id)}`);
					this.#pushedHistory = true;
				} catch {
					this.#pushedHistory = false;
				}
			} else {
				this.#pushedHistory = fromHistory;
			}

			const show = () => {
				if (seq !== this.#openSeq || signal.aborted || !this.isConnected) { return false; }
				this.#activeTrigger = trigger;
				this.#activeId = id;
				if (!dialog.open) {
					dialog.showModal();
				}
				this.dispatchEvent(new CustomEvent('lightbox-open', {
					detail: { id, trigger, dialog },
					bubbles: true,
					composed: true,
				}));
				return true;
			};

			if (animate && canAnimateViewTransition() && isInViewport(sourceImg)) {
				clearVtNames(document);
				markVtTarget(sourceImg);
				try {
					const transition = document.startViewTransition(() => {
						clearVtNames(document);
						if (!show()) { return; }
						markVtTarget(lightboxImg);
					});
					transition.finished.finally(() => {
						if (seq === this.#openSeq) {
							clearVtNames(document);
						}
					}).catch(() => {});
				} catch {
					clearVtNames(document);
					show();
				}
			} else {
				show();
			}
		};

		/** @param {{ animate?: boolean }} [options] */
		const closeDialog = ({ animate = true } = {}) => {
			const closeSeq = ++this.#openSeq;
			const returnTrigger = this.#activeTrigger;
			const closedId = this.#activeId;
			// Clear active state before dialog.close() so the native close event does not emit a duplicate lightbox-close.
			this.#activeTrigger = null;
			this.#activeId = '';
			if (!dialog.open) {
				cleanupAfterClose({ restoreFocus: false, returnTrigger, closedId, clearDom: true, emitEvent: Boolean(returnTrigger) });
				return;
			}
			const sourceImg = returnTrigger?.querySelector('img') ?? null;
			if (animate && canAnimateViewTransition() && sourceImg instanceof HTMLImageElement && isInViewport(sourceImg)) {
				clearVtNames(document);
				markVtTarget(lightboxImg);
				try {
					let didClose = false;
					const transition = document.startViewTransition(() => {
						if (closeSeq !== this.#openSeq || signal.aborted || !this.isConnected) { return; }
						clearVtNames(document);
						if (dialog.open) {
							dialog.close();
							didClose = true;
						}
						markVtTarget(sourceImg);
					});
					const finishClose = () => {
						const current = closeSeq === this.#openSeq;
						cleanupAfterClose({ restoreFocus: current && didClose, returnTrigger, closedId, clearDom: current, emitEvent: didClose });
					};
					transition.finished.finally(finishClose).catch(() => {});
					return;
				} catch {
					clearVtNames(document);
				}
			}
			dialog.close();
			cleanupAfterClose({ restoreFocus: true, returnTrigger, closedId });
		};

		const requestClose = () => {
			if (!dialog.open) { return; }
			if (this.#pushedHistory) {
				this.#pushedHistory = false;
				history.back();
				return;
			}
			const activeId = this.#activeId;
			closeDialog();
			if (activeId && location.hash === `#${encodeURIComponent(activeId)}`) {
				try {
					history.replaceState(null, '', `${location.pathname}${location.search}`);
				} catch {
					// Ignore history restriction errors.
				}
			}
		};

		scope.addEventListener('click', (event) => {
			if (!(event instanceof MouseEvent) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
				return;
			}
			if (!(event.target instanceof Element)) { return; }
			const trigger = event.target.closest('a[data-lightbox-trigger]');
			if (!(trigger instanceof HTMLAnchorElement)) { return; }
			event.preventDefault();
			void openLightbox(trigger, { pushHistory: true, animate: true });
		}, { signal });

		if (closeButton instanceof HTMLButtonElement) {
			closeButton.addEventListener('click', () => {
				requestClose();
			}, { signal });
		}

		// Require both press and release outside the image, caption, and close button
		// so clicking the image or dragging/selecting caption text never dismisses.
		/** @param {EventTarget | null} target */
		const isOutsideContent = (target) => {
			return !(target instanceof Element)
				|| !target.closest('[data-lightbox-image], [data-lightbox-caption], [data-lightbox-close]');
		};
		let pressedOutside = false;
		dialog.addEventListener('pointerdown', (event) => {
			pressedOutside = event.button === 0 && isOutsideContent(event.target);
		}, { signal });
		dialog.addEventListener('pointerup', (event) => {
			if (pressedOutside && event.button === 0 && isOutsideContent(event.target)) {
				requestClose();
			}
			pressedOutside = false;
		}, { signal });

		dialog.addEventListener('cancel', (event) => {
			event.preventDefault();
			requestClose();
		}, { signal });

		// Fallback if the browser closes the dialog natively bypassing cancel (e.g. rapid Escape).
		dialog.addEventListener('close', () => {
			if (dialog.open || !this.#activeTrigger) { return; }
			const shouldPopHistory = this.#pushedHistory;
			const returnTrigger = this.#activeTrigger;
			const closedId = this.#activeId;
			this.#activeTrigger = null;
			this.#activeId = '';
			this.#pushedHistory = false;
			cleanupAfterClose({ restoreFocus: true, returnTrigger, closedId });
			if (shouldPopHistory) {
				history.back();
			}
		}, { signal });

		window.addEventListener('popstate', () => {
			const match = findTriggerForHash(scope, location.hash);
			if (!match) {
				this.#pushedHistory = false;
				closeDialog({ animate: true });
				return;
			}
			if (this.#activeTrigger !== match || !dialog.open) {
				void openLightbox(match, { pushHistory: false, animate: true, fromHistory: true });
			}
		}, { signal });

		const initialTrigger = findTriggerForHash(scope, location.hash);
		if (initialTrigger) {
			this.#pushedHistory = false;
			void openLightbox(initialTrigger, { pushHistory: false, animate: false });
		}
	}

	/** @internal */
	disconnectedCallback() {
		this.#openSeq += 1;
		this.#connection?.abort();
		this.#connection = null;
		this.#activeTrigger = null;
		this.#activeId = '';
		this.#pushedHistory = false;
		clearVtNames(document);
	}
}

if (!customElements.get('image-lightbox')) {
	customElements.define('image-lightbox', ImageLightbox);
}
