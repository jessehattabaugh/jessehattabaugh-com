/** Full-screen modal image lightbox with EXIF caption, Back-button dismissal, and View Transition zoom. */
import { triggerItemId, createLightboxHistory } from './history.js';

const VT_NAME = 'lightbox-image';
const dateTimeFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** @param {ParentNode} root */
function clearVtNames(root) {
	for (const element of root.querySelectorAll('[data-lightbox-vt]')) {
		if (element instanceof HTMLElement) {
			element.style.viewTransitionName = '';
			element.removeAttribute('data-lightbox-vt');
		}
	}
}

/** @param {HTMLElement} element */
function markVtTarget(element) {
	element.setAttribute('data-lightbox-vt', '');
	element.style.viewTransitionName = VT_NAME;
}

/** @param {Element | null} element @returns {boolean} */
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
 * Run a guarded View Transition morphing `from` to `to`, returning `false` if unavailable or throwing.
 * @param {{ from: HTMLElement, to: HTMLElement, commit: () => boolean, onSettled?: () => void, isCurrent: () => boolean }} options
 * @returns {boolean}
 */
function runViewTransition({ from, to, commit, onSettled, isCurrent }) {
	clearVtNames(document);
	markVtTarget(from);
	try {
		const transition = document.startViewTransition(() => {
			if (!isCurrent()) { return; }
			clearVtNames(document);
			if (!commit()) { return; }
			markVtTarget(to);
		});
		transition.finished.finally(() => {
			if (isCurrent()) { clearVtNames(document); }
			onSettled?.();
		}).catch(() => {});
		return true;
	} catch {
		clearVtNames(document);
		return false;
	}
}

/** @param {HTMLImageElement} img @returns {string} */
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

/** @param {ParentNode} container */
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
 * Manage dialog presentation, image decoding, View Transition animation, and focus restoration.
 * Only two state slots exist: `pending` cancels superseded async opens/closes, and `presented`
 * tracks the currently committed open dialog so open/close events strictly alternate.
 * @param {{ dialog: HTMLDialogElement, img: HTMLImageElement, caption: HTMLElement | null, isConnected: () => boolean, onOpen: (id: string, trigger: HTMLAnchorElement) => void, onClose: (id: string) => void }} options
 */
