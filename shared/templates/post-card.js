import { html } from '../html.js';
import { imageCarousel } from './image-carousel.js';
import { imageThumbnail } from './image-thumbnail.js';

/**
 * @typedef {import('./image-carousel.js').CarouselImage} PostCardPhoto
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
 * Render a single `<image-thumbnail>` or a multi-image `<image-carousel>`.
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

	return imageCarousel({
		id: postId,
		images: photoList,
		label: 'Post photos',
		closeHref: `#post-${postId}`,
	});
}

/**
 * Shared `<post-card>` shell wrapping a semantic `<article data-post>`.
 * Photos passed via `photo` or `photos` compose `<image-thumbnail>` and `<image-carousel>`.
 * @param {object} opts
 * @param {string} opts.id Post identifier used for `id="post-${id}"` and `data-post`.
 * @param {import('../html.js').Raw} opts.avatar Avatar element rendered in the rail column.
 * @param {import('../html.js').Raw} opts.header Post header content (author, badges, timestamps, actions).
 * @param {import('../html.js').Raw | string | null} [opts.body] Optional body content.
 * @param {PostCardPhoto | null} [opts.photo] Optional single primary photo rendered inside `[data-photo-stage]`.
 * @param {PostCardPhoto[] | null} [opts.photos] Optional list of photos; 2+ photos render an `<image-carousel>`.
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
