/** Rounded image thumbnail with a toggleable `lightbox` modal viewer, EXIF caption, carousel navigation, and Back/Forward history. */
import { registerThumbnail, unregisterThumbnail, openThumbnail } from './lightbox.js';

let generatedId = 0;

/**
 * Displays a rounded image thumbnail. Add the boolean `lightbox` attribute to make it
 * expandable inside a shared full-width modal viewer with EXIF captions, carousel
 * navigation (when inside `<image-carousel>` or `[data-lightbox-gallery]`), light-dismiss,
 * Back/Forward history, View Transition zoom, and a zero-JS `:target` fallback.
 * @attr {boolean} [lightbox] - Enables clicking the thumbnail to open the shared full-width modal lightbox.
 * @fires {CustomEvent<{ id: string, trigger: HTMLElement | null, thumbnail: HTMLElement, dialog: HTMLDialogElement }>} lightbox-open - Bubbles and is composed. Dispatched when this thumbnail opens in the modal lightbox.
 * @fires {CustomEvent<{ id: string, thumbnail: HTMLElement, dialog: HTMLDialogElement }>} lightbox-close - Bubbles and is composed. Dispatched when this thumbnail closes in the modal lightbox.
 * @markup data-lightbox-gallery - Optional container grouping multiple `<image-thumbnail lightbox>` elements into a navigable lightbox carousel.
 * @markup data-lightbox-item - Inner figure wrapper identifying an expandable image and matching its URL hash target.
 * @markup data-lightbox-trigger - Anchor or button wrapping the inline image; links to the figure ID for zero-JS `:target` fallback.
 * @markup data-lightbox-exif - Optional caption inside the figure copied into the modal lightbox when opened.
 * @markup data-lightbox-dialog - Shared modal `<dialog>` element appended to `document.body` while at least one lightbox thumbnail is connected.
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
 * @cssprop --image-thumbnail-radius - Border radius of the inline thumbnail image and focus ring.
 * @cssprop --image-thumbnail-border-line - Border shorthand applied around the inline thumbnail image.
 * @cssprop --image-thumbnail-bg - Placeholder background color behind the inline thumbnail image.
 * @cssprop --image-thumbnail-aspect - Aspect ratio of the inline thumbnail image (defaults to `auto`).
 * @cssprop --image-thumbnail-max-height - Maximum block size of the inline thumbnail image (defaults to `none`).
 * @cssprop --image-thumbnail-fit - Object-fit mode for the inline thumbnail image (defaults to `cover`).
 * @cssprop --image-thumbnail-backdrop - Translucent backdrop color behind the enlarged modal image.
 * @cssprop --image-thumbnail-surface - Background color for the caption panel, controls, and Close button.
 * @cssprop --image-thumbnail-text - Primary text color inside the lightbox overlay.
 * @cssprop --image-thumbnail-muted - Secondary text color for EXIF metadata items.
 * @cssprop --image-thumbnail-border - Border color for the caption panel, controls, and Close button.
 * @cssprop --image-thumbnail-accent - Focus indicator color for thumbnails and lightbox controls.
 */
export class ImageThumbnail extends HTMLElement {
	static observedAttributes = ['lightbox'];

	/** @type {AbortController | null} */
	#connection = null;

	/** Whether clicking the thumbnail opens the shared modal lightbox. */
	get lightbox() {
		return this.hasAttribute('lightbox');
	}

	/** @param {boolean} value */
	set lightbox(value) {
		this.toggleAttribute('lightbox', Boolean(value));
	}

	/** @internal */
	connectedCallback() {
		this.#sync();
	}

	/** @internal @param {string} name */
	attributeChangedCallback(name) {
		if (name === 'lightbox' && this.isConnected) {
			this.#sync();
		}
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
		unregisterThumbnail(this);
	}

	#sync() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());

		if (!this.lightbox) {
			unregisterThumbnail(this);
			this.#disableTrigger(signal);
			return;
		}

		this.#ensureTrigger();
		this.addEventListener('click', (event) => {
			if (!(event instanceof MouseEvent) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
				return;
			}
			if (!(event.target instanceof Element)) { return; }
			const trigger = event.target.closest('[data-lightbox-trigger]');
			if (!trigger || !this.contains(trigger)) { return; }
			event.preventDefault();
			openThumbnail(this);
		}, { signal });
		registerThumbnail(this);
	}

	#ensureTrigger() {
		const existing = this.querySelector('[data-lightbox-trigger]');
		if (existing instanceof HTMLElement) {
			existing.removeAttribute('tabindex');
			existing.removeAttribute('aria-disabled');
			return;
		}
		const img = this.querySelector('img');
		if (!(img instanceof HTMLImageElement)) { return; }
		const figure = img.closest('figure');
		if (figure && !figure.hasAttribute('data-lightbox-item')) {
			if (!figure.id) {
				generatedId += 1;
				figure.id = `media-thumb-${generatedId}`;
			}
			figure.setAttribute('data-lightbox-item', figure.id);
		}
		const button = document.createElement('button');
		button.type = 'button';
		button.setAttribute('data-lightbox-trigger', '');
		button.setAttribute('data-generated-trigger', '');
		button.setAttribute('aria-label', img.alt ? `View full image: ${img.alt}` : 'View full image');
		img.replaceWith(button);
		button.append(img);
	}

	/** @param {AbortSignal} signal */
	#disableTrigger(signal) {
		const generated = this.querySelector('button[data-generated-trigger]');
		if (generated instanceof HTMLButtonElement) {
			const img = generated.querySelector('img');
			if (img) {
				generated.replaceWith(img);
			} else {
				generated.remove();
			}
		}
		const serverTrigger = this.querySelector('a[data-lightbox-trigger]');
		if (serverTrigger instanceof HTMLAnchorElement) {
			serverTrigger.setAttribute('tabindex', '-1');
			serverTrigger.setAttribute('aria-disabled', 'true');
			this.addEventListener('click', (event) => {
				if (event.target instanceof Element && event.target.closest('a[data-lightbox-trigger]')) {
					event.preventDefault();
				}
			}, { signal });
		}
	}
}

if (!customElements.get('image-thumbnail')) {
	customElements.define('image-thumbnail', ImageThumbnail);
}
