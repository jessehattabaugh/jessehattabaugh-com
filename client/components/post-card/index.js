/** Responsive post card with custom badge popover, integrated image lightbox, and collapsible photo metadata. */
import '../image-lightbox/index.js';

let generatedBadgeId = 0;

const NARROW_THRESHOLD_REM = 20;
const LIGHTBOX_CLOSE_ICON = `${new URL('../image-lightbox/icons.svg', import.meta.url).href}#close`;

const supportsPositionArea = typeof CSS !== 'undefined'
	&& typeof CSS.supports === 'function'
	&& CSS.supports('position-area: block-start');

const supportsDetailsContent = typeof CSS !== 'undefined'
	&& typeof CSS.supports === 'function'
	&& CSS.supports('selector(::details-content)');

/**
 * Position the badge popover above (or below when space is tighter) the trigger,
 * aligned to its inline-end edge for browsers without CSS Anchor Positioning.
 * @param {HTMLElement} trigger
 * @param {HTMLElement} popover
 */
function positionPopover(trigger, popover) {
	const triggerRect = trigger.getBoundingClientRect();
	const popoverRect = popover.getBoundingClientRect();
	const gap = 8;
	const viewportMargin = 8;
	const spaceAbove = triggerRect.top - viewportMargin;
	const spaceBelow = window.innerHeight - triggerRect.bottom - viewportMargin;
	const openAbove = spaceAbove >= popoverRect.height + gap || spaceAbove >= spaceBelow;

	const rawTop = openAbove ? triggerRect.top - popoverRect.height - gap : triggerRect.bottom + gap;
	const maxTop = Math.max(viewportMargin, window.innerHeight - popoverRect.height - viewportMargin);
	const top = Math.min(Math.max(viewportMargin, rawTop), maxTop);

	const rawLeft = triggerRect.right - popoverRect.width;
	const maxLeft = Math.max(viewportMargin, window.innerWidth - popoverRect.width - viewportMargin);
	const left = Math.min(Math.max(viewportMargin, rawLeft), maxLeft);

	popover.setAttribute('data-positioned', '');
	popover.style.left = `${left}px`;
	popover.style.top = `${top}px`;
}

/**
 * Clear inline fallback coordinates so CSS layout rules remain clean.
 * @param {HTMLElement} popover
 */
function clearPopoverPosition(popover) {
	popover.removeAttribute('data-positioned');
	popover.style.removeProperty('left');
	popover.style.removeProperty('top');
}

/**
 * Return `true` when an existing `<image-lightbox>` already delegates clicks for `card`.
 * @param {HTMLElement} card
 * @returns {boolean}
 */
function isCoveredByLightbox(card) {
	for (const lightbox of document.querySelectorAll('image-lightbox')) {
		const selector = (lightbox.getAttribute('scope') ?? '').trim();
		const scope = (selector ? lightbox.closest(selector) ?? document.querySelector(selector) : null)
			?? lightbox.closest('[data-messages], [data-rainbow], main')
			?? document;
		if (scope.contains(card)) { return true; }
	}
	return false;
}

/**
 * Create a scoped `<image-lightbox>` viewer for standalone post cards that are not covered by a page-level viewer.
 * @returns {HTMLElement}
 */
function createScopedLightbox() {
	const host = document.createElement('image-lightbox');
	host.setAttribute('scope', 'post-card');
	host.setAttribute('data-auto-lightbox', '');

	const dialog = document.createElement('dialog');
	dialog.setAttribute('closedby', 'any');
	dialog.setAttribute('data-lightbox-dialog', '');
	dialog.setAttribute('aria-label', 'Image viewer');

	const closeButton = document.createElement('button');
	closeButton.type = 'button';
	closeButton.setAttribute('data-lightbox-close', '');
	closeButton.setAttribute('autofocus', '');

	const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	icon.setAttribute('viewBox', '0 0 24 24');
	icon.setAttribute('width', '18');
	icon.setAttribute('height', '18');
	icon.setAttribute('aria-hidden', 'true');
	icon.setAttribute('focusable', 'false');
	const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
	use.setAttribute('href', LIGHTBOX_CLOSE_ICON);
	icon.append(use);

	const closeLabel = document.createElement('span');
	closeLabel.textContent = 'Close';
	closeButton.append(icon, closeLabel);

	const figure = document.createElement('figure');
	figure.setAttribute('data-lightbox-figure', '');
	const img = document.createElement('img');
	img.setAttribute('data-lightbox-image', '');
	img.alt = '';
	const caption = document.createElement('figcaption');
	caption.setAttribute('data-lightbox-caption', '');
	caption.hidden = true;
	figure.append(img, caption);

	dialog.append(closeButton, figure);
	host.append(dialog);
	return host;
}

