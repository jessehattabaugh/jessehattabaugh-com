import { html } from '../html.js';
import { paths } from '../routes.js';
import { relativeTime } from './relative-time.js';

/**
 * Render plain text with clickable HTTP(S) URLs; every segment is escaped by `html`.
 * @param {string} text
 */
export function linkify(text) {
	const pattern = /https?:\/\/[^\s<>()[\]"']+/gi;
	/** @type {Array<string | import('../html.js').Raw>} */
	const parts = [];
	let lastIndex = 0;
	let match;
	while ((match = pattern.exec(text)) !== null) {
		const [raw] = match;
		const { index } = match;
		if (index > lastIndex) { parts.push(text.slice(lastIndex, index)); }
		const cleaned = raw.replace(/[.,!?;:)'"]+$/, '');
		const trailing = raw.slice(cleaned.length);
		parts.push(html`<a href="${cleaned}" rel="noopener noreferrer">${cleaned}</a>`);
		if (trailing) { parts.push(trailing); }
		lastIndex = index + raw.length;
	}
	if (lastIndex < text.length) { parts.push(text.slice(lastIndex)); }
	return parts;
}

/**
 * Toggle/action buttons keep a stable accessible name when their tooltip changes.
 * @param {import('../html.js').Raw} iconMarkup
 * @param {string} label
 * @param {{ tooltip?: string, count?: import('../html.js').Raw }} [options]
 */
export function actionContent(iconMarkup, label, { tooltip = label, count } = {}) {
	return html`<span data-action-icon aria-hidden="true">${iconMarkup}</span>
		<span class="sr-only">${label}</span>
		${count}
		<span data-action-tooltip aria-hidden="true">${tooltip}</span>`;
}

/**
 * @param {{ senderName: string, senderIsOwner?: number | boolean, lazy?: boolean }} post
 */
export function postAvatar(post) {
	if (post.senderIsOwner) {
		return html`<img src="${paths.avatar}" alt="" width="40" height="40"${post.lazy && html` loading="lazy"`} />`;
	}
	const initial = Array.from(post.senderName.trim())[0]?.toUpperCase() ?? '?';
	return html`<span aria-hidden="true">${initial}</span>`;
}

/**
 * @param {{ senderName: string, senderIsOwner?: number | boolean }} post
 */
export function postAuthor(post) {
	const adminIcon = html`<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><use href="${paths.composeDialog}icons.svg#admin" /></svg>`;
	return html`<strong>${post.senderName}</strong>
		${Boolean(post.senderIsOwner) && html`<span data-badge="admin" title="Admin">${adminIcon}<span class="sr-only">Admin</span></span>`}`;
}

/**
 * @param {string} timestamp
 * @param {import('./relative-time.js').RelativeTimeOptions} [options]
 */
export function postTime(timestamp, options) {
	return relativeTime(timestamp, options);
}

/**
 * Render the reply link and public reply count for a post.
 * @param {object} opts
 * @param {string} opts.href Server fallback URL opening the reply modal.
 * @param {string} opts.postId Target post ID.
 * @param {number} [opts.replyCount] Current reply count.
 * @param {string} [opts.returnTo] Optional return view context.
 * @param {string} [opts.returnPostId] Optional permalink root post ID.
 */
export function replyControl({ href, postId, replyCount = 0, returnTo = 'feed', returnPostId }) {
	const commentIcon = html`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="${paths.composeDialog}icons.svg#comment" /></svg>`;
	return html`<a href="${href}" data-reply-trigger="${postId}" data-reply-return="${returnTo}"${returnPostId && html` data-reply-return-post="${returnPostId}"`}>
		${actionContent(commentIcon, 'Reply', { count: html`<span data-reply-count>${replyCount}</span>` })}
	</a>`;
}

/**
 * @typedef {object} ReplyPreviewPost
 * @property {string} senderName
 * @property {number | boolean} [senderIsOwner]
 * @property {string} content
 * @property {string} createdAt
 * @property {string | null} [publishedAt]
 * @property {Array<{ id: string, kind: 'image' | 'video', alt: string, width?: number | null, height?: number | null }>} [media]
 */

/**
 * Render the server-rendered parent post preview inside `<compose-dialog>`.
 * @param {ReplyPreviewPost | null | undefined} post
 * @param {(id: string) => string} mediaSrcFor
 * @param {import('./relative-time.js').RelativeTimeOptions} [timeOptions]
 */
export function replyContext(post, mediaSrcFor, timeOptions) {
	const image = post?.media?.find((item) => { return item.kind === 'image'; });
	const video = post?.media?.find((item) => { return item.kind === 'video'; });
	const media = image
		? html`<img src="${mediaSrcFor(image.id)}" alt="${image.alt}"${image.width && image.height && html` width="${image.width}" height="${image.height}"`} />`
		: video && html`Video attachment${video.alt ? `: ${video.alt}` : ''}`;
	return html`<div data-reply-context${!post && html` hidden`}>
		<div data-post-avatar>${post && postAvatar({ senderName: post.senderName, senderIsOwner: post.senderIsOwner })}</div>
		<div data-reply-context-main>
			<header>${post && html`${postAuthor(post)} ${postTime(post.publishedAt ?? post.createdAt, timeOptions)}`}</header>
			<p data-reply-context-body>${post?.content}</p>
			<div data-reply-context-media>${media}</div>
			<p data-replying-to>Replying to <strong>${post?.senderName?.trim() || 'this post'}</strong></p>
		</div>
	</div>`;
}

/**
 * Shared server-rendered `<compose-dialog>` shell wrapping a native modal `<dialog>`.
 * @param {object} opts
 * @param {string} [opts.id]
 * @param {string} [opts.titleId]
 * @param {string} opts.title
 * @param {string} opts.closeHref
 * @param {boolean} [opts.open]
 * @param {ReplyPreviewPost | null} [opts.replyToPost]
 * @param {(id: string) => string} [opts.mediaSrcFor]
 * @param {import('./relative-time.js').RelativeTimeOptions} [opts.timeOptions]
 * @param {string} [opts.error]
 * @param {string} [opts.errorId]
 * @param {import('../html.js').Raw} opts.body
 * @param {import('../html.js').Raw} [opts.attrs] Optional attributes on `<compose-dialog>`.
 */
export function composeDialog({
	id = 'compose-dialog',
	titleId = 'compose-dialog-title',
	title,
	closeHref,
	open = false,
	replyToPost = null,
	mediaSrcFor = (mediaId) => { return `${paths.messagesMedia}?id=${encodeURIComponent(mediaId)}`; },
	timeOptions,
	error,
	errorId = 'compose-error',
	body,
	attrs = html``,
}) {
	const closeIcon = html`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><use href="${paths.composeDialog}icons.svg#close" /></svg>`;
	return html`<compose-dialog${attrs}><dialog id="${id}" closedby="any" data-compose-dialog aria-labelledby="${titleId}"${open && html` open`}>
		<header>
			<h2 id="${titleId}" data-dialog-title>${title}</h2>
			<a href="${closeHref}" aria-label="Close composer" data-dialog-close>${closeIcon}</a>
		</header>
		${replyContext(replyToPost, mediaSrcFor, timeOptions)}
		${error && open && html`<p id="${errorId}" role="alert" data-form-error>${error}</p>`}
		${body}
	</dialog></compose-dialog>`;
}
