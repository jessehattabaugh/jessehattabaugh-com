/** Singleton modal lightbox controller shared by all connected `<image-thumbnail lightbox>` elements. */
import { thumbnailItemId, createLightboxHistory } from './history.js';

const VT_NAME = 'lightbox-image';
const SWIPE_THRESHOLD_PX = 48;
const ICONS_URL = new URL('./icons.svg', import.meta.url).href;
const dateTimeFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Create an inline SVG `<use>` icon referencing the sibling sprite.
 * @param {'close' | 'prev' | 'next'} symbol
 * @param {number} size
 */
function createIcon(symbol, size) {
	const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	icon.setAttribute('viewBox', '0 0 24 24');
	icon.setAttribute('width', String(size));
	icon.setAttribute('height', String(size));
	icon.setAttribute('aria-hidden', 'true');
	icon.setAttribute('focusable', 'false');
	const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
	use.setAttribute('href', `${ICONS_URL}#${symbol}`);
	icon.append(use);
	return icon;
}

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
 * Return all enabled `<image-thumbnail lightbox>` elements sharing a gallery container.
 * @param {HTMLElement} thumbnail
 * @returns {HTMLElement[]}
 */
function galleryForThumbnail(thumbnail) {
	const gallery = thumbnail.closest('image-carousel, [data-lightbox-gallery]');
	if (!gallery) { return [thumbnail]; }
	return Array.from(gallery.querySelectorAll('image-thumbnail[lightbox]'))
		.filter((el) => { return el instanceof HTMLElement; });
}

/**
 * Resolve the interactive trigger inside `thumbnail`.
 * @param {HTMLElement | null} thumbnail
 * @returns {HTMLElement | null}
 */
function triggerFor(thumbnail) {
	const trigger = thumbnail?.querySelector('[data-lightbox-trigger]') ?? null;
	return trigger instanceof HTMLElement ? trigger : null;
}

/**
 * Ensure a slide's inline carousel track reveals `thumbnail` before closing the dialog so
 * focus restoration and closing View Transitions target a visible thumbnail.
 * @param {HTMLElement | null} thumbnail
 */