/**
 * Wraps a post or photo card to provide container-responsive layout for custom post
 * badges (inline pill when wide, icon trigger + top-layer popover when narrow),
 * integrated `<image-lightbox>` photo expansion, and collapsible photo metadata
 * (`<details>` disclosure when narrow, inline when wide).
 * @fires {CustomEvent<{ open: boolean }>} post-badge-toggle - Bubbles and is composed. Dispatched when a custom post badge popover opens or closes.
 * @markup data-post - Inner `<article>` identifying the post card.
 * @markup data-post-avatar - Optional avatar and thread rail column.
 * @markup data-thread-line - Optional vertical connector line inside the avatar rail.
 * @markup data-post-content - Main content column holding header, body, media, badge, metadata, and footer.
 * @markup data-post-byline - Optional stacked author and submeta container inside the header.
 * @markup data-post-submeta - Optional timestamp and distance row inside the byline.
 * @markup data-post-body - Optional post text body paragraph.
 * @markup data-photo-stage - Optional photo container hosting an expandable `<image-lightbox>` figure and an optional overlaid custom badge.
 * @markup data-post-badge - Container holding a custom post badge trigger button and popover content.
 * @markup data-badge-trigger - Icon button revealed on narrow containers to toggle the custom badge popover.
 * @markup data-badge-content - Popover element rendered inline as a pill on wide containers and as a top-layer overlay on narrow containers.
 * @markup data-photo-meta-details - Native `<details>` disclosure wrapping photo metadata on narrow containers.
 * @markup data-photo-meta - List of photo metadata items (such as location and capture time).
 * @markup data-masonry-card - Optional attribute on `article[data-post]` placing the photo stage above the header without an avatar rail.
 * @cssprop --post-card-padding - Outer padding of the card article.
 * @cssprop --post-card-gap - Grid gap between avatar rail and content column.
 * @cssprop --post-card-content-gap - Vertical gap between sections inside the content column.
 * @cssprop --post-card-avatar-size - Diameter of the circular avatar.
 * @cssprop --post-card-avatar-bg - Background color of the initial avatar fallback circle.
 * @cssprop --post-card-avatar-color - Text color of the initial avatar fallback circle.
 * @cssprop --post-card-thread-line - Color of the vertical reply connector line.
 * @cssprop --post-card-text - Primary text color inside the card.
 * @cssprop --post-card-muted - Secondary text color for timestamps, submeta, and photo details.
 * @cssprop --post-card-accent - Accent color for focus indicators and links.
 * @cssprop --post-card-accent-subtle - Soft tint for subtle accent surfaces.
 * @cssprop --post-card-border - Subtle divider border color.
 * @cssprop --post-card-admin-bg - Background color for the Admin icon badge.
 * @cssprop --post-card-admin-color - Icon color for the Admin icon badge.
 * @cssprop --post-card-badge-bg - Background color for the inline badge pill and narrow icon trigger.
 * @cssprop --post-card-badge-border - Border color for the badge and popover panel.
 * @cssprop --post-card-badge-text - Primary text color for the badge and popover content.
 * @cssprop --post-card-badge-muted - Secondary text color for the badge detail line.
 * @cssprop --post-card-popover-bg - Background color of the narrow badge popover panel.
 * @cssprop --post-card-popover-shadow - Box shadow of the narrow badge popover panel.
 * @cssprop --post-card-footer-justify - Horizontal alignment of footer actions.
 * @cssprop --post-card-footer-gap - Gap between footer action controls.
 */
