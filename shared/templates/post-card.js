import { html } from '../html.js';
import { paths } from '../routes.js';
import { imageThumbnail } from './image-thumbnail.js';

const prevIcon = html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="${paths.imageThumbnail}icons.svg#prev" /></svg>`;
const nextIcon = html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="${paths.imageThumbnail}icons.svg#next" /></svg>`;

/**
 * @typedef {object} PostCardPhoto
 * @property {string} [id] Optional image identifier used for the lightbox figure anchor (defaults to the card `id`).
 * @property {string} src Image source URL.
 * @property {string} [alt] Image alternative text.
 * @property {number | null} [width] Intrinsic image width in pixels.
 * @property {number | null} [height] Intrinsic image height in pixels.
 * @property {import('../media/exif.js').PhotoExif | null} [exif] Validated non-GPS EXIF metadata shown in the lightbox caption.
 * @property {{ latitude: number, longitude: number, label?: string | null, resolved?: boolean, endpoint?: string, precision?: number } | null} [location] Optional geocoded location metadata shown in the lightbox caption.
 * @property {string} [closeHref] Fallback URL navigated to when dismissing in no-JS `:target` mode (defaults to `#post-${id}`).
 * @property {boolean} [lightbox] Enable expandable modal lightbox for this photo (defaults to `true`).
 * @property {boolean} [lazy] Use lazy image loading (defaults to `true`).
 */

/**
 * Render a generic custom post badge that displays inline on wide `<post-card>` containers
 * and collapses to an icon trigger with a native top-layer popover on narrow containers.
 * @param {object} opts
 * @param {string} opts.id Unique DOM ID linking the popover trigger button and panel.
 * @param {string} opts.icon Leading icon or emoji shown on the narrow trigger and before the label.
 * @param {string} opts.label Primary badge heading and trigger accessible name.
 * @param {string} [opts.detail] Optional secondary detail text.
 * @param {import('../html.js').Raw} [opts.attrs] Optional app-specific attributes on `[data-post-badge]`.
 */
export function postBadge({ id, icon, label, detail, attrs = html`` }) {
	return html`<div data-post-badge${attrs}>
		<button type="button" popovertarget="${id}" aria-label="${label}" data-badge-trigger><span data-badge-icon aria-hidden="true">${icon}</span></button>
		<div id="${id}" popover="auto" data-badge-content>
			<span data-badge-title><span data-badge-icon aria-hidden="true">${icon}</span> <strong>${label}</strong></span>
			${detail && html`<span>${detail}</span>`}
		</div>
	</div>`;
}

/**
 * Wrap photo metadata `<li>` items in a native `<details>` disclosure that stays collapsed
 * on narrow `<post-card>` containers and renders inline on wide containers.
 * @param {Array<import('../html.js').Raw>} items Rendered `<li>` metadata elements.
 * @param {{ summary?: string, label?: string }} [options]
 */
export function photoMetadataDetails(items, { summary = 'Photo details', label = 'Photo details' } = {}) {
	if (!items.length) { return html``; }
	return html`<details data-photo-meta-details>
		<summary>${summary}</summary>
		<ul class="list-plain" data-photo-meta aria-label="${label}">${items}</ul>
	</details>`;
}

/**
 * Render a single lightbox photo or a multi-image side-by-side peek carousel.
 * @param {string} postId
 * @param {PostCardPhoto[]} photoList
 */
