/** Full-screen modal image lightbox with carousel navigation, EXIF caption, Back/Forward history, and View Transition zoom. */
import { triggerItemId, createLightboxHistory } from './history.js';

const VT_NAME = 'lightbox-image';
const SWIPE_THRESHOLD_PX = 48;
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
 * Return all lightbox triggers belonging to the same `[data-lightbox-gallery]` as `trigger`.
 * @param {HTMLAnchorElement} trigger
 * @returns {HTMLAnchorElement[]}
 */
function galleryForTrigger(trigger) {
	const gallery = trigger.closest('[data-lightbox-gallery]');
	if (!gallery) { return [trigger]; }
	return Array.from(gallery.querySelectorAll('a[data-lightbox-trigger]'))
		.filter((el) => { return el instanceof HTMLAnchorElement; });
}

/**
 * Ensure a slide's inline carousel track reveals `trigger` before closing the dialog so
 * focus restoration and closing View Transitions target a visible thumbnail.
 * @param {HTMLAnchorElement | null} trigger
 */
function revealTriggerInCarousel(trigger) {
	if (!trigger) { return; }
	const track = trigger.closest('[data-carousel-track]');
	const slide = trigger.closest('[data-carousel-slide]');
	if (!(track instanceof HTMLElement) || !(slide instanceof HTMLElement)) { return; }
	const firstSlide = track.querySelector('[data-carousel-slide]');
	const baseLeft = firstSlide instanceof HTMLElement ? firstSlide.offsetLeft : 0;
	const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
	const slideStart = slide.offsetLeft - baseLeft;
	const slideEnd = slideStart + slide.offsetWidth;
	if (slideStart >= track.scrollLeft && slideEnd <= track.scrollLeft + track.clientWidth) {
		return;
	}
	const targetLeft = Math.min(Math.max(0, slideStart), maxScroll);
	track.scrollTo({ left: targetLeft, behavior: 'instant' });
}

/**
 * Manage dialog presentation, carousel state, image decoding, View Transition animation, and focus restoration.
 * Only two state slots exist: `pending` cancels superseded async opens/closes, and `presented`
 * tracks the currently committed open dialog so open/close events strictly alternate.
 * @param {{ dialog: HTMLDialogElement, img: HTMLImageElement, caption: HTMLElement | null, prevButton: HTMLButtonElement | null, nextButton: HTMLButtonElement | null, counter: HTMLElement | null, markers: HTMLElement | null, status: HTMLElement | null, isConnected: () => boolean, onOpen: (id: string, trigger: HTMLAnchorElement) => void, onClose: (id: string) => void }} options
 */
