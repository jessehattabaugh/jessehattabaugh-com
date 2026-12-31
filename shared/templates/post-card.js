import { html } from '../html.js';
import { imageLightboxFigure } from './image-lightbox.js';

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
 * Shared `<post-card>` shell wrapping a semantic `<article data-post>`.
 * Photos passed via `photo` are rendered with `<image-lightbox>` figure markup so they enlarge cleanly.
 * @param {object} opts
 * @param {string} opts.id Post identifier used for `id="post-${id}"` and `data-post`.
 * @param {import('../html.js').Raw} opts.avatar Avatar element rendered in the rail column.
 * @param {import('../html.js').Raw} opts.header Post header content (author, badges, timestamps, actions).
 * @param {import('../html.js').Raw | string | null} [opts.body] Optional body content.
 * @param {PostCardPhoto | null} [opts.photo] Optional primary photo rendered as an expandable `<image-lightbox>` figure inside `[data-photo-stage]`.
 * @param {import('../html.js').Raw | null} [opts.stage] Optional custom stage markup when `photo` is not used.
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
	stage = null,
	badge = null,
	media = null,
	meta = null,
	footer = null,
	threadPrev = false,
	threadNext = false,
	masonryCard = false,
}) {
	const stageContent = photo
		? imageLightboxFigure({
			id: photo.id ?? id,
			src: photo.src,
			alt: photo.alt,
			width: photo.width,
			height: photo.height,
			exif: photo.exif,
			location: photo.location,
			closeHref: photo.closeHref ?? `#post-${id}`,
			lazy: photo.lazy,
		})
		: stage;
	return html`<post-card><article id="post-${id}" data-post="${id}"${threadPrev && html` data-thread-prev`}${threadNext && html` data-thread-next`}${masonryCard && html` data-masonry-card`}>
		<div data-post-avatar>
			${avatar}
			${threadNext && html`<span data-thread-line aria-hidden="true"></span>`}
		</div>
		<div data-post-content>
			<header>${header}</header>
			${body}
			${stageContent && html`<div data-photo-stage>${stageContent}${badge}</div>`}
			${!stageContent && badge}
			${media}
			${meta}
			${footer && html`<footer>${footer}</footer>`}
		</div>
	</article></post-card>`;
}