function revealInCarousel(thumbnail) {
	if (!thumbnail) { return; }
	const track = thumbnail.closest('[data-carousel-track]');
	const slide = thumbnail.closest('[data-carousel-slide]');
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

/** Build the singleton modal `<dialog>` element appended to `document.body`. */
function createDialogElements() {
	const dialog = document.createElement('dialog');
	dialog.setAttribute('closedby', 'any');
	dialog.setAttribute('data-lightbox-dialog', '');
	dialog.setAttribute('aria-label', 'Image viewer');

	const toolbar = document.createElement('div');
	toolbar.setAttribute('data-lightbox-toolbar', '');
	const counter = document.createElement('p');
	counter.setAttribute('data-lightbox-counter', '');
	counter.hidden = true;

	const closeButton = document.createElement('button');
	closeButton.type = 'button';
	closeButton.setAttribute('data-lightbox-close', '');
	closeButton.setAttribute('autofocus', '');
	const closeLabel = document.createElement('span');
	closeLabel.textContent = 'Close';
	closeButton.append(createIcon('close', 18), closeLabel);
	toolbar.append(counter, closeButton);

	const stage = document.createElement('div');
	stage.setAttribute('data-lightbox-stage', '');

	const prevButton = document.createElement('button');
	prevButton.type = 'button';
	prevButton.setAttribute('data-lightbox-prev', '');
	prevButton.setAttribute('aria-label', 'Previous image');
	prevButton.hidden = true;
	prevButton.append(createIcon('prev', 20));

	const figure = document.createElement('figure');
	figure.setAttribute('data-lightbox-figure', '');
	const img = document.createElement('img');
	img.setAttribute('data-lightbox-image', '');
	img.alt = '';
	const caption = document.createElement('figcaption');
	caption.setAttribute('data-lightbox-caption', '');
	caption.hidden = true;
	figure.append(img, caption);

	const nextButton = document.createElement('button');
	nextButton.type = 'button';
	nextButton.setAttribute('data-lightbox-next', '');
	nextButton.setAttribute('aria-label', 'Next image');
	nextButton.hidden = true;
	nextButton.append(createIcon('next', 20));
	stage.append(prevButton, figure, nextButton);

	const markers = document.createElement('nav');
	markers.setAttribute('data-lightbox-markers', '');
	markers.setAttribute('aria-label', 'Choose an image');
	markers.hidden = true;

	const status = document.createElement('p');
	status.className = 'sr-only';
	status.setAttribute('role', 'status');
	status.setAttribute('aria-live', 'polite');
	status.setAttribute('data-lightbox-status', '');

	dialog.append(toolbar, stage, markers, status);
	return { dialog, img, caption, closeButton, prevButton, nextButton, counter, markers, status, stage };
}

/**
 * Manage dialog presentation, carousel state, image decoding, View Transition animation, and focus restoration.
 * Only two state slots exist: `pending` cancels superseded async opens/closes, and `presented`
 * tracks the currently committed open dialog so open/close events strictly alternate.
 * @param {ReturnType<typeof createDialogElements>} elements
 */
function createLightboxPresenter(elements) {
	const { dialog, img, caption, prevButton, nextButton, counter, markers, status } = elements;
	/** @type {AbortController | null} */
	let pending = null;
	/** @type {{ id: string, thumbnail: HTMLElement } | null} */
	let presented = null;
	/** @type {HTMLElement[]} */
	let currentGallery = [];
	let currentIndex = -1;

	const nextOp = () => {
		pending?.abort();
		clearVtNames(document);
		const op = new AbortController();
		pending = op;
		return () => {
			return !op.signal.aborted && dialog.isConnected;
		};
	};

	/** @param {HTMLElement} thumbnail @param {string} id */
	const emitOpen = (thumbnail, id) => {
		thumbnail.dispatchEvent(new CustomEvent('lightbox-open', {
			detail: { id, trigger: triggerFor(thumbnail), thumbnail, dialog },
			bubbles: true,
			composed: true,
		}));
	};

	/** @param {HTMLElement} thumbnail @param {string} id */
	const emitClose = (thumbnail, id) => {
		thumbnail.dispatchEvent(new CustomEvent('lightbox-close', {
			detail: { id, thumbnail, dialog },
			bubbles: true,
			composed: true,
		}));
	};

	/**
	 * Synchronize carousel controls, active marker, counter, and optional status announcement.
	 * @param {HTMLElement} thumbnail
	 * @param {{ announce?: boolean }} [options]
	 */
	const syncCarousel = (thumbnail, { announce = false } = {}) => {
		const items = galleryForThumbnail(thumbnail);
		const index = items.indexOf(thumbnail);
		currentGallery = items;
		currentIndex = index;
		const isGallery = items.length > 1 && index >= 0;
		dialog.toggleAttribute('data-lightbox-carousel', isGallery);

		if (!isGallery) {
			prevButton.hidden = true;
			prevButton.disabled = true;
			nextButton.hidden = true;
			nextButton.disabled = true;
			counter.hidden = true;
			counter.textContent = '';
			markers.hidden = true;
			markers.replaceChildren();
			status.textContent = '';
			return;
		}

		const atStart = index <= 0;
		const atEnd = index >= items.length - 1;
		prevButton.hidden = false;
		nextButton.hidden = false;
		// Enable the destination control before moving focus so 2-image galleries transfer focus cleanly.
		if (!atStart) { prevButton.disabled = false; }
		if (!atEnd) { nextButton.disabled = false; }
		if (atStart && document.activeElement === prevButton && !atEnd) {
			nextButton.focus();
		} else if (atEnd && document.activeElement === nextButton && !atStart) {
			prevButton.focus();
		}
		prevButton.disabled = atStart;
		nextButton.disabled = atEnd;
		counter.hidden = false;
		counter.textContent = `${index + 1} / ${items.length}`;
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
		markers.querySelectorAll('button[data-lightbox-marker]').forEach((button, i) => {
			if (i === index) {
				button.setAttribute('aria-current', 'true');
			} else {
				button.removeAttribute('aria-current');
			}
		});
		if (announce) {
			status.textContent = `Image ${index + 1} of ${items.length}`;
		}
	};

	/** @param {HTMLElement} thumbnail @param {HTMLImageElement} sourceImg */
	const populate = (thumbnail, sourceImg) => {
		img.src = sourceImg.currentSrc || sourceImg.src;
		img.alt = sourceImg.alt;
		img.style.setProperty('--img-ratio', imageRatio(sourceImg));

		const exif = thumbnail.querySelector('[data-lightbox-exif]');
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
		caption.replaceChildren();
		caption.hidden = true;
		prevButton.hidden = true;
		nextButton.hidden = true;
		counter.hidden = true;
		counter.textContent = '';
		markers.hidden = true;
		markers.replaceChildren();
		status.textContent = '';
	};

	/**
	 * @param {HTMLElement} thumbnail
	 * @param {{ animate?: boolean, announce?: boolean, onReady?: (id: string) => void }} [options]
	 */
	const open = async (thumbnail, { animate = true, announce = false, onReady } = {}) => {
		const sourceImg = thumbnail.querySelector('img');
		if (!(sourceImg instanceof HTMLImageElement) || !thumbnail.hasAttribute('lightbox')) { return; }
		const id = thumbnailItemId(thumbnail);
		const isCurrent = nextOp();
		if (dialog.open && presented?.thumbnail === thumbnail && presented.id === id) {
			syncCarousel(thumbnail, { announce: false });
			onReady?.(id);
			return;
		}

		populate(thumbnail, sourceImg);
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
			if (presented && !wasSame) { emitClose(presented.thumbnail, presented.id); }
			if (!dialog.open) { dialog.showModal(); }
			presented = { id, thumbnail };
			syncCarousel(thumbnail, { announce });
			if (!wasSame) { emitOpen(thumbnail, id); }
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
				emitClose(closing.thumbnail, closing.id);
				revealInCarousel(closing.thumbnail);
				const returnTrigger = triggerFor(closing.thumbnail);
				if (returnTrigger?.isConnected) { returnTrigger.focus(); }
			}
			return;
		}

		const closingThumbnail = presented?.thumbnail ?? null;
		revealInCarousel(closingThumbnail);
		const sourceImg = closingThumbnail?.querySelector('img') ?? null;
		/** @type {HTMLElement | null} */
		let returnThumbnail = null;

		const commit = () => {
			if (!isCurrent() || !dialog.open) { return false; }
			const closing = presented;
			presented = null;
			returnThumbnail = closing?.thumbnail ?? null;
			dialog.close();
			if (closing) { emitClose(closing.thumbnail, closing.id); }
			return true;
		};

		const finish = () => {
			if (!isCurrent()) { return; }
			clearDom();
			const returnTrigger = triggerFor(returnThumbnail);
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
		emitClose(closing.thumbnail, closing.id);
		revealInCarousel(closing.thumbnail);
		const returnTrigger = triggerFor(closing.thumbnail);
		if (returnTrigger?.isConnected) { returnTrigger.focus(); }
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
		activeThumbnail: () => { return presented?.thumbnail ?? null; },
		currentIndex: () => { return currentIndex; },
		gallerySize: () => { return currentGallery.length; },
		thumbnailAt: (/** @type {number} */ index) => { return currentGallery[index] ?? null; },
		open,
		close,
		handleNativeClose,
		destroy,
	};
}