function createLightboxPresenter({
	dialog,
	img,
	caption,
	prevButton,
	nextButton,
	counter,
	markers,
	status,
	isConnected,
	onOpen,
	onClose,
}) {
	/** @type {AbortController | null} */
	let pending = null;
	/** @type {{ id: string, trigger: HTMLAnchorElement } | null} */
	let presented = null;
	/** @type {HTMLAnchorElement[]} */
	let currentGallery = [];
	let currentIndex = -1;

	const nextOp = () => {
		pending?.abort();
		clearVtNames(document);
		const op = new AbortController();
		pending = op;
		return () => {
			return !op.signal.aborted && isConnected();
		};
	};

	/**
	 * Synchronize carousel controls, active marker, counter, and optional status announcement.
	 * @param {HTMLAnchorElement} trigger
	 * @param {{ announce?: boolean }} [options]
	 */
	const syncCarousel = (trigger, { announce = false } = {}) => {
		const items = galleryForTrigger(trigger);
		const index = items.indexOf(trigger);
		currentGallery = items;
		currentIndex = index;
		const isGallery = items.length > 1 && index >= 0;
		dialog.toggleAttribute('data-lightbox-carousel', isGallery);

		if (!isGallery) {
			if (prevButton) {
				prevButton.hidden = true;
				prevButton.disabled = true;
			}
			if (nextButton) {
				nextButton.hidden = true;
				nextButton.disabled = true;
			}
			if (counter) {
				counter.hidden = true;
				counter.textContent = '';
			}
			if (markers) {
				markers.hidden = true;
				markers.replaceChildren();
			}
			if (status) {
				status.textContent = '';
			}
			return;
		}

		const atStart = index <= 0;
		const atEnd = index >= items.length - 1;
		// Redirect focus before disabling so keyboard users never lose focus inside the dialog.
		if (atStart && prevButton && document.activeElement === prevButton && nextButton) {
			nextButton.focus();
		} else if (atEnd && nextButton && document.activeElement === nextButton && prevButton) {
			prevButton.focus();
		}

		if (prevButton) {
			prevButton.hidden = false;
			prevButton.disabled = atStart;
		}
		if (nextButton) {
			nextButton.hidden = false;
			nextButton.disabled = atEnd;
		}
		if (counter) {
			counter.hidden = false;
			counter.textContent = `${index + 1} / ${items.length}`;
		}
		if (markers) {
			markers.hidden = false;
			const existing = Array.from(markers.querySelectorAll('button[data-lightbox-marker]'));
			if (existing.length !== items.length) {
				markers.replaceChildren(...items.map((_, i) => {
					const dot = document.createElement('button');
					dot.type = 'button';
					dot.setAttribute('data-lightbox-marker', String(i));
					dot.setAttribute('aria-label', `Go to image ${i + 1} of ${items.length}`);
					return dot;
				}));
			}
			const buttons = markers.querySelectorAll('button[data-lightbox-marker]');
			buttons.forEach((button, i) => {
				if (i === index) {
					button.setAttribute('aria-current', 'true');
				} else {
					button.removeAttribute('aria-current');
				}
			});
		}
		if (announce && status) {
			status.textContent = `Image ${index + 1} of ${items.length}`;
		}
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
		currentGallery = [];
		currentIndex = -1;
		dialog.removeAttribute('data-lightbox-carousel');
		if (caption) {
			caption.replaceChildren();
			caption.hidden = true;
		}
		if (prevButton) { prevButton.hidden = true; }
		if (nextButton) { nextButton.hidden = true; }
		if (counter) {
			counter.hidden = true;
			counter.textContent = '';
		}
		if (markers) {
			markers.hidden = true;
			markers.replaceChildren();
		}
		if (status) { status.textContent = ''; }
	};

	/**
	 * @param {HTMLAnchorElement} trigger
	 * @param {{ animate?: boolean, announce?: boolean, onReady?: (id: string) => void }} [options]
	 */
	const open = async (trigger, { animate = true, announce = false, onReady } = {}) => {
		const sourceImg = trigger.querySelector('img');
		if (!(sourceImg instanceof HTMLImageElement)) { return; }
		const id = triggerItemId(trigger);
		const isCurrent = nextOp();
		if (dialog.open && presented?.trigger === trigger && presented.id === id) {
			syncCarousel(trigger, { announce: false });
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

		const wasOpen = dialog.open;
		onReady?.(id);

		const commit = () => {
			if (!isCurrent()) { return false; }
			const wasSame = dialog.open && presented?.id === id;
			if (presented && !wasSame) { onClose(presented.id); }
			if (!dialog.open) { dialog.showModal(); }
			presented = { id, trigger };
			syncCarousel(trigger, { announce });
			if (!wasSame) { onOpen(id, trigger); }
			return true;
		};

		if (!wasOpen && animate && canAnimateViewTransition() && isInViewport(sourceImg)) {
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
				revealTriggerInCarousel(closing.trigger);
				if (closing.trigger.isConnected) { closing.trigger.focus(); }
			}
			return;
		}

		const closingTrigger = presented?.trigger ?? null;
		revealTriggerInCarousel(closingTrigger);
		const sourceImg = closingTrigger?.querySelector('img') ?? null;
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
		revealTriggerInCarousel(closing.trigger);
		if (closing.trigger.isConnected) { closing.trigger.focus(); }
		return closing.id;
	};

	const destroy = () => {
		pending?.abort();
		pending = null;
		presented = null;
		currentGallery = [];
		currentIndex = -1;
		clearVtNames(document);
	};

	return {
		isOpen: () => { return dialog.open; },
		activeId: () => { return presented?.id ?? ''; },
		currentIndex: () => { return currentIndex; },
		gallerySize: () => { return currentGallery.length; },
		triggerAt: (/** @type {number} */ index) => { return currentGallery[index] ?? null; },
		open,
		close,
		handleNativeClose,
		destroy,
	};
}