function createLightboxPresenter({ dialog, img, caption, isConnected, onOpen, onClose }) {
	/** @type {AbortController | null} */
	let pending = null;
	/** @type {{ id: string, trigger: HTMLAnchorElement } | null} */
	let presented = null;

	const nextOp = () => {
		pending?.abort();
		clearVtNames(document);
		const op = new AbortController();
		pending = op;
		return () => {
			return !op.signal.aborted && isConnected();
		};
	};

	/** @param {HTMLAnchorElement} trigger @param {HTMLImageElement} sourceImg */
	const populate = (trigger, sourceImg) => {
		img.src = sourceImg.currentSrc || sourceImg.src;
		img.alt = sourceImg.alt;
		img.style.setProperty('--img-ratio', imageRatio(sourceImg));

		if (!caption) { return; }
		const exif = trigger.closest('[data-lightbox-item]')?.querySelector('[data-lightbox-exif]');
		if (exif) {
			caption.replaceChildren(...Array.from(exif.childNodes, (node) => { return node.cloneNode(true); }));
			formatCaptionTimes(caption);
			caption.hidden = (caption.textContent ?? '').trim() === '';
		} else {
			caption.replaceChildren();
			caption.hidden = true;
		}
	};

	const clearDom = () => {
		clearVtNames(document);
		img.removeAttribute('src');
		img.alt = '';
		if (caption) {
			caption.replaceChildren();
			caption.hidden = true;
		}
	};

	/**
	 * @param {HTMLAnchorElement} trigger
	 * @param {{ animate?: boolean, onReady?: (id: string) => void }} [options]
	 */
	const open = async (trigger, { animate = true, onReady } = {}) => {
		const sourceImg = trigger.querySelector('img');
		if (!(sourceImg instanceof HTMLImageElement)) { return; }
		const id = triggerItemId(trigger);
		const isCurrent = nextOp();
		if (dialog.open && presented?.trigger === trigger && presented.id === id) {
			onReady?.(id);
			return;
		}

		populate(trigger, sourceImg);
		if (!img.complete && typeof img.decode === 'function') {
			try {
				await img.decode();
			} catch {
				// Continue opening even if decoding rejects (browser displays image fallback).
			}
		}
		if (!isCurrent()) { return; }

		onReady?.(id);

		const commit = () => {
			if (!isCurrent()) { return false; }
			const wasSame = dialog.open && presented?.id === id;
			if (presented && !wasSame) { onClose(presented.id); }
			if (!dialog.open) { dialog.showModal(); }
			presented = { id, trigger };
			if (!wasSame) { onOpen(id, trigger); }
			return true;
		};

		if (animate && canAnimateViewTransition() && isInViewport(sourceImg)) {
			if (runViewTransition({ from: sourceImg, to: img, commit, isCurrent })) { return; }
		}
		commit();
	};

	/** @param {{ animate?: boolean }} [options] */
	const close = ({ animate = true } = {}) => {
		const isCurrent = nextOp();
		if (!dialog.open) {
			clearDom();
			const closing = presented;
			presented = null;
			if (closing) {
				onClose(closing.id);
				if (closing.trigger.isConnected) { closing.trigger.focus(); }
			}
			return;
		}

		const sourceImg = presented?.trigger.querySelector('img') ?? null;
		/** @type {HTMLAnchorElement | null} */
		let returnTrigger = null;

		const commit = () => {
			if (!isCurrent() || !dialog.open) { return false; }
			const closing = presented;
			presented = null;
			returnTrigger = closing?.trigger ?? null;
			dialog.close();
			if (closing) { onClose(closing.id); }
			return true;
		};

		const finish = () => {
			if (!isCurrent()) { return; }
			clearDom();
			if (returnTrigger?.isConnected) { returnTrigger.focus(); }
		};

		if (animate && canAnimateViewTransition() && sourceImg instanceof HTMLImageElement && isInViewport(sourceImg)) {
			if (runViewTransition({ from: img, to: sourceImg, commit, onSettled: finish, isCurrent })) { return; }
		}
		if (commit()) { finish(); }
	};

	/**
	 * Handle a native dialog `close` event that bypassed `cancel` (e.g. rapid Escape).
	 * @returns {string | null}
	 */
	const handleNativeClose = () => {
		if (dialog.open || !presented) { return null; }
		nextOp();
		const closing = presented;
		presented = null;
		clearDom();
		onClose(closing.id);
		if (closing.trigger.isConnected) { closing.trigger.focus(); }
		return closing.id;
	};

	const destroy = () => {
		pending?.abort();
		pending = null;
		presented = null;
		clearVtNames(document);
	};

	return {
		isOpen: () => { return dialog.open; },
		activeId: () => { return presented?.id ?? ''; },
		open,
		close,
		handleNativeClose,
		destroy,
	};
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
	/** @type {ReturnType<typeof createLightboxHistory> | null} */
	#history = null;
	/** @type {ReturnType<typeof createLightboxPresenter> | null} */
	#presenter = null;

	/** @internal */
	connectedCallback() {
		const dialog = this.querySelector('dialog[data-lightbox-dialog]');
		const lightboxImg = this.querySelector('img[data-lightbox-image]');
		const caption = this.querySelector('[data-lightbox-caption]');
		const closeButton = dialog?.querySelector('button[data-lightbox-close]');
		if (!(dialog instanceof HTMLDialogElement) || !(lightboxImg instanceof HTMLImageElement)) { return; }

		this.#presenter?.destroy();
		this.#history?.reset();
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const scopeSelector = (this.getAttribute('scope') ?? '').trim();
		const scope = (scopeSelector ? this.closest(scopeSelector) ?? document.querySelector(scopeSelector) : null)
			?? this.closest('[data-messages], [data-rainbow], main')
			?? document;

		const historyTracker = createLightboxHistory(scope);
		const presenter = createLightboxPresenter({
			dialog,
			img: lightboxImg,
			caption: caption instanceof HTMLElement ? caption : null,
			isConnected: () => { return !signal.aborted && this.isConnected; },
			onOpen: (id, trigger) => {
				this.dispatchEvent(new CustomEvent('lightbox-open', {
					detail: { id, trigger, dialog },
					bubbles: true,
					composed: true,
				}));
			},
			onClose: (id) => {
				this.dispatchEvent(new CustomEvent('lightbox-close', {
					detail: { id, dialog },
					bubbles: true,
					composed: true,
				}));
			},
		});
		this.#history = historyTracker;
		this.#presenter = presenter;

		const requestClose = () => {
			if (!presenter.isOpen()) { return; }
			if (!historyTracker.dismiss(presenter.activeId())) {
				presenter.close({ animate: true });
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
			void presenter.open(trigger, {
				animate: true,
				onReady: (id) => { historyTracker.push(id); },
			});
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

		dialog.addEventListener('close', () => {
			const closedId = presenter.handleNativeClose();
			if (closedId !== null) {
				historyTracker.dismiss(closedId);
			}
		}, { signal });

		historyTracker.observe((trigger) => {
			if (!trigger) {
				presenter.close({ animate: true });
				return;
			}
			void presenter.open(trigger, { animate: true });
		}, signal);

		const initialTrigger = historyTracker.currentTrigger();
		if (initialTrigger) {
			void presenter.open(initialTrigger, { animate: false });
		}
	}

	/** @internal */
	disconnectedCallback() {
		this.#presenter?.destroy();
		this.#presenter = null;
		this.#history?.reset();
		this.#history = null;
		this.#connection?.abort();
		this.#connection = null;
	}
}

if (!customElements.get('image-lightbox')) {
	customElements.define('image-lightbox', ImageLightbox);
}
