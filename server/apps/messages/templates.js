import { html } from '../../../shared/html.js';
import { layout } from '../../../shared/templates/layout.js';
import { appInstall } from '../../../shared/templates/app-install.js';
import { webCounter } from '../../../shared/templates/web-counter.js';
import { paths } from '../../../shared/routes.js';
import { signInLink, siteAccount } from '../../../shared/templates/account.js';
import { pushSubscription } from '../../../shared/templates/push-subscription.js';
import { extractYouTubeVideos, parseYouTubeUrl } from './youtube.js';

/**
 * @typedef {object} MediaItem
 * @property {string} id
 * @property {'image' | 'video'} kind
 * @property {string} mime
 * @property {number} byteSize
 * @property {string} alt
 * @property {number | null} [width]
 * @property {number | null} [height]
 */

/**
 * @typedef {object} LinkPreviewItem
 * @property {string} id
 * @property {string} url
 * @property {string} title
 * @property {string} description
 * @property {string} siteName
 * @property {boolean} hasImage
 * @property {number | null} [imageWidth]
 * @property {number | null} [imageHeight]
 */

/**
 * @typedef {object} FeedPost
 * @property {string} id
 * @property {string} [conversationId]
 * @property {string} content
 * @property {string} senderName
 * @property {number} [senderIsOwner]
 * @property {string} createdAt
 * @property {string | null} [publishedAt]
 * @property {string | null} [replyToMessageId]
 * @property {number} verified
 * @property {number} [isPublic]
 * @property {boolean} [sent]
 * @property {MediaItem[]} [media]
 * @property {LinkPreviewItem[]} [previews]
 * @property {number} [likeCount]
 * @property {boolean} [likedByViewer]
 * @property {number} [replyCount]
 * @property {FeedPost[]} [replies]
 * @property {boolean} [hasMoreReplies]
 * @property {{ id: string, senderName: string, content: string, isPublic: number } | null} [replyTo]
 */

/**
 * @typedef {object} MessagesData
 * @property {{ id: string, display_name: string, is_owner: number, email?: string | null, email_verified?: number } | null} [user]
 * @property {string} [origin]
 * @property {string} [avatar]
 * @property {FeedPost[]} [posts]
 * @property {FeedPost} [selectedPost]
 * @property {FeedPost[]} [selectedPostReplies]
 * @property {FeedPost[]} [replyAncestors]
 * @property {FeedPost | null} [replyToPost]
 * @property {string} [replyToId]
 * @property {'feed' | 'public' | 'post'} [replyReturnTo]
 * @property {string} [replyReturnPostId]
 * @property {Array<{ id: string, display_name: string, href: string }>} [conversations]
 * @property {{ page: number, prevHref?: string, nextHref?: string }} [conversationsPagination]
 * @property {FeedPost[]} [messages]
 * @property {{ olderHref?: string, newerHref?: string, latestHref?: string }} [messagesPagination]
 * @property {string} [conversationId]
 * @property {string} [refreshHref]
 * @property {'feed' | 'public' | 'inbox'} [view]
 * @property {boolean} [openCompose]
 * @property {string} [error]
 * @property {string} [notice]
 * @property {string} [vapidPublicKey]
 * @property {{ message?: string, alt?: string }} [values]
 * @property {{ content?: string, alt?: string }} [postValues]
 */

