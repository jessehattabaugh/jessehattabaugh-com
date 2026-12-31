import { html } from '../html.js';
import { paths } from '../routes.js';
import { formatPhotoExifItems } from '../media/exif.js';
import { geoLocation } from './geo-location.js';

const closeIcon = html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="${paths.imageThumbnail}icons.svg#close" /></svg>`;
const prevIcon = html`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><use href="${paths.imageThumbnail}icons.svg#prev" /></svg>`;
const nextIcon = html`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><use href="${paths.imageThumbnail}icons.svg#next" /></svg>`;

/**
 * Render a rounded `<image-thumbnail>` element. When `lightbox` is `true` (default),
 * includes zero-JS `:target` fallback controls, EXIF caption metadata, and connects
 * automatically to the shared full-width modal viewer when enhanced.
 * @param {object} opts
 * @param {string} opts.id Unique asset or post identifier used for the figure anchor ID.
 * @param {string} opts.src Image source URL.
 * @param {string} [opts.alt] Image alternative text.
 * @param {number | null} [opts.width] Intrinsic image width in pixels.
 * @param {number | null} [opts.height] Intrinsic image height in pixels.
 * @param {import('../media/exif.js').PhotoExif | null} [opts.exif] Validated non-GPS EXIF metadata.
 * @param {{ latitude: number, longitude: number, label?: string | null, resolved?: boolean, endpoint?: string, precision?: number } | null} [opts.location] Optional geocoded location metadata.
 * @param {string} [opts.closeHref] Anchor URL navigated to when dismissing in no-JS `:target` mode.
 * @param {string | null} [opts.prevHref] Optional previous image anchor URL for zero-JS `:target` carousels.
 * @param {string | null} [opts.nextHref] Optional next image anchor URL for zero-JS `:target` carousels.
 * @param {number | null} [opts.position] Optional 1-based position within a multi-image gallery.
 * @param {number | null} [opts.total] Optional total number of images in a multi-image gallery.
 * @param {boolean} [opts.lightbox] Enable expandable modal lightbox (defaults to `true`).
 * @param {boolean} [opts.lazy] Use lazy loading (defaults to `true`).
 */
export function imageThumbnail({
	id,
	src,
	alt = '',
	width = null,
	height = null,
	exif = null,
	location = null,
	closeHref = '#',
	prevHref = null,
	nextHref = null,
	position = null,
	total = null,
	lightbox = true,
	lazy = true,
}) {
	const itemId = `media-${id}`;
	const hasDims = Boolean(width && height);
	const ratioStyle = hasDims ? `--img-ratio: ${width} / ${height}` : '';
	const imgMarkup = html`<img src="${src}" alt="${alt}"${hasDims && html` width="${width}" height="${height}"`}${ratioStyle && html` style="${ratioStyle}"`}${lazy && html` loading="lazy"`} />`;

	if (!lightbox) {
		return html`<image-thumbnail><figure id="${itemId}" data-media="image">${imgMarkup}</figure></image-thumbnail>`;
	}

	const triggerLabel = alt ? `View full image: ${alt}` : 'View full image';
	const exifItems = formatPhotoExifItems(exif);
	const hasCaption = Boolean(alt || exifItems.length || location);

	return html`<image-thumbnail lightbox><figure id="${itemId}" data-media="image" data-lightbox-item="${itemId}">
		<a href="${closeHref}" data-lightbox-backdrop tabindex="-1" aria-hidden="true"></a>
		${position && total && total > 1 && html`<p data-lightbox-counter>${position} / ${total}</p>`}
		<a href="${closeHref}" data-lightbox-close aria-label="Close image">${closeIcon}<span>Close</span></a>
		${prevHref && html`<a href="${prevHref}" data-lightbox-prev aria-label="Previous image">${prevIcon}</a>`}
		${nextHref && html`<a href="${nextHref}" data-lightbox-next aria-label="Next image">${nextIcon}</a>`}
		<a href="#${itemId}" data-lightbox-trigger aria-label="${triggerLabel}">${imgMarkup}</a>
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
	</figure></image-thumbnail>`;
}