/** @type {Set<HTMLElement>} */
const connected = new Set();
/** @type {AbortController | null} */
let controller = null;
/** @type {ReturnType<typeof createLightboxHistory> | null} */
let historyTracker = null;
/** @type {ReturnType<typeof createLightboxPresenter> | null} */
let presenter = null;
/** @type {HTMLDialogElement | null} */
let dialogNode = null;

function ensureMounted() {
	if (dialogNode && presenter && historyTracker && controller) { return; }
	const elements = createDialogElements();
	const { dialog, closeButton, prevButton, nextButton, markers, stage } = elements;
	document.body.append(dialog);
	dialogNode = dialog;

	const abort = new AbortController();
	const { signal } = abort;
	controller = abort;

	const historyCtrl = createLightboxHistory();
	const presenterCtrl = createLightboxPresenter(elements);
	historyTracker = historyCtrl;
	presenter = presenterCtrl;

	const requestClose = () => {
		if (!presenterCtrl.isOpen()) { return; }
		if (!historyCtrl.dismiss(presenterCtrl.activeId())) {
			presenterCtrl.close({ animate: true });
		}
	};

	/** @param {number} index */
	const navigateTo = (index) => {
		const count = presenterCtrl.gallerySize();
		if (count <= 1 || index < 0 || index >= count || index === presenterCtrl.currentIndex()) { return; }
		const target = presenterCtrl.thumbnailAt(index);
		if (!target) { return; }
		void presenterCtrl.open(target, {
			animate: false,
			announce: true,
			onReady: (id) => { historyCtrl.push(id); },
		});
	};

	closeButton.addEventListener('click', () => {
		requestClose();
	}, { signal });

	prevButton.addEventListener('click', () => {
		navigateTo(presenterCtrl.currentIndex() - 1);
	}, { signal });

	nextButton.addEventListener('click', () => {
		navigateTo(presenterCtrl.currentIndex() + 1);
	}, { signal });

	markers.addEventListener('click', (event) => {
		if (!(event.target instanceof Element)) { return; }
		const dot = event.target.closest('button[data-lightbox-marker]');
		if (!(dot instanceof HTMLButtonElement)) { return; }
		const index = Number(dot.getAttribute('data-lightbox-marker'));
		if (Number.isInteger(index)) {
			navigateTo(index);
		}
	}, { signal });

	dialog.addEventListener('keydown', (event) => {
		if (!presenterCtrl.isOpen() || presenterCtrl.gallerySize() <= 1 || event.altKey || event.ctrlKey || event.metaKey) { return; }
		if (event.key === 'ArrowLeft') {
			event.preventDefault();
			navigateTo(presenterCtrl.currentIndex() - 1);
		} else if (event.key === 'ArrowRight') {
			event.preventDefault();
			navigateTo(presenterCtrl.currentIndex() + 1);
		} else if (event.key === 'Home') {
			event.preventDefault();
			navigateTo(0);
		} else if (event.key === 'End') {
			event.preventDefault();
			navigateTo(presenterCtrl.gallerySize() - 1);
		}
	}, { signal });

	// Touch swipe left/right on the stage switches gallery images without interfering with mouse selection.
	/** @type {{ x: number, y: number, id: number } | null} */
	let swipeStart = null;
	let pressedOutside = false;
	stage.addEventListener('pointerdown', (event) => {
		if (event.pointerType !== 'touch' || presenterCtrl.gallerySize() <= 1) { return; }
		if (event.target instanceof Element && event.target.closest('[data-lightbox-prev], [data-lightbox-next], [data-lightbox-caption]')) { return; }
		swipeStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
	}, { signal });
	stage.addEventListener('pointerup', (event) => {
		if (!swipeStart || event.pointerId !== swipeStart.id) { return; }
		const dx = event.clientX - swipeStart.x;
		const dy = event.clientY - swipeStart.y;
		swipeStart = null;
		if (Math.abs(dx) > SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
			pressedOutside = false;
			navigateTo(presenterCtrl.currentIndex() + (dx < 0 ? 1 : -1));
		}
	}, { signal });
	stage.addEventListener('pointercancel', () => {
		swipeStart = null;
	}, { signal });

	// Require both press and release outside the image, caption, and controls
	// so clicking the image or dragging/selecting caption text never dismisses.
	/** @param {EventTarget | null} target */
	const isOutsideContent = (target) => {
		return !(target instanceof Element)
			|| !target.closest('[data-lightbox-image], [data-lightbox-caption], [data-lightbox-close], [data-lightbox-prev], [data-lightbox-next], [data-lightbox-markers], [data-lightbox-counter]');
	};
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
		const closedId = presenterCtrl.handleNativeClose();
		if (closedId !== null) {
			historyCtrl.dismiss(closedId);
		}
	}, { signal });

	historyCtrl.observe((thumbnail) => {
		if (!thumbnail) {
			presenterCtrl.close({ animate: true });
			return;
		}
		void presenterCtrl.open(thumbnail, {
			animate: !presenterCtrl.isOpen(),
			announce: presenterCtrl.isOpen(),
		});
	}, signal);
}