export class PostCard extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {Map<HTMLElement, AbortController>} */
	#positionListeners = new Map();
	/** @type {ResizeObserver | null} */
	#resizeObserver = null;

	/** @internal */
	connectedCallback() {
		this.#cleanup();
		const { signal } = (this.#connection = new AbortController());
		const details = this.querySelector('details[data-photo-meta-details]');
		const badgeHosts = Array.from(this.querySelectorAll('[data-post-badge]'));
		const roots = badgeHosts.length > 0 ? badgeHosts : [this];
		/** @type {Array<{ trigger: HTMLButtonElement, popover: HTMLElement }>} */
		const badges = [];

		for (const root of roots) {
			const trigger = root.querySelector('button[data-badge-trigger]');
			const popover = root.querySelector('[data-badge-content][popover]');
			if (!(trigger instanceof HTMLButtonElement) || !(popover instanceof HTMLElement)) { continue; }
			badges.push({ trigger, popover });

			if (!popover.id) {
				generatedBadgeId += 1;
				popover.id = `post-card-badge-${generatedBadgeId}`;
			}
			if (trigger.getAttribute('popovertarget') !== popover.id) {
				trigger.setAttribute('popovertarget', popover.id);
			}

			trigger.setAttribute('aria-expanded', String(popover.matches(':popover-open')));

			popover.addEventListener('toggle', (event) => {
				const toggleEvent = /** @type {ToggleEvent} */ (event);
				const open = toggleEvent.newState === 'open' || popover.matches(':popover-open');
				trigger.setAttribute('aria-expanded', String(open));

				if (!supportsPositionArea) {
					this.#positionListeners.get(popover)?.abort();
					this.#positionListeners.delete(popover);
					if (open) {
						positionPopover(trigger, popover);
						const positionController = new AbortController();
						this.#positionListeners.set(popover, positionController);
						const reposition = () => {
							if (popover.matches(':popover-open')) {
								positionPopover(trigger, popover);
							}
						};
						window.addEventListener('resize', reposition, { signal: positionController.signal });
						window.addEventListener('scroll', reposition, { capture: true, passive: true, signal: positionController.signal });
					} else {
						clearPopoverPosition(popover);
					}
				}

				this.dispatchEvent(new CustomEvent('post-badge-toggle', {
					detail: { open },
					bubbles: true,
					composed: true,
				}));
			}, { signal });
		}

		if (this.querySelector('a[data-lightbox-trigger]') && !isCoveredByLightbox(this)) {
			queueMicrotask(() => {
				if (!this.isConnected || signal.aborted || isCoveredByLightbox(this)) { return; }
				this.append(createScopedLightbox());
			});
		}

		const syncLayout = () => {
			for (const { trigger, popover } of badges) {
				if (popover.matches(':popover-open') && getComputedStyle(trigger).display === 'none') {
					if (typeof popover.hidePopover === 'function') {
						popover.hidePopover();
					}
				}
			}

			if (!supportsDetailsContent && details instanceof HTMLDetailsElement) {
				const rootFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
				const isWide = this.getBoundingClientRect().width >= NARROW_THRESHOLD_REM * rootFontSize;
				if (isWide) {
					this.setAttribute('data-inline-meta', '');
					details.open = true;
				} else if (this.hasAttribute('data-inline-meta')) {
					this.removeAttribute('data-inline-meta');
					details.open = false;
				}
			}
		};

		syncLayout();
		if (typeof ResizeObserver === 'function') {
			this.#resizeObserver = new ResizeObserver(() => {
				syncLayout();
			});
			this.#resizeObserver.observe(this);
		}
	}

	/** @internal */
	disconnectedCallback() {
		this.#cleanup();
	}

	#cleanup() {
		this.#resizeObserver?.disconnect();
		this.#resizeObserver = null;
		for (const controller of this.#positionListeners.values()) {
			controller.abort();
		}
		this.#positionListeners.clear();
		this.#connection?.abort();
		this.#connection = null;
		this.querySelector(':scope > image-lightbox[data-auto-lightbox]')?.remove();
	}
}

if (!customElements.get('post-card')) {
	customElements.define('post-card', PostCard);
}