function renderPhotoStageContent(postId, photoList) {
	if (photoList.length === 1) {
		const [item] = photoList;
		return imageThumbnail({
			id: item.id ?? postId,
			src: item.src,
			alt: item.alt,
			width: item.width,
			height: item.height,
			exif: item.exif,
			location: item.location,
			closeHref: item.closeHref ?? `#post-${postId}`,
			lightbox: item.lightbox ?? true,
			lazy: item.lazy,
		});
	}

	const slideIds = photoList.map((item, index) => {
		return item.id ?? `${postId}-${index + 1}`;
	});
	const total = photoList.length;

	return html`<div data-post-carousel role="region" aria-roledescription="carousel" aria-label="Post photos" data-lightbox-gallery>
		<div data-carousel-track tabindex="0" role="group" aria-label="Photos">
			${photoList.map((item, index) => {
				return html`<div data-carousel-slide role="group" aria-roledescription="slide" aria-label="${index + 1} of ${total}">
					${imageThumbnail({
						id: slideIds[index],
						src: item.src,
						alt: item.alt,
						width: item.width,
						height: item.height,
						exif: item.exif,
						location: item.location,
						closeHref: item.closeHref ?? `#post-${postId}`,
						prevHref: index > 0 ? `#media-${slideIds[index - 1]}` : null,
						nextHref: index < total - 1 ? `#media-${slideIds[index + 1]}` : null,
						position: index + 1,
						total,
						lightbox: item.lightbox ?? true,
						lazy: item.lazy,
					})}
				</div>`;
			})}
		</div>
		<div data-carousel-controls>
			<button type="button" data-carousel-prev aria-label="Previous photo" disabled>${prevIcon}</button>
			<div data-carousel-markers role="group" aria-label="Choose a photo">
				${photoList.map((_, index) => {
					return html`<button type="button" data-carousel-marker="${index}" aria-label="Go to photo ${index + 1} of ${total}"${index === 0 && html` aria-current="true"`}></button>`;
				})}
			</div>
			<button type="button" data-carousel-next aria-label="Next photo">${nextIcon}</button>
		</div>
		<p class="sr-only" role="status" aria-live="polite" data-carousel-status></p>
	</div>`;
}

/**
 * Shared `<post-card>` shell wrapping a semantic `<article data-post>`.
 * Photos passed via `photo` or `photos` are rendered with `<image-thumbnail>` elements;
 * multiple photos display side-by-side in a peek carousel.
 * @param {object} opts
 * @param {string} opts.id Post identifier used for `id="post-${id}"` and `data-post`.
 * @param {import('../html.js').Raw} opts.avatar Avatar element rendered in the rail column.
 * @param {import('../html.js').Raw} opts.header Post header content (author, badges, timestamps, actions).
 * @param {import('../html.js').Raw | string | null} [opts.body] Optional body content.
 * @param {PostCardPhoto | null} [opts.photo] Optional single primary photo rendered inside `[data-photo-stage]`.
 * @param {PostCardPhoto[] | null} [opts.photos] Optional list of photos; 2+ photos render a side-by-side carousel with lightbox navigation.
 * @param {import('../html.js').Raw | null} [opts.stage] Optional custom stage markup when `photo`/`photos` are not used.
 * @param {import('../html.js').Raw | null} [opts.badge] Optional custom post badge markup (such as `postBadge(...)`), overlaid on `photo`/`stage` or shown inline when no stage is present.
 * @param {import('../html.js').Raw | null} [opts.media] Optional additional media attachments, embeds, or link previews.
 * @param {import('../html.js').Raw | null} [opts.meta] Optional collapsible photo metadata disclosure.
 * @param {import('../html.js').Raw | null} [opts.footer] Optional action bar (reply, like, share, etc.).
 * @param {boolean} [opts.threadPrev] Whether a previous message connects above this card.
 * @param {boolean} [opts.threadNext] Whether a reply or sibling connects below this card.
 * @param {boolean} [opts.masonryCard] Render in compact masonry layout (photo stage above header, no avatar rail) when unthreaded.
 */
export function postCard({
	id,
	avatar,
	header,
	body = null,
	photo = null,
	photos = null,
	stage = null,
	badge = null,
	media = null,
	meta = null,
	footer = null,
	threadPrev = false,
	threadNext = false,
	masonryCard = false,
}) {
	/** @type {PostCardPhoto[]} */
	let photoList = [];
	if (photos?.length) {
		photoList = photos;
	} else if (photo) {
		photoList = [photo];
	}
	const isCarousel = photoList.length > 1;
	const stageContent = photoList.length ? renderPhotoStageContent(id, photoList) : stage;
	return html`<post-card><article id="post-${id}" data-post="${id}"${threadPrev && html` data-thread-prev`}${threadNext && html` data-thread-next`}${masonryCard && html` data-masonry-card`}>
		<div data-post-avatar>
			${avatar}
			${threadNext && html`<span data-thread-line aria-hidden="true"></span>`}
		</div>
		<div data-post-content>
			<header>${header}</header>
			${body}
			${stageContent && html`<div data-photo-stage${isCarousel && html` data-photo-carousel`}>${stageContent}${badge}</div>`}
			${!stageContent && badge}
			${media}
			${meta}
			${footer && html`<footer>${footer}</footer>`}
		</div>
	</article></post-card>`;
}
