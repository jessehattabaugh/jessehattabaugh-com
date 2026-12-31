/** Standalone horizontal scroll-snapping image peek carousel with accessible controls, markers, and slide announcements. */

const supportsScrollEnd = typeof window !== 'undefined' && 'onscrollend' in window;

/**
 * Displays a row of images in a scroll-snapping horizontal peek carousel where
 * 25% of the next image peeks in on the right. Works standalone with any slide
 * content or paired with `<image-thumbnail lightbox>` for full-width gallery viewing.
 * @fires {CustomEvent<{ index: number, total: number }>} carousel-change - Bubbles and is composed. Dispatched when the settled active slide changes.
 * @markup data-carousel-region - Inner named carousel region container.
 * @markup data-carousel-track - Scroll-snapping horizontal track holding slides.
 * @markup data-carousel-slide - Individual slide container inside `[data-carousel-track]`.
 * @markup data-carousel-controls - Controls row below `[data-carousel-track]` holding Previous/Next buttons and slide markers.
 * @markup data-carousel-prev - Button scrolling the carousel to the previous slide.
 * @markup data-carousel-next - Button scrolling the carousel to the next slide.
 * @markup data-carousel-markers - Container of marker buttons for direct slide navigation.
 * @markup data-carousel-marker - Marker button targeting a specific zero-based slide index.
 * @markup data-carousel-status - Visually hidden polite live region announcing slide changes.
 * @cssprop --image-carousel-gap - Horizontal gap between side-by-side slides.
 * @cssprop --image-carousel-aspect - Aspect ratio forwarded to child `<image-thumbnail>` images.
 * @cssprop --image-carousel-max-height - Maximum block size forwarded to child `<image-thumbnail>` images.
 * @cssprop --image-carousel-radius - Border radius of the track and forwarded to child `<image-thumbnail>` images.
 * @cssprop --image-carousel-accent - Accent color for focus outlines and the active marker.
 * @cssprop --image-carousel-border - Border color for Previous/Next control buttons.
 * @cssprop --image-carousel-control-bg - Background color for Previous/Next control buttons.
 * @cssprop --image-carousel-text - Foreground icon color for Previous/Next control buttons.
 * @cssprop --image-carousel-muted - Base color for inactive marker dots.
 */
export class ImageCarousel extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	#scrollRaf = 0;
	#settleTimer = 0;

	/** @internal */
	connectedCallback() {
		this.#cleanup();
		const { signal } = (this.#connection = new AbortController());
		const track = this.querySelector('[data-carousel-track]');
		const slides = Array.from(this.querySelectorAll('[data-carousel-slide]'))
			.filter((el) => { return el instanceof HTMLElement; });
		const prevBtn = this.querySelector('button[data-carousel-prev]');
		const nextBtn = this.querySelector('button[data-carousel-next]');
		const markers = Array.from(this.querySelectorAll('button[data-carousel-marker]'))
			.filter((el) => { return el instanceof HTMLButtonElement; });
		const status = this.querySelector('[data-carousel-status]');
		if (!(track instanceof HTMLElement) || slides.length < 2) { return; }

		/** @type {number | null} */
		let pendingIndex = null;
		let lastSettled = 0;

		/** @param {number} index */
		const targetFor = (index) => {
			const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
			const offset = slides[index].offsetLeft - slides[0].offsetLeft;
			return Math.min(Math.max(0, offset), maxScroll);
		};

		const nearestIndex = () => {
			let best = 0;
			let bestDist = Infinity;
			for (let i = 0; i < slides.length; i += 1) {
				const dist = Math.abs(track.scrollLeft - targetFor(i));
				if (dist < bestDist) {
					bestDist = dist;
					best = i;
				}
			}
			return best;
		};

		/** @param {number} active */
		const updateMarkers = (active) => {
			markers.forEach((marker, index) => {
				if (index === active) {
					marker.setAttribute('aria-current', 'true');
				} else {
					marker.removeAttribute('aria-current');
				}
			});
		};

		/** @param {boolean} announce */
		const syncSettled = (announce) => {
			const settled = nearestIndex();
			const atStart = settled <= 0;
			const atEnd = settled >= slides.length - 1;
			// Enable the destination control before moving focus so 2-slide carousels transfer focus cleanly.
			if (!atStart && prevBtn instanceof HTMLButtonElement) { prevBtn.disabled = false; }
			if (!atEnd && nextBtn instanceof HTMLButtonElement) { nextBtn.disabled = false; }
			if (atStart && prevBtn instanceof HTMLButtonElement && document.activeElement === prevBtn && nextBtn instanceof HTMLButtonElement && !atEnd) {
				nextBtn.focus();
			} else if (atEnd && nextBtn instanceof HTMLButtonElement && document.activeElement === nextBtn && prevBtn instanceof HTMLButtonElement && !atStart) {
				prevBtn.focus();
			}
			if (prevBtn instanceof HTMLButtonElement) { prevBtn.disabled = atStart; }
			if (nextBtn instanceof HTMLButtonElement) { nextBtn.disabled = atEnd; }
			updateMarkers(settled);
			pendingIndex = null;
			if (announce && settled !== lastSettled) {
				if (status instanceof HTMLElement) {
					status.textContent = `Photo ${settled + 1} of ${slides.length}`;
				}
				this.dispatchEvent(new CustomEvent('carousel-change', {
					detail: { index: settled, total: slides.length },
					bubbles: true,
					composed: true,
				}));
			}
			lastSettled = settled;
		};

		/** @param {number} index */
		const scrollToSlide = (index) => {
			const clamped = Math.min(Math.max(0, index), slides.length - 1);
			pendingIndex = clamped;
			updateMarkers(clamped);
			const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
			track.scrollTo({ left: targetFor(clamped), behavior: reduced ? 'instant' : 'smooth' });
		};

		if (prevBtn instanceof HTMLButtonElement) {
			prevBtn.addEventListener('click', () => {
				scrollToSlide((pendingIndex ?? nearestIndex()) - 1);
			}, { signal });
		}
		if (nextBtn instanceof HTMLButtonElement) {
			nextBtn.addEventListener('click', () => {
				scrollToSlide((pendingIndex ?? nearestIndex()) + 1);
			}, { signal });
		}
		for (const marker of markers) {
			marker.addEventListener('click', () => {
				const index = Number(marker.getAttribute('data-carousel-marker'));
				if (Number.isInteger(index)) {
					scrollToSlide(index);
				}
			}, { signal });
		}

		track.addEventListener('scroll', () => {
			if (pendingIndex === null && !this.#scrollRaf) {
				this.#scrollRaf = requestAnimationFrame(() => {
					this.#scrollRaf = 0;
					updateMarkers(nearestIndex());
				});
			}
			if (!supportsScrollEnd) {
				window.clearTimeout(this.#settleTimer);
				this.#settleTimer = window.setTimeout(() => {
					syncSettled(true);
				}, 120);
			}
		}, { passive: true, signal });

		if (supportsScrollEnd) {
			track.addEventListener('scrollend', () => {
				syncSettled(true);
			}, { signal });
		}

		syncSettled(false);
	}

	/** @internal */
	disconnectedCallback() {
		this.#cleanup();
	}

	#cleanup() {
		if (this.#scrollRaf) {
			cancelAnimationFrame(this.#scrollRaf);
			this.#scrollRaf = 0;
		}
		if (this.#settleTimer) {
			window.clearTimeout(this.#settleTimer);
			this.#settleTimer = 0;
		}
		this.#connection?.abort();
		this.#connection = null;
	}
}

if (!customElements.get('image-carousel')) {
	customElements.define('image-carousel', ImageCarousel);
}
