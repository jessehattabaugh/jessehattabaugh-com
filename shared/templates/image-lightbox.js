import { html } from '../html.js';
import { paths } from '../routes.js';
import { formatPhotoExifItems } from '../media/exif.js';
import { geoLocation } from './geo-location.js';

const closeIcon = html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="${paths.imageLightbox}icons.svg#close" /></svg>`;
const prevIcon = html`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><use href="${paths.imageLightbox}icons.svg#prev" /></svg>`;
const nextIcon = html`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><use href="${paths.imageLightbox}icons.svg#next" /></svg>`;

/**
 * Render an expandable post image figure with zero-JS `:target` fallback and EXIF caption metadata.
 * @param {object} opts
 * @param {string} opts.id Unique asset or post identifier used for the figure anchor ID.
 * @param {string} opts.src Image source URL.
 * @param {string} [opts.alt] Image alternative text.
 * @param {number | null} [opts.width] Intrinsic image width in pixels.
 * @param {number | null} [opts.height] Intrinsic image height in pixels.
 * @param {import('../media/exif.js').PhotoExif | null} [opts.exif] Validated non-GPS EXIF metadata.
 * @param {{ latitude: number, longitude: number, label?: string | null, resolved?: boolean, endpoint?: string, precision?: number } | null} [opts.location] Optional geocoded location metadata.
 * @param {string} opts.closeHref Anchor URL navigated to when dismissing in no-JS `:target` mode.
 * @param {string | null} [opts.prevHref] Optional previous image anchor URL for zero-JS `:target` carousels.
 * @param {string | null} [opts.nextHref] Optional next image anchor URL for zero-JS `:target` carousels.
 * @param {number | null} [opts.position] Optional 1-based position within a multi-image gallery.
 * @param {number | null} [opts.total] Optional total number of images in a multi-image gallery.
 * @param {boolean} [opts.lazy] Use lazy loading (defaults to true).
 */
export function imageLightboxFigure({
	id,
	src,
	alt = '',
	width = null,
	height = null,
	exif = null,
	location = null,
	closeHref,
	prevHref = null,
	nextHref = null,
	position = null,
	total = null,
	lazy = true,
}) {
	const itemId = `media-${id}`;
	const hasDims = Boolean(width && height);
	const ratioStyle = hasDims ? `--img-ratio: ${width} / ${height}` : '';
	const triggerLabel = alt ? `View full image: ${alt}` : 'View full image';
	const exifItems = formatPhotoExifItems(exif);
	const hasCaption = Boolean(alt || exifItems.length || location);

	return html`<figure id="${itemId}" data-media="image" data-lightbox-item="${itemId}">
		<a href="${closeHref}" data-lightbox-backdrop tabindex="-1" aria-hidden="true"></a>
		${position && total && total > 1 && html`<p data-lightbox-counter>${position} / ${total}</p>`}
		<a href="${closeHref}" data-lightbox-close aria-label="Close image">${closeIcon}<span>Close</span></a>
		${prevHref && html`<a href="${prevHref}" data-lightbox-prev aria-label="Previous image">${prevIcon}</a>`}
		${nextHref && html`<a href="${nextHref}" data-lightbox-next aria-label="Next image">${nextIcon}</a>`}
		<a href="#${itemId}" data-lightbox-trigger aria-label="${triggerLabel}"><img src="${src}" alt="${alt}"${hasDims && html` width="${width}" height="${height}"`}${ratioStyle && html` style="${ratioStyle}"`}${lazy && html` loading="lazy"`} /></a>
		${hasCaption && html`<figcaption data-lightbox-exif>
			${alt && html`<p data-lightbox-alt>${alt}</p>`}
			${(exifItems.length > 0 || location) && html`<ul class="list-plain" data-lightbox-exif-list aria-label="Photo EXIF details">
				${location && html`<li>${geoLocation(location)}</li>`}
				${exifItems.map((item) => {
					if (item.kind === 'time' && item.datetime) {
						return html`<li><time datetime="${item.datetime}"${item.hasOffset && html` data-local-time="datetime"`}>${item.text}</time></li>`;
					}
					return html`<li>${item.text}</li>`;
				})}
			</ul>`}
		</figcaption>`}
	</figure>`;
}

/**
 * Render the shared `<image-lightbox>` modal container wrapping a native `<dialog>`.
 * Omit `src` on the modal `<img>` so closed dialogs never issue spurious requests.
 * @param {object} [opts]
 * @param {string} [opts.id]
 * @param {string} [opts.scope] Optional CSS selector confining click delegation.
 */
export function imageLightbox({ id = 'image-lightbox', scope } = {}) {
	return html`<image-lightbox${scope && html` scope="${scope}"`}><dialog id="${id}" closedby="any" data-lightbox-dialog aria-label="Image viewer">
		<div data-lightbox-toolbar>
			<p data-lightbox-counter hidden></p>
			<button type="button" data-lightbox-close autofocus>${closeIcon}<span>Close</span></button>
		</div>
		<div data-lightbox-stage>
			<button type="button" data-lightbox-prev aria-label="Previous image" hidden>${prevIcon}</button>
			<figure data-lightbox-figure>
				<img data-lightbox-image alt="" />
				<figcaption data-lightbox-caption hidden></figcaption>
			</figure>
			<button type="button" data-lightbox-next aria-label="Next image" hidden>${nextIcon}</button>
		</div>
		<nav data-lightbox-markers aria-label="Choose an image" hidden></nav>
		<p class="sr-only" role="status" aria-live="polite" data-lightbox-status></p>
	</dialog></image-lightbox>`;
}