/** @param {string} iso */
function formatTimestamp(iso) {
	return iso.replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

/**
 * Render plain text with clickable HTTP(S) URLs; every segment is escaped by `html`.
 * @param {string} text
 */
function linkify(text) {
	const pattern = /https?:\/\/[^\s<>()[\]"']+/gi;
	/** @type {Array<string | import('../../../shared/html.js').Raw>} */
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

/** @param {MediaItem[] | undefined} media */
function mediaAttachments(media) {
	if (!media?.length) { return html``; }
	return html`${media.map((item) => {
		const src = `${paths.messagesMedia}?id=${encodeURIComponent(item.id)}`;
		const hasDims = Boolean(item.width && item.height);
		if (item.kind === 'video') {
			return html`<figure data-media="video">
				<video src="${src}"${hasDims && html` width="${item.width}" height="${item.height}"`} controls playsinline preload="metadata"></video>
				${item.alt && html`<figcaption>${item.alt}</figcaption>`}
			</figure>`;
		}
		return html`<figure data-media="image">
			<img src="${src}" alt="${item.alt}"${hasDims && html` width="${item.width}" height="${item.height}"`} loading="lazy" />
		</figure>`;
	})}`;
}

/** @param {string} name Symbol id in `icons.svg`. @param {number} [size] */
function icon(name, size = 22) {
	return html`<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false"><use href="./icons.svg#${name}" /></svg>`;
}

function profileHeader() {
	return html`<section data-profile aria-labelledby="profile-name">
		<div data-profile-banner>
			<img src="${paths.messages}banner.webp" alt="Mural of cartoon mushrooms painted on a bright blue wall" width="1200" height="400" fetchpriority="high" />
		</div>
		<div data-profile-details>
			<div data-profile-avatar>
				<img src="${paths.profileAvatar}" alt="Jesse Hattabaugh holding an ice cream cone" width="256" height="256" fetchpriority="high" />
			</div>
			<div data-profile-identity>
				<h2 id="profile-name">Jesse Hattabaugh</h2>
				<p data-profile-handle>@jessehattabaugh</p>
			</div>
			<div data-profile-bio>
				<p>Raised by a pack of feral barn cats</p>
				<p>Retro video games, generative AI, Bitcoin, photographs of flowers, mushrooms, weird old cars, country music</p>
				<p>(dude/y’all)</p>
			</div>
			<ul data-profile-meta class="list-plain">
				<li>${icon('pin', 18)}<span>Portland, OR</span></li>
				<li>${icon('link', 18)}<a href="${paths.home}">jessehattabaugh.com</a></li>
				<li>${icon('calendar', 18)}<span>Joined November 2006</span></li>
			</ul>
		</div>
	</section>`;
}

/**
 * Render inline click-to-play YouTube embeds backed by a native fallback link.
 * @param {import('./youtube.js').YouTubeVideo[]} videos
 * @param {LinkPreviewItem[] | undefined} previews
 */
function youtubeEmbeds(videos, previews) {
	if (!videos.length) { return html``; }
	return html`${videos.map((video) => {
		const preview = previews?.find((item) => { return parseYouTubeUrl(item.url)?.id === video.id; });
		const title = preview?.title || '';
		const iframeTitle = title ? `YouTube video: ${title}` : 'YouTube video player';
		const actionLabel = title ? `Play YouTube video: ${title}` : 'Play YouTube video';
		const posterSrc = preview?.hasImage ? `${paths.messagesMedia}?preview=${encodeURIComponent(preview.id)}` : '';
		const imageWidth = preview?.imageWidth;
		const imageHeight = preview?.imageHeight;
		const hasDims = Boolean(imageWidth && imageHeight);
		return html`<figure data-media="youtube">
			<youtube-embed data-video-id="${video.id}" data-embed-src="${video.embedUrl}" data-video-title="${iframeTitle}">
				<a href="${video.watchUrl}" rel="noopener noreferrer" data-youtube-facade>
					${posterSrc && html`<img src="${posterSrc}" alt=""${hasDims && html` width="${imageWidth}" height="${imageHeight}"`} loading="lazy" />`}
					<span data-youtube-play aria-hidden="true">${icon('play')}</span>
					<span data-youtube-label>${actionLabel}</span>
				</a>
			</youtube-embed>
			${title && html`<figcaption>${title}${preview?.description ? ` — ${preview.description}` : ''}</figcaption>`}
		</figure>`;
	})}`;
}

/** @param {LinkPreviewItem[] | undefined} previews @param {Set<string>} [excludedYouTubeIds] */
function linkPreviewCards(previews, excludedYouTubeIds) {
	const visible = previews?.filter((preview) => {
		if (!excludedYouTubeIds?.size) { return true; }
		const youtube = parseYouTubeUrl(preview.url);
		return !youtube || !excludedYouTubeIds.has(youtube.id);
	});
	if (!visible?.length) { return html``; }
	return html`${visible.map((preview) => {
		const imgSrc = preview.hasImage ? `${paths.messagesMedia}?preview=${encodeURIComponent(preview.id)}` : '';
		const hasDims = Boolean(preview.imageWidth && preview.imageHeight);
		return html`<aside aria-label="Link preview" data-og-card class="card">
			<a href="${preview.url}" rel="noopener noreferrer">
				${imgSrc && html`<img src="${imgSrc}" alt=""${hasDims && html` width="${preview.imageWidth}" height="${preview.imageHeight}"`} loading="lazy" />`}
				<div>
					<span>${preview.siteName}</span>
					<strong>${preview.title}</strong>
					${preview.description && html`<p>${preview.description}</p>`}
				</div>
			</a>
		</aside>`;
	})}`;
}

/** @param {FeedPost} post @param {string} origin */
function shareControls(post, origin) {
	const postUrl = `${origin}${paths.messages}?post=${encodeURIComponent(post.id)}`;
	const snippet = Array.from(post.content || `${post.senderName} on Jessages`).slice(0, 200).join('');
	const bskyText = `${snippet} ${postUrl}`;
	const bskyHref = `https://bsky.app/intent/compose?text=${encodeURIComponent(bskyText)}`;
	const twitterHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(snippet)}&url=${encodeURIComponent(postUrl)}`;
	const threadsHref = `https://www.threads.net/intent/post?text=${encodeURIComponent(bskyText)}`;

	return html`<message-share><details data-share data-share-title="${post.senderName} on Jessages" data-share-text="${snippet}" data-share-url="${postUrl}">
		<summary>
			<span data-share-icon aria-hidden="true">${icon('share', 18)}</span>
			<span class="sr-only">Share</span>
			<span data-share-tooltip aria-hidden="true">Share</span>
		</summary>
		<ul class="list-plain">
			<li><a href="${bskyHref}" rel="noopener noreferrer" aria-label="Bluesky share for ${post.senderName}">Bluesky</a></li>
			<li><a href="${twitterHref}" rel="noopener noreferrer" aria-label="Twitter / X share for ${post.senderName}">Twitter / X</a></li>
			<li><a href="${threadsHref}" rel="noopener noreferrer" aria-label="Threads share for ${post.senderName}">Threads</a></li>
			<li><a href="${postUrl}" aria-label="Permalink to post by ${post.senderName}">Permalink</a></li>
			<li><button type="button" data-copy-link="${postUrl}" hidden>Copy link</button></li>
		</ul>
	</details></message-share>`;
}

/** @param {string} href @param {string} label @param {boolean} current */
function tab(href, label, current) {
	return html`<a href="${href}" data-target="#main"${current && html` aria-current="page"`}>${label}</a>`;
}

/**
 * Render the like toggle form and count for a signed-in viewer.
 * @param {{ id: string, likeCount?: number, likedByViewer?: boolean }} post
 * @param {{ returnTo?: string }} [options]
 */
export function likeControl(post, { returnTo = 'feed' } = {}) {
	const liked = Boolean(post.likedByViewer);
	const count = post.likeCount ?? 0;
	const tooltip = liked ? 'Unlike' : 'Like';
	return html`<message-like><form method="post" action="${paths.messagesLike}" data-like-form data-no-enhance>
		<input type="hidden" name="messageId" value="${post.id}" />
		<input type="hidden" name="liked" value="${liked ? '0' : '1'}" />
		<input type="hidden" name="returnTo" value="${returnTo}" />
		<button type="submit" data-like-button aria-pressed="${liked ? 'true' : 'false'}">
			<span data-like-icon aria-hidden="true">${icon('heart', 18)}</span>
			<span class="sr-only">Like</span>
			<span data-like-count>${count}</span>
			<span data-like-tooltip aria-hidden="true">${tooltip}</span>
		</button>
	</form></message-like>`;
}

/**
 * Render the reply link and public reply count for a public post.
 * @param {{ id: string, replyCount?: number }} post
 * @param {{ returnTo?: string, returnPostId?: string }} [options]
 */
export function replyControl(post, { returnTo = 'feed', returnPostId } = {}) {
	const count = post.replyCount ?? 0;
	const params = new URLSearchParams();
	if (returnTo === 'post' && returnPostId) {
		params.set('post', returnPostId);
	} else if (returnTo === 'public') {
		params.set('view', 'public');
	}
	params.set('replyTo', post.id);
	const href = `${paths.messages}?${params}`;
	return html`<a href="${href}" data-reply-trigger="${post.id}" data-reply-return="${returnTo}"${returnPostId && html` data-reply-return-post="${returnPostId}"`}>
		<span data-reply-icon aria-hidden="true">${icon('comment', 18)}</span>
		<span class="sr-only">Reply</span>
		<span data-reply-count>${count}</span>
		<span data-reply-tooltip aria-hidden="true">Reply</span>
	</a>`;
}

/**
 * Render the owner visibility toggle icon button for a post in the feed.
 * @param {{ id: string, isPublic?: number }} post
 * @param {{ returnTo?: string, returnPostId?: string }} [options]
 */
function visibilityControl(post, { returnTo = 'feed', returnPostId } = {}) {
	const isPublic = Boolean(post.isPublic);
	const label = isPublic ? 'Remove from feed' : 'Make public';
	return html`<form method="post" action="${paths.messagesVisibility}" aria-label="Change post visibility" data-visibility-form data-target="#main">
		<input type="hidden" name="messageId" value="${post.id}" />
		<input type="hidden" name="public" value="${isPublic ? '0' : '1'}" />
		<input type="hidden" name="returnTo" value="${returnTo}" />
		${returnPostId && html`<input type="hidden" name="returnPostId" value="${returnPostId}" />`}
		<button type="submit" data-visibility-button data-visibility-state="${isPublic ? 'public' : 'private'}">
			<span data-visibility-icon aria-hidden="true">${icon(isPublic ? 'eye-off' : 'eye', 18)}</span>
			<span class="sr-only">${label}</span>
			<span data-visibility-tooltip aria-hidden="true">${label}</span>
		</button>
	</form>`;
}

/** @param {FeedPost} post @param {{ origin: string, isOwner: boolean, isSignedIn?: boolean, single?: boolean, isReply?: boolean, returnTo?: string, returnPostId?: string, threadPrev?: boolean, threadNext?: boolean }} options */
function postCard(post, { origin, isOwner, isSignedIn = false, single = false, isReply = false, returnTo = 'feed', returnPostId, threadPrev = false, threadNext = false }) {
	const initial = Array.from(post.senderName.trim())[0]?.toUpperCase() ?? '?';
	const permalink = `${paths.messages}?post=${encodeURIComponent(post.id)}`;
	const displayTime = post.publishedAt ?? post.createdAt;
	const isPublic = Boolean(post.isPublic);
	const canDm = isOwner && !post.senderIsOwner && Boolean(post.conversationId);
	const dmLabel = !isPublic && !isReply ? 'Reply' : 'Direct message';
	const dmAriaLabel = !isPublic && !isReply ? `Reply to ${post.senderName}` : `Direct message ${post.senderName}`;
	const actionReturnTo = single ? 'post' : returnTo;
	const actionReturnPostId = single ? post.id : returnPostId;
	const videos = extractYouTubeVideos(post.content);
	const excludedYouTubeIds = new Set(videos.map((video) => { return video.id; }));
	return html`<article id="post-${post.id}" data-post="${post.id}"${threadPrev && html` data-thread-prev`}${threadNext && html` data-thread-next`}>
		<div data-post-avatar>
			${post.senderIsOwner
		? html`<img src="${paths.avatar}" alt="" width="40" height="40" loading="lazy" />`
		: html`<span aria-hidden="true">${initial}</span>`}
			${threadNext && html`<span data-thread-line aria-hidden="true"></span>`}
		</div>
		<div data-post-content>
			<header>
				<strong>${post.senderName}</strong>
				${Boolean(post.senderIsOwner) && html`<span data-badge="admin">Admin</span>`}
				${!isPublic && html`<span data-badge="private">Private</span>`}
				<a href="${permalink}" data-target="#main"><time datetime="${displayTime}">${formatTimestamp(displayTime)}</time></a>
			</header>
			${post.content && html`<p data-post-body>${linkify(post.content)}</p>`}
			${mediaAttachments(post.media)}
			${youtubeEmbeds(videos, post.previews)}
			${linkPreviewCards(post.previews, excludedYouTubeIds)}
			<footer>
				${isPublic && replyControl(post, { returnTo: actionReturnTo, returnPostId: actionReturnPostId })}
				${isSignedIn && likeControl(post, { returnTo: actionReturnTo })}
				${isPublic && shareControls(post, origin)}
				${canDm && html`<a href="${paths.messages}?conversationId=${encodeURIComponent(post.conversationId ?? '')}" data-target="#main" data-action-link aria-label="${dmAriaLabel}">
					<span data-action-icon aria-hidden="true">${icon('reply', 18)}</span>
					<span data-action-tooltip aria-hidden="true">${dmLabel}</span>
				</a>`}
				${isOwner && !single && visibilityControl(post, { returnTo, returnPostId })}
			</footer>
		</div>
	</article>`;
}

/**
 * Render a post list item and any nested replies beneath it as a sibling list so
 * parent article selectors remain scoped to the parent post.
 * @param {FeedPost} post
 * @param {{ origin: string, isOwner: boolean, isSignedIn?: boolean, isReply?: boolean, returnTo?: string, returnPostId?: string, hasNextSibling?: boolean }} options
 * @returns {import('../../../shared/html.js').Raw}
 */
function postThreadItem(post, options) {
	const replies = post.replies ?? [];
	const hasMoreReplies = Boolean(post.hasMoreReplies) && replies.length === 0;
	const threadPrev = Boolean(options.isReply);
	const threadNext = replies.length > 0 || hasMoreReplies || Boolean(options.hasNextSibling);
	return html`<li>
		${postCard(post, { ...options, threadPrev, threadNext })}
		${replies.length ? html`<ol class="list-plain" aria-label="Replies to ${post.senderName}" data-post-replies>
			${replies.map((reply, index) => {
		return postThreadItem(reply, {
			...options,
			isReply: true,
			hasNextSibling: index < replies.length - 1 || Boolean(options.hasNextSibling),
		});
	})}
		</ol>` : html``}
		${hasMoreReplies && html`<div data-thread-continue${options.hasNextSibling && html` data-thread-next`}>
			<div data-thread-continue-rail aria-hidden="true"><span data-thread-line></span></div>
			<a href="${paths.messages}?post=${encodeURIComponent(post.id)}" data-target="#main">Continue this thread</a>
		</div>`}
	</li>`;
}

/** @param {FeedPost | null | undefined} post */
function replyContext(post) {
	if (!post) {
		return html`<div data-reply-context hidden></div>`;
	}
	const initial = Array.from(post.senderName.trim())[0]?.toUpperCase() ?? '?';
	const displayTime = post.publishedAt ?? post.createdAt;
	const firstImage = post.media?.find((item) => { return item.kind === 'image'; });
	const firstVideo = !firstImage ? post.media?.find((item) => { return item.kind === 'video'; }) : undefined;
	return html`<div data-reply-context>
		<div data-reply-context-avatar>
			${post.senderIsOwner
		? html`<img src="${paths.avatar}" alt="" width="40" height="40" />`
		: html`<span aria-hidden="true">${initial}</span>`}
			<span data-reply-thread-line aria-hidden="true"></span>
		</div>
		<div data-reply-context-main>
			<header>
				<strong>${post.senderName}</strong>
				${Boolean(post.senderIsOwner) && html`<span data-badge="admin">Admin</span>`}
				<time datetime="${displayTime}">${formatTimestamp(displayTime)}</time>
			</header>
			${post.content && html`<p data-reply-context-body>${post.content}</p>`}
			${firstImage && html`<div data-reply-context-media><img src="${paths.messagesMedia}?id=${encodeURIComponent(firstImage.id)}" alt="${firstImage.alt}"${firstImage.width && firstImage.height && html` width="${firstImage.width}" height="${firstImage.height}"`} /></div>`}
			${firstVideo && html`<p data-reply-context-media>Video attachment${firstVideo.alt ? `: ${firstVideo.alt}` : ''}</p>`}
			<p data-replying-to>Replying to <strong>${post.senderName}</strong></p>
		</div>
	</div>`;
}

const mediaHint = 'Photos up to 20 MB (JPEG, PNG, WebP, GIF) or videos up to 90 MB (MP4, WebM, MOV). The server compresses photos over 2 MB and videos over 10 MB. Videos over 10 MB must be 1 minute or shorter.';
const defaultNonOwnerHint = 'Only you and I can see this at first. I can publish your message and any attachment under your name on the public feed and in RSS.';
const replyNonOwnerHint = 'Only you and I can see this reply at first. I can publish your reply and any attachment under your name on the public feed and in RSS.';

/** @param {MessagesData} data @param {'feed' | 'modal'} placement */
function composeForm(data, placement) {
	const isOwner = Boolean(data.user?.is_owner);
	const isModal = placement === 'modal';
	const isReplying = isModal && Boolean(data.replyToPost);
	const prefix = isModal ? 'modal-compose' : 'feed-compose';
	const restoreDraft = isModal ? Boolean(data.openCompose) : !data.openCompose;
	const hasError = Boolean(data.error) && restoreDraft;
	const errorId = isModal ? 'compose-error' : 'messages-error';
	const defaultAriaLabel = isOwner ? 'New post' : 'Send message';
	const defaultCta = isOwner ? 'What’s happening?' : 'Send a message to Jesse';
	const defaultSubmitLabel = isOwner ? 'Post' : 'Send to Jesse';
	const ariaLabel = isReplying ? `Reply to ${data.replyToPost?.senderName ?? ''}` : defaultAriaLabel;
	const cta = isReplying ? 'Write your reply' : defaultCta;
	const submitLabel = isReplying ? 'Reply' : defaultSubmitLabel;
	const hintText = isReplying ? replyNonOwnerHint : defaultNonOwnerHint;
	const fieldName = isOwner ? 'content' : 'message';
	const mediaLabel = isOwner ? 'Photo or video' : 'Photo or video (optional)';
	const canAttachMedia = isOwner || data.user?.email_verified === 1;
	let modalReturnTo = 'feed';
	if (isReplying && data.replyReturnTo) { modalReturnTo = data.replyReturnTo; }
	else if (data.selectedPost) { modalReturnTo = 'post'; }
	else if (data.view === 'public') { modalReturnTo = 'public'; }
	const modalReturnPostId = isReplying && data.replyReturnPostId !== undefined
		? data.replyReturnPostId
		: (data.selectedPost?.id ?? '');
	let textValue = '';
	if (restoreDraft) {
		textValue = isOwner ? (data.postValues?.content ?? '') : (data.values?.message ?? '');
	}
	const altValue = isOwner && restoreDraft ? (data.postValues?.alt ?? '') : '';
	const describedByParts = [];
	if (!isOwner) { describedByParts.push(`${prefix}-message-hint`); }
	if (hasError) { describedByParts.push(errorId); }
	const describedBy = describedByParts.join(' ');
	let avatarImg;
	if (isOwner) {
		avatarImg = html`<img src="${paths.avatar}" alt="" width="40" height="40" />`;
	} else if (data.avatar) {
		avatarImg = html`<img src="${data.avatar}" alt="" width="40" height="40" referrerpolicy="no-referrer" />`;
	} else {
		avatarImg = icon('account');
	}
	return html`<message-composer><form method="post" action="${paths.messages}" ${canAttachMedia && html`enctype="multipart/form-data" `}data-target="#main" data-no-enhance data-composer data-composer-layout="twitter" aria-label="${ariaLabel}"${isModal && html` data-default-aria-label="${defaultAriaLabel}" data-default-cta="${defaultCta}" data-default-submit="${defaultSubmitLabel}" data-default-hint="${defaultNonOwnerHint}"`}>
		${isOwner && html`<input type="hidden" name="mode" value="post" />`}
		${isModal && html`<input type="hidden" name="composer" value="modal" />
		<input type="hidden" name="replyTo" value="${isReplying ? (data.replyToPost?.id ?? '') : ''}" />
		<input type="hidden" name="returnTo" value="${modalReturnTo}" />
		<input type="hidden" name="returnPostId" value="${modalReturnPostId}" />`}
		<div data-composer-avatar>${avatarImg}</div>
		<div data-composer-main>
			<label for="${prefix}-text" class="sr-only">${cta}</label>
			<textarea id="${prefix}-text" name="${fieldName}" rows="2" maxlength="10000" placeholder="${cta}"${hasError && html` aria-invalid="true"`}${describedBy && html` aria-describedby="${describedBy}"`}${!canAttachMedia && html` required`}>${textValue}</textarea>
			${isOwner && html`<div data-composer-fields data-media-alt>
				<label for="${prefix}-alt">Alt text</label>
				<input id="${prefix}-alt" name="alt" type="text" maxlength="300" placeholder="Describe the photo or video" value="${altValue}" />
			</div>`}
			<div data-media-preview hidden></div>
			<button type="button" class="btn btn--outline" data-remove-media hidden>Remove attachment</button>
			<div data-upload-progress hidden>
				<label for="${prefix}-upload-progress" data-upload-label>Uploading…</label>
				<progress id="${prefix}-upload-progress" max="100"></progress>
				<p role="status" data-upload-status></p>
			</div>
			<p id="${prefix}-client-error" role="alert" data-client-error hidden></p>
			${!isOwner && html`<p id="${prefix}-message-hint" data-hint>${hintText}</p>`}
			<div data-composer-actions>
				${canAttachMedia && html`<div data-composer-tools>
					<label for="${prefix}-media" data-media-trigger title="${mediaLabel}">${icon('media', 20)}<span class="sr-only">${mediaLabel}</span></label>
					<input id="${prefix}-media" name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" aria-describedby="${prefix}-media-hint" data-media-input />
					<p id="${prefix}-media-hint" class="sr-only">${mediaHint}</p>
				</div>`}
				<button type="submit" class="btn" data-composer-submit>${submitLabel}</button>
			</div>
		</div>
	</form></message-composer>`;
}

/** @param {MessagesData} data */
function replyComposer(data) {
	const canAttachMedia = data.user?.email_verified === 1;
	const pickConversation = !data.conversationId;
	const prefix = 'reply';
	return html`<message-composer><form method="post" action="${paths.messages}" ${canAttachMedia && html`enctype="multipart/form-data" `}data-target="#main" data-no-enhance data-composer aria-label="Send message">
		${data.conversationId && html`<input type="hidden" name="conversationId" value="${data.conversationId}" />`}
		${pickConversation && html`
			<label for="recipient">Conversation</label>
			<select id="recipient" name="conversationId" required>
				<option value="">Choose a conversation</option>
				${(data.conversations ?? []).map((conversation) => { return html`<option value="${conversation.id}">${conversation.display_name}</option>`; })}
			</select>`}
		<label for="message">Message</label>
		<textarea id="message" name="message" rows="4" maxlength="10000"${data.error && !data.openCompose && html` aria-describedby="messages-error" aria-invalid="true"`}${!canAttachMedia && html` required`}>${data.values?.message ?? ''}</textarea>
		${canAttachMedia && html`<div data-composer-fields>
			<label for="${prefix}-media">Photo or video (optional)</label>
			<input id="${prefix}-media" name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" aria-describedby="${prefix}-media-hint" />
			<p id="${prefix}-media-hint" data-hint>${mediaHint}</p>
		</div>
		<div data-media-preview hidden></div>
		<button type="button" class="btn btn--outline" data-remove-media hidden>Remove attachment</button>`}
		<div data-upload-progress hidden>
			<label for="${prefix}-upload-progress" data-upload-label>Uploading…</label>
			<progress id="${prefix}-upload-progress" max="100"></progress>
			<p role="status" data-upload-status></p>
		</div>
		<p id="${prefix}-client-error" role="alert" data-client-error hidden></p>
		<button type="submit" class="btn">Send</button>
	</form></message-composer>`;
}

/** @param {MessagesData} data */
function toolbarAccount({ user, avatar }) {
	const handle = user?.email?.split('@')[0];
	const trigger = html`
		<span data-avatar>${avatar ? html`<img src="${avatar}" alt="" width="40" height="40" referrerpolicy="no-referrer" />` : icon('account')}</span>
		<span data-identity>
			<strong>${user?.display_name ?? 'Signed out'}</strong>
			${handle && html`<span>@${handle}</span>`}
		</span>
		${icon('more')}`;
	return html`${siteAccount({ user: user ?? null, trigger })}`;
}

/** @param {MessagesData} data */
export function messagesFragment(data = {}) {
	const { user, error, notice, origin = '' } = data;
	const isOwner = Boolean(user?.is_owner);
	const view = data.view ?? 'feed';
	const emailUnverified = Boolean(user) && user?.email_verified !== 1;
	const showingAll = isOwner && view === 'feed';
	const inboxHref = `${paths.messages}?view=inbox`;

	const unverifiedNotice = user?.email
		? html`<p role="status">Before you send a message, enter the code I sent to ${user.email} to confirm your email address.</p>
			<p><a href="${paths.login}?checkEmail=1&amp;returnTo=${encodeURIComponent(paths.messages)}">Enter email code</a></p>`
		: html`<p role="status">Add and verify an email address before sending messages.</p>
			<p><a href="${paths.profile}?returnTo=${encodeURIComponent(paths.messages)}">Verify an email address</a></p>`;

	const conversationPagination = data.conversationsPagination;
	const conversationList = data.conversations && html`
		<nav aria-label="Conversations"><h2>Conversations</h2><ul class="list-plain">
			${data.conversations.map((conversation) => { return html`<li><a href="${conversation.href}" data-target="#main" ${conversation.id === data.conversationId && html`aria-current="page"`}>${conversation.display_name}</a></li>`; })}
		</ul>
		${(conversationPagination?.prevHref || conversationPagination?.nextHref) && html`
			<div data-pagination>
				${conversationPagination.prevHref && html`<a href="${conversationPagination.prevHref}" data-target="#main">Newer conversations</a>`}
				${conversationPagination.nextHref && html`<a href="${conversationPagination.nextHref}" data-target="#main">Older conversations</a>`}
			</div>`}
		</nav>`;

	function conversationPanel() {
		return html`<section aria-label="Conversation">
			<h2>Message history</h2>
			${!isOwner && html`<p>Choose “New message” to write back. If I publish one of your messages, you’ll see “Public” next to your name.</p>`}
			<message-thread>
				<div data-pagination>
					<a href="${data.refreshHref}" data-target="#main"${!data.messagesPagination?.newerHref && html` data-poll`}>Refresh messages</a>
					${data.messagesPagination?.olderHref && html`<a href="${data.messagesPagination.olderHref}" data-target="#main">Older messages</a>`}
					${data.messagesPagination?.newerHref && html`<a href="${data.messagesPagination.newerHref}" data-target="#main">Newer messages</a>`}
					${data.messagesPagination?.latestHref && html`<a href="${data.messagesPagination.latestHref}" data-target="#main">Latest messages</a>`}
				</div>
				<ol class="list-plain" aria-label="Messages">
					${(data.messages ?? []).map((message) => {
		const videos = extractYouTubeVideos(message.content);
		const excludedYouTubeIds = new Set(videos.map((video) => { return video.id; }));
		return html`<li data-message-id="${message.id}" data-sent="${String(Boolean(message.sent))}"><article>
						${message.replyTo && html`<p data-reply-ref>Replying to <a href="${paths.messages}?post=${encodeURIComponent(message.replyTo.id)}" data-target="#main">${message.replyTo.senderName}</a></p>`}
						${message.content && html`<p>${linkify(message.content)}</p>`}
						${mediaAttachments(message.media)}
						${youtubeEmbeds(videos, message.previews)}
						${linkPreviewCards(message.previews, excludedYouTubeIds)}
						<p data-message-meta><strong>${message.senderName}</strong> · <span>${message.verified ? 'Verified' : 'Unverified'}</span>${Boolean(message.isPublic) && html` · <span>Public</span>`} · <time datetime="${message.createdAt}">${formatTimestamp(message.createdAt)}</time></p>
						${isOwner && !message.sent && html`
							<form method="post" action="${paths.messagesVisibility}" aria-label="Change message visibility" data-target="#main">
								<input type="hidden" name="messageId" value="${message.id}" />
								<input type="hidden" name="public" value="${message.isPublic ? '0' : '1'}" />
								<input type="hidden" name="returnTo" value="conversation" />
								<button type="submit" class="btn btn--outline">${message.isPublic ? 'Remove from feed' : 'Make public'}</button>
							</form>`}
					</article></li>`;
	})}
				</ol>
			</message-thread>
			${!data.messages?.length && html`<p>No messages yet.</p>`}
			${isOwner && (emailUnverified ? unverifiedNotice : replyComposer(data))}
		</section>`;
	}

	/** @type {import('../../../shared/html.js').Raw} */
	let timeline;
	if (data.selectedPost) {
		const selected = data.selectedPost;
		const ancestors = data.replyAncestors ?? [];
		const replies = data.selectedPostReplies ?? [];
		timeline = html`<section aria-label="Post">
				${ancestors.map((ancestor, index) => {
		return postCard(ancestor, {
			origin,
			isOwner,
			isSignedIn: Boolean(user),
			returnTo: 'post',
			returnPostId: selected.id,
			threadPrev: index > 0,
			threadNext: true,
		});
	})}
				${postCard(selected, {
		origin,
		isOwner,
		isSignedIn: Boolean(user),
		single: true,
		threadPrev: ancestors.length > 0,
		threadNext: replies.length > 0,
	})}
			</section>
			${replies.length ? html`<section aria-label="Replies" data-replies>
				<h2 class="sr-only">Replies</h2>
				<ol class="list-plain" aria-label="Replies">
					${replies.map((reply, index) => {
		return postThreadItem(reply, {
			origin,
			isOwner,
			isSignedIn: Boolean(user),
			isReply: true,
			returnTo: 'post',
			returnPostId: selected.id,
			hasNextSibling: index < replies.length - 1,
		});
	})}
				</ol>
			</section>` : html``}`;
	} else if (view === 'inbox') {
		if (data.refreshHref) {
			timeline = html`${isOwner && conversationList}${conversationPanel()}`;
		} else if (isOwner) {
			timeline = html`${conversationList}<p>Select a conversation to read messages and reply.</p>`;
		} else {
			timeline = html`<section aria-label="Conversation"><h2>Message history</h2><p>Nothing here yet. Choose “New message” to write to me. My replies will show up here too.</p></section>`;
		}
	} else {
		const label = showingAll ? 'All messages' : 'Public posts';
		const feedReturnTo = view === 'public' ? 'public' : 'feed';
		timeline = html`<section aria-label="${showingAll ? 'All messages feed' : 'Public feed'}" data-feed>
			${data.posts?.length ? html`
				<ol class="list-plain" aria-label="${label}" data-feed-list>
					${data.posts.map((post) => { return postThreadItem(post, { origin, isOwner, isSignedIn: Boolean(user), returnTo: feedReturnTo }); })}
				</ol>` : html`<p>${showingAll ? 'No messages yet.' : 'There’s nothing in the public feed yet.'}</p>`}
		</section>`;
	}

	const tabs = user && !data.selectedPost && html`<nav aria-label="Feed views" data-feed-tabs>
		${isOwner
		? html`${tab(paths.messages, 'All messages', view === 'feed')}${tab(`${paths.messages}?view=public`, 'Public', view === 'public')}${tab(inboxHref, 'Conversations', view === 'inbox')}`
		: html`${tab(paths.messages, 'Feed', view === 'feed')}${tab(inboxHref, 'My messages', view === 'inbox')}`}
	</nav>`;

	const defaultDialogTitle = isOwner ? 'New post' : 'New message';
	const isReplyingModal = Boolean(data.replyToPost);
	const dialogTitle = isReplyingModal ? 'Reply' : defaultDialogTitle;
	const composeBody = emailUnverified
		? html`<p>Confirm your email address first. Then you can send me a message.</p>`
		: composeForm(data, 'modal');

	const baseParams = new URLSearchParams();
	if (data.selectedPost) { baseParams.set('post', data.selectedPost.id); }
	else if (view === 'inbox' && data.conversationId) { baseParams.set('conversationId', data.conversationId); }
	else if (view === 'inbox') { baseParams.set('view', 'inbox'); }
	else if (view === 'public') { baseParams.set('view', 'public'); }
	const closeComposeHref = baseParams.size ? `${paths.messages}?${baseParams}` : paths.messages;
	const composeParams = new URLSearchParams(baseParams);
	composeParams.set('compose', '1');
	const composeHref = `${paths.messages}?${composeParams}`;
	const loginHref = `${paths.login}?returnTo=${encodeURIComponent(closeComposeHref)}`;

	return html`
		<article data-messages>
			<aside data-toolbar aria-label="Jessages toolbar">
				<a href="${paths.messages}" data-target="#main" data-brand aria-label="Jessages home"><img src="./icon.svg" alt="" width="32" height="32" /></a>
				<div data-toolbar-items>
					<nav aria-label="Jessages links">
						<a href="${paths.messages}" data-target="#main"${!data.selectedPost && view !== 'inbox' && html` aria-current="page"`}>${icon('home')}<span>Home</span></a>
						${user && html`<a href="${inboxHref}" data-target="#main"${view === 'inbox' && html` aria-current="page"`}>${icon('messages')}<span>Inbox</span></a>`}
						<a href="${paths.messagesFeed}">${icon('rss')}<span>RSS feed</span></a>
						<a href="${paths.messagesDocs}">${icon('info')}<span>About Jessages</span></a>
						${isOwner && html`<a href="${paths.analytics}">${icon('analytics')}<span>Visitor analytics</span></a>`}
					</nav>
					<app-install>
						<button type="button" data-install hidden>${icon('install')}<span>Install app</span></button>
						<a href="${paths.install}" data-install-instructions>${icon('install')}<span>Install app</span></a>
					</app-install>
					${data.vapidPublicKey && pushSubscription({
						action: paths.messagePush,
						returnTo: paths.messages,
						vapidPublicKey: data.vapidPublicKey,
						label: user ? 'Enable message notifications' : 'Enable notifications',
						icon: icon('bell'),
					})}
				</div>
				${user
					? html`<a href="${composeHref}" data-compose-trigger>${icon('compose')}<span>${isOwner ? 'New post' : 'New message'}</span></a>`
					: html`<a href="${loginHref}" data-compose-trigger>${icon('login')}<span>Sign In</span></a>`}
				${toolbarAccount(data)}
			</aside>
			<div data-timeline>
				<header data-feed-header>
					<div>
						<h1>Jessages</h1>
						<p>Messages to Jesse</p>
					</div>
					${data.selectedPost && html`<a href="${paths.messages}" data-target="#main">Back to feed</a>`}
				</header>
				${!data.selectedPost && view !== 'inbox' && profileHeader()}
				${tabs}
				${error && !data.openCompose && html`<p id="messages-error" role="alert">${error}</p>`}
				${notice && html`<p role="status">${notice}</p>`}
				${emailUnverified && unverifiedNotice}
				${!user && html`<section aria-label="Message Jesse"><h2>Want to send Jesse a message?</h2>
					${signInLink({ label: 'Create an account or sign in', button: true })}
				</section>`}
				${user && !emailUnverified && !data.selectedPost && view !== 'inbox' && html`<section aria-label="${isOwner ? 'New post' : 'Message Jesse'}" data-feed-composer>${composeForm(data, 'feed')}</section>`}
				${timeline}
			</div>
			<aside data-sidebar aria-label="More">
				${isOwner && view !== 'inbox' && !data.selectedPost && conversationList && html`<section aria-label="Inbox">${conversationList}</section>`}
				<footer>
					${webCounter()}
					${appInstall()}
				</footer>
			</aside>
			${user && html`<compose-dialog><dialog id="compose-dialog" closedby="any" data-compose-dialog aria-labelledby="compose-dialog-title"${data.openCompose && html` open`}>
				<header>
					<h2 id="compose-dialog-title" data-default-title="${defaultDialogTitle}">${dialogTitle}</h2>
					<a href="${closeComposeHref}" aria-label="Close composer" data-dialog-close>${icon('close')}</a>
				</header>
				${replyContext(data.replyToPost)}
				${error && data.openCompose && html`<p id="compose-error" role="alert">${error}</p>`}
				${composeBody}
			</dialog></compose-dialog>`}
			<p role="status" aria-label="Browser features" data-browser-status></p>
		</article>`;
}

/** @param {MessagesData} [data] */
export function messagesPage(data = {}) {
	const origin = data.origin ?? '';
	const post = data.selectedPost;
	const pageTitle = post ? `${post.senderName} on Jessages` : 'Jessages — Messages to Jesse';
	const description = post
		? Array.from(post.content || `${post.senderName} shared a post on Jessages.`).slice(0, 200).join('')
		: 'Read my posts, subscribe to the RSS feed or send me a message.';
	const canonicalUrl = post ? `${origin}${paths.messages}?post=${encodeURIComponent(post.id)}` : `${origin}${paths.messages}`;
	const postImage = post?.media?.find((item) => { return item.kind === 'image'; });
	const ogImage = postImage ? `${origin}${paths.messagesMedia}?id=${encodeURIComponent(postImage.id)}` : `${origin}${paths.avatar}`;

	return layout({
		title: pageTitle,
		path: paths.messages,
		app: 'messages',
		sidebarControls: true,
		description,
		body: messagesFragment(data),
		head: html`
			<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
			<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />
			<link rel="alternate" type="application/rss+xml" title="Jessages RSS Feed" href="${paths.messagesFeed}" />
			<meta property="og:type" content="${post ? 'article' : 'website'}" />
			<meta property="og:title" content="${pageTitle}" />
			<meta property="og:description" content="${description}" />
			${origin && html`<meta property="og:url" content="${canonicalUrl}" />`}
			${origin && html`<meta property="og:image" content="${ogImage}" />`}
			<meta name="twitter:card" content="${postImage ? 'summary_large_image' : 'summary'}" />`,
		scripts: html`<script type="module" src="./app.js" data-service-worker="./sw.js"></script>`,
	});
}