function teardownIfEmpty() {
	if (connected.size > 0) { return; }
	presenter?.destroy();
	presenter = null;
	historyTracker?.reset();
	historyTracker = null;
	controller?.abort();
	controller = null;
	dialogNode?.remove();
	dialogNode = null;
}

/**
 * Register an enabled `<image-thumbnail lightbox>` with the shared modal viewer.
 * @param {HTMLElement} thumbnail
 */
export function registerThumbnail(thumbnail) {
	if (connected.has(thumbnail)) { return; }
	connected.add(thumbnail);
	ensureMounted();
	if (historyTracker?.currentThumbnail() === thumbnail && presenter?.activeThumbnail() !== thumbnail) {
		void presenter?.open(thumbnail, { animate: false });
	}
}

/**
 * Unregister an `<image-thumbnail>` when disconnected or when `lightbox` is turned off.
 * @param {HTMLElement} thumbnail
 */
export function unregisterThumbnail(thumbnail) {
	if (!connected.has(thumbnail)) { return; }
	connected.delete(thumbnail);
	if (presenter?.activeThumbnail() === thumbnail) {
		const activeId = presenter.activeId();
		if (!historyTracker?.dismiss(activeId)) {
			presenter.close({ animate: false });
		}
	}
	teardownIfEmpty();
}

/**
 * Open the shared modal lightbox for `thumbnail`.
 * @param {HTMLElement} thumbnail
 */
export function openThumbnail(thumbnail) {
	if (!thumbnail.hasAttribute('lightbox')) { return; }
	registerThumbnail(thumbnail);
	if (!presenter || !historyTracker) { return; }
	void presenter.open(thumbnail, {
		animate: true,
		onReady: (id) => { historyTracker?.push(id); },
	});
}
