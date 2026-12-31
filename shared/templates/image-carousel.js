import { html } from '../html.js';
import { paths } from '../routes.js';
import { imageThumbnail } from './image-thumbnail.js';

const prevIcon = html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="${paths.imageCarousel}icons.svg#prev" /></svg>`;
const nextIcon = html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="${paths.imageCarousel}icons.svg#next" /></svg>`;

/**
 * @typedef {object} CarouselImage
 * @property {string} [id] Optional image identifier used for the thumbnail anchor (defaults to `${carouselId}-${index + 1}`).
 * @property {string} src Image source URL.
 * @property {string} [alt] Image alternative text.
 * @property {number | null} [width] Intrinsic image width in pixels.
 * @property {number | null} [height] Intrinsic image height in pixels.
 * @property {import('../media/exif.js').PhotoExif | null} [exif] Validated non-GPS EXIF metadata shown in the lightbox caption.
 * @property {{ latitude: number, longitude: number, label?: string | null, resolved?: boolean, endpoint?: string, precision?: number } | null} [location] Optional geocoded location metadata shown in the lightbox caption.
 * @property {string} [closeHref] Fallback URL navigated to when dismissing in no-JS `:target` mode.
 * @property {boolean} [lightbox] Override lightbox enablement for this slide.
 * @property {boolean} [lazy] Use lazy loading (defaults to `true`).
 */

/**
 * Render a standalone `<image-carousel>` containing `<image-thumbnail>` slides
 * with 25% of the next image peeking in on the right.
 * @param {object} opts
 * @param {string} opts.id Base identifier used for slide anchor IDs when items omit `id`.
 * @param {CarouselImage[]} opts.images Ordered list of images to display.
 * @param {string} [opts.label] Accessible label for the carousel region.
 * @param {string} [opts.closeHref] Default fallback anchor URL when closing in no-JS `:target` mode.
 * @param {boolean} [opts.lightbox] Enable expandable modal lightbox for slides (defaults to `true`).
 * @param {boolean} [opts.lazy] Default lazy loading behavior for slide images (defaults to `true`).
 */
export function imageCarousel({
	id,
	images,
	label = 'Photos',
	closeHref = '#',
	lightbox = true,
	lazy = true,
}) {
	const total = images.length;
	const slideIds = images.map((item, index) => {
		return item.id ?? `${id}-${index + 1}`;
	});
	return html`<image-carousel>
		<div data-carousel-region role="region" aria-roledescription="carousel" aria-label="${label}">
			<div data-carousel-track tabindex="0" role="group" aria-label="Photos">
				${images.map((item, index) => {
					const slideLightbox = item.lightbox ?? lightbox;
					return html`<div data-carousel-slide role="group" aria-roledescription="slide" aria-label="${index + 1} of ${total}">
						${imageThumbnail({
							id: slideIds[index],
							src: item.src,
							alt: item.alt,
							width: item.width,
							height: item.height,
							exif: item.exif,
							location: item.location,
							closeHref: item.closeHref ?? closeHref,
							prevHref: slideLightbox && index > 0 ? `#media-${slideIds[index - 1]}` : null,
							nextHref: slideLightbox && index < total - 1 ? `#media-${slideIds[index + 1]}` : null,
							position: slideLightbox ? index + 1 : null,
							total: slideLightbox ? total : null,
							lightbox: slideLightbox,
							lazy: item.lazy ?? lazy,
						})}
					</div>`;
				})}
			</div>
			<div data-carousel-controls>
				<button type="button" data-carousel-prev aria-label="Previous photo" disabled>${prevIcon}</button>
				<div data-carousel-markers role="group" aria-label="Choose a photo">
					${images.map((_, index) => {
						return html`<button type="button" data-carousel-marker="${index}" aria-label="Go to photo ${index + 1} of ${total}"${index === 0 && html` aria-current="true"`}></button>`;
					})}
				</div>
				<button type="button" data-carousel-next aria-label="Next photo">${nextIcon}</button>
			</div>
			<p class="sr-only" role="status" aria-live="polite" data-carousel-status></p>
		</div>
	</image-carousel>`;
}