/**
 * Upgrades linked images inside its scope into a full-width modal lightbox with optional
 * multi-image carousel navigation, EXIF captions, light-dismiss, Back/Forward history,
 * and View Transition zoom.
 * @attr {string} [scope] - Optional CSS selector for the click delegation container. Defaults to the nearest `[data-messages]`, `[data-rainbow]`, or `main` ancestor, falling back to `document`.
 * @fires {CustomEvent<{ id: string, trigger: HTMLAnchorElement, dialog: HTMLDialogElement }>} lightbox-open - Bubbles and is composed. Dispatched when the lightbox opens.
 * @fires {CustomEvent<{ id: string, dialog: HTMLDialogElement }>} lightbox-close - Bubbles and is composed. Dispatched when the lightbox closes.
 * @markup data-lightbox-gallery - Optional container grouping multiple `[data-lightbox-item]` images into a navigable lightbox carousel.
 * @markup data-lightbox-item - Figure wrapper identifying an expandable image and matching its URL hash target.
 * @markup data-lightbox-trigger - Anchor wrapping the inline image; links to the figure ID for zero-JS `:target` fallback.
 * @markup data-lightbox-exif - Optional caption inside the figure copied into the modal lightbox when opened.
 * @markup data-lightbox-dialog - Native modal `<dialog>` element rendering the enlarged image and backdrop.
 * @markup data-lightbox-toolbar - Top bar inside the modal dialog holding the optional slide counter and Close button.
 * @markup data-lightbox-stage - Main modal area holding Previous/Next controls and the active figure.
 * @markup data-lightbox-image - Target `<img>` element inside the modal dialog.
 * @markup data-lightbox-caption - Target `<figcaption>` element inside the modal dialog.
 * @markup data-lightbox-close - Button closing the modal dialog (or fallback link inside `:target` figures).
 * @markup data-lightbox-prev - Button stepping to the previous gallery image (or fallback link inside `:target` figures).
 * @markup data-lightbox-next - Button stepping to the next gallery image (or fallback link inside `:target` figures).
 * @markup data-lightbox-counter - Slide position indicator (such as `2 / 3`) shown for multi-image galleries.
 * @markup data-lightbox-markers - Marker navigation container with one button per gallery image.
 * @markup data-lightbox-status - Visually hidden polite live region announcing slide changes.
 * @cssprop --image-lightbox-backdrop - Translucent backdrop color behind the enlarged image.
 * @cssprop --image-lightbox-surface - Background color for the caption panel, controls, and Close button.
 * @cssprop --image-lightbox-text - Primary text color inside the lightbox overlay.
 * @cssprop --image-lightbox-muted - Secondary text color for EXIF metadata items.
 * @cssprop --image-lightbox-border - Border color for the caption panel, controls, and Close button.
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
		const prevButton = dialog?.querySelector('button[data-lightbox-prev]');
		const nextButton = dialog?.querySelector('button[data-lightbox-next]');
		const counter = dialog?.querySelector('[data-lightbox-counter]');
		const markers = dialog?.querySelector('[data-lightbox-markers]');
		const status = dialog?.querySelector('[data-lightbox-status]');
		const stage = dialog?.querySelector('[data-lightbox-stage]');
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
			prevButton: prevButton instanceof HTMLButtonElement ? prevButton : null,
			nextButton: nextButton instanceof HTMLButtonElement ? nextButton : null,
			counter: counter instanceof HTMLElement ? counter : null,
			markers: markers instanceof HTMLElement ? markers : null,
			status: status instanceof HTMLElement ? status : null,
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

		/** @param {number} index */
		const navigateTo = (index) => {
			const count = presenter.gallerySize();
			if (count <= 1 || index < 0 || index >= count || index === presenter.currentIndex()) { return; }
			const target = presenter.triggerAt(index);
			if (!target) { return; }
			void presenter.open(target, {
				animate: false,
				announce: true,
				onReady: (id) => { historyTracker.push(id); },
			});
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

		if (prevButton instanceof HTMLButtonElement) {
			prevButton.addEventListener('click', () => {
				navigateTo(presenter.currentIndex() - 1);
			}, { signal });
		}

		if (nextButton instanceof HTMLButtonElement) {
			nextButton.addEventListener('click', () => {
				navigateTo(presenter.currentIndex() + 1);
			}, { signal });
		}

		if (markers instanceof HTMLElement) {
			markers.addEventListener('click', (event) => {
				if (!(event.target instanceof Element)) { return; }
				const dot = event.target.closest('button[data-lightbox-marker]');
				if (!(dot instanceof HTMLButtonElement)) { return; }
				const index = Number(dot.getAttribute('data-lightbox-marker'));
				if (Number.isInteger(index)) {
					navigateTo(index);
				}
			}, { signal });
		}

		dialog.addEventListener('keydown', (event) => {
			if (!presenter.isOpen() || presenter.gallerySize() <= 1 || event.altKey || event.ctrlKey || event.metaKey) { return; }
			if (event.key === 'ArrowLeft') {
				event.preventDefault();
				navigateTo(presenter.currentIndex() - 1);
			} else if (event.key === 'ArrowRight') {
				event.preventDefault();
				navigateTo(presenter.currentIndex() + 1);
			} else if (event.key === 'Home') {
				event.preventDefault();
				navigateTo(0);
			} else if (event.key === 'End') {
				event.preventDefault();
				navigateTo(presenter.gallerySize() - 1);
			}
		}, { signal });

		// Touch swipe left/right on the stage switches gallery images without interfering with mouse selection.
		if (stage instanceof HTMLElement) {
			/** @type {{ x: number, y: number, id: number } | null} */
			let swipeStart = null;
			stage.addEventListener('pointerdown', (event) => {
				if (event.pointerType !== 'touch' || presenter.gallerySize() <= 1) { return; }
				if (event.target instanceof Element && event.target.closest('[data-lightbox-prev], [data-lightbox-next], [data-lightbox-caption]')) { return; }
				swipeStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
			}, { signal });
			stage.addEventListener('pointerup', (event) => {
				if (!swipeStart || event.pointerId !== swipeStart.id) { return; }
				const dx = event.clientX - swipeStart.x;
				const dy = event.clientY - swipeStart.y;
				swipeStart = null;
				if (Math.abs(dx) > SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
					navigateTo(presenter.currentIndex() + (dx < 0 ? 1 : -1));
				}
			}, { signal });
			stage.addEventListener('pointercancel', () => {
				swipeStart = null;
			}, { signal });
		}

		// Require both press and release outside the image, caption, and controls
		// so clicking the image or dragging/selecting caption text never dismisses.
		/** @param {EventTarget | null} target */
		const isOutsideContent = (target) => {
			return !(target instanceof Element)
				|| !target.closest('[data-lightbox-image], [data-lightbox-caption], [data-lightbox-close], [data-lightbox-prev], [data-lightbox-next], [data-lightbox-markers], [data-lightbox-counter]');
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
			void presenter.open(trigger, {
				animate: !presenter.isOpen(),
				announce: presenter.isOpen(),
			});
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
