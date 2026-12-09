import { html } from '../../../shared/html.js';
import { layout } from '../../../shared/templates/layout.js';
import { paths } from '../../../shared/routes.js';
import { accountSettings, signInLink } from '../../../shared/templates/account.js';

/**
 * @typedef {object} MediaItem
 * @property {string} id
 * @property {'image' | 'video'} kind
 * @property {string} mime
 * @property {number} byteSize
 * @property {string} alt
 */

/**
 * @typedef {object} LinkPreviewItem
 * @property {string} id
 * @property {string} url
 * @property {string} title
 * @property {string} description
 * @property {string} siteName
 * @property {boolean} hasImage
 */

/**
 * @typedef {object} FeedPost
 * @property {string} id
 * @property {string} content
 * @property {string} senderName
 * @property {number} [senderIsOwner]
 * @property {string} createdAt
 * @property {string | null} [publishedAt]
 * @property {number} verified
 * @property {number} [isPublic]
 * @property {boolean} [sent]
 * @property {MediaItem[]} [media]
 * @property {LinkPreviewItem[]} [previews]
 */

/**
 * @typedef {object} MessagesData
 * @property {{ id: string, display_name: string, is_owner: number, email?: string | null, email_verified?: number } | null} [user]
 * @property {string} [origin]
 * @property {FeedPost[]} [posts]
 * @property {FeedPost} [selectedPost]
 * @property {Array<{ id: string, display_name: string, href: string }>} [conversations]
 * @property {FeedPost[]} [messages]
 * @property {string} [conversationId]
 * @property {string} [refreshHref]
 * @property {string} [error]
 * @property {string} [notice]
 * @property {boolean} [canSetup]
 * @property {boolean} [canRegister]
 * @property {boolean} [canUpdateEmail]
 * @property {string} [vapidPublicKey]
 * @property {{ name?: string, email?: string, message?: string, alt?: string }} [values]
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
		if (item.kind === 'video') {
			return html`<figure data-media="video">
				<video src="${src}" controls playsinline preload="metadata"></video>
				${item.alt && html`<figcaption>${item.alt}</figcaption>`}
			</figure>`;
		}
		return html`<figure data-media="image">
			<img src="${src}" alt="${item.alt}" loading="lazy" />
		</figure>`;
	})}`;
}

/** @param {LinkPreviewItem[] | undefined} previews */
function linkPreviewCards(previews) {
	if (!previews?.length) { return html``; }
	return html`${previews.map((preview) => {
		const imgSrc = preview.hasImage ? `${paths.messagesMedia}?preview=${encodeURIComponent(preview.id)}` : '';
		return html`<aside aria-label="Link preview" data-og-card>
			<a href="${preview.url}" rel="noopener noreferrer">
				${imgSrc && html`<img src="${imgSrc}" alt="" loading="lazy" />`}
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

	return html`<details data-share data-share-title="${post.senderName} on Jessages" data-share-text="${snippet}" data-share-url="${postUrl}">
		<summary>Share</summary>
		<ul>
			<li><a href="${bskyHref}" rel="noopener noreferrer">Bluesky</a></li>
			<li><a href="${twitterHref}" rel="noopener noreferrer">Twitter / X</a></li>
			<li><a href="${threadsHref}" rel="noopener noreferrer">Threads</a></li>
			<li><a href="${postUrl}">Permalink</a></li>
			<li><button type="button" data-copy-link="${postUrl}" hidden>Copy link</button></li>
		</ul>
	</details>`;
}

/** @param {FeedPost} post @param {{ origin: string, isOwner: boolean, single?: boolean }} options */
function postCard(post, { origin, isOwner, single = false }) {
	const initial = Array.from(post.senderName.trim())[0]?.toUpperCase() ?? '?';
	const permalink = `${paths.messages}?post=${encodeURIComponent(post.id)}`;
	const displayTime = post.publishedAt ?? post.createdAt;
	return html`<article data-post="${post.id}">
		<header>
			${post.senderIsOwner
				? html`<img src="${paths.avatar}" alt="" width="40" height="40" />`
				: html`<span aria-hidden="true">${initial}</span>`}
			<div>
				<strong>${post.senderName}</strong>
				${Boolean(post.senderIsOwner) && html`<span>Admin</span>`}
				<a href="${permalink}" data-target="#main"><time datetime="${displayTime}">${formatTimestamp(displayTime)}</time></a>
			</div>
		</header>
		${post.content && html`<p data-post-body>${linkify(post.content)}</p>`}
		${mediaAttachments(post.media)}
		${linkPreviewCards(post.previews)}
		<footer>
			${shareControls(post, origin)}
			${isOwner && !single && html`
				<form method="post" action="${paths.messagesVisibility}" data-target="#main">
					<input type="hidden" name="messageId" value="${post.id}" />
					<input type="hidden" name="public" value="0" />
					<input type="hidden" name="returnTo" value="feed" />
					<button type="submit" class="btn btn--outline">Remove from feed</button>
				</form>`}
		</footer>
	</article>`;
}

/** @param {MessagesData} data */
function ownerPostComposer(data) {
	return html`<form method="post" action="${paths.messages}" enctype="multipart/form-data" data-target="#main" data-composer aria-label="New post">
		<input type="hidden" name="mode" value="post" />
		<label for="post-content">What’s happening?</label>
		<textarea id="post-content" name="content" rows="3" maxlength="10000" placeholder="Share a post, link, photo, or video…">${data.postValues?.content ?? ''}</textarea>
		<div data-composer-fields>
			<label for="post-media">Photo or video</label>
			<input id="post-media" name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" />
			<label for="post-alt">Alt text</label>
			<input id="post-alt" name="alt" type="text" maxlength="300" placeholder="Optional media description" value="${data.postValues?.alt ?? ''}" />
		</div>
		<div data-media-preview hidden></div>
		<button type="submit" class="btn">Post</button>
	</form>`;
}

/** @param {MessagesData} data */
function composer(data) {
	const canAttachMedia = data.user?.email_verified === 1;
	return html`<form method="post" action="${paths.messages}" ${canAttachMedia && html`enctype="multipart/form-data" `}data-target="#main" data-composer aria-label="Send message">
		${data.conversationId ? html`<input type="hidden" name="conversationId" value="${data.conversationId}" />` : html`
			<label for="recipient">Conversation</label>
			<select id="recipient" name="conversationId" required>
				<option value="">Choose a conversation</option>
				${(data.conversations ?? []).map((conversation) => { return html`<option value="${conversation.id}">${conversation.display_name}</option>`; })}
			</select>`}
		<label for="message">Message</label>
		<textarea id="message" name="message" rows="4" maxlength="10000"${!canAttachMedia && html` required`}>${data.values?.message ?? ''}</textarea>
		${canAttachMedia && html`<div data-composer-fields>
			<label for="message-media">Photo or video (optional)</label>
			<input id="message-media" name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" />
		</div>`}
		<button type="submit" class="btn">Send</button>
	</form>`;
}

/** @param {MessagesData} data */
export function messagesFragment(data = {}) {
	const { user, error, notice, values = {}, origin = '' } = data;
	const isOwner = Boolean(user?.is_owner);

	if (data.selectedPost) {
		return html`
			<article data-messages>
				<header data-feed-header>
					<img src="./icon.svg" alt="" width="48" height="48" />
					<div>
						<h1>Jessages</h1>
						<p>Messages to Jesse</p>
					</div>
					<nav aria-label="Jessages links">
						<a href="${paths.messages}" data-target="#main">Back to feed</a>
						<a href="${paths.messagesFeed}">RSS feed</a>
						<a href="${paths.messagesDocs}">About Jessages</a>
					</nav>
				</header>
				${error && html`<p role="alert">${error}</p>`}
				${notice && html`<p role="status">${notice}</p>`}
				<section aria-label="Post">
					${postCard(data.selectedPost, { origin, isOwner, single: true })}
				</section>
				<p role="status" aria-label="Browser features" data-browser-status></p>
			</article>`;
	}

	function inboxSection() {
		if (user) {
			const emailUnverified = Boolean(user.email && user.email_verified !== 1);
			const unverifiedNotice = html`<p role="status">Verify your email address by clicking the sign-in link sent to ${user.email} before sending messages.</p>
				<p><a href="${paths.login}?returnTo=${encodeURIComponent(paths.messages)}">Request a new sign-in link</a></p>`;
			return html`
				<section aria-label="Direct messages" data-inbox>
					${isOwner && html`<p><a href="${paths.analytics}">Visitor analytics</a></p>`}
					${data.conversations && html`
						<nav aria-label="Conversations"><h2>Conversations</h2><ul>
							${data.conversations.map((conversation) => { return html`<li><a href="${conversation.href}" data-target="#main" ${conversation.id === data.conversationId && html`aria-current="page"`}>${conversation.display_name}</a></li>`; })}
						</ul></nav>`}
					${data.refreshHref ? html`
						<section aria-label="Conversation">
							<h2>Message history</h2>
							${!isOwner && html`<p>Messages you send stay private between you and Jesse unless Jesse chooses to publish them to the feed.</p>`}
							<a href="${data.refreshHref}" data-target="#main" data-poll>Refresh messages</a>
							<ol aria-label="Messages">
								${(data.messages ?? []).map((message) => { return html`
									<li data-sent="${String(Boolean(message.sent))}"><article>
										${message.content && html`<p>${linkify(message.content)}</p>`}
										${mediaAttachments(message.media)}
										${linkPreviewCards(message.previews)}
										<p><strong>${message.senderName}</strong> · <span>${message.verified ? 'Verified' : 'Unverified'}</span>${Boolean(message.isPublic) && html` · <span>Public</span>`} · <time datetime="${message.createdAt}">${formatTimestamp(message.createdAt)}</time></p>
										${isOwner && !message.sent && html`
											<form method="post" action="${paths.messagesVisibility}" data-target="#main">
												<input type="hidden" name="messageId" value="${message.id}" />
												<input type="hidden" name="public" value="${message.isPublic ? '0' : '1'}" />
												<input type="hidden" name="returnTo" value="conversation" />
												<button type="submit" class="btn btn--outline">${message.isPublic ? 'Remove from feed' : 'Make public'}</button>
											</form>`}
									</article></li>`; })}
							</ol>
							${!data.messages?.length && html`<p>No messages yet.</p>`}
							${emailUnverified ? unverifiedNotice : composer(data)}
						</section>` : html`<p>Select a conversation to read messages and reply.</p>${Boolean(data.conversations?.length) && !emailUnverified && composer(data)}`}
					${accountSettings({ user, email: values.email, canRegister: data.canRegister, canUpdateEmail: data.canUpdateEmail, canSetup: data.canSetup })}
				</section>`;
		}
		return html`
			<section aria-label="Direct messages" data-inbox>
				<h2>Message Jesse</h2>
				<p>Send Jesse a message now. Messages stay private unless Jesse publishes them. Verify your email afterward to notify Jesse and read replies.</p>
				<form method="post" action="${paths.messages}" data-target="#main" aria-label="Send message">
					<label for="name">Name</label>
					<input id="name" name="name" autocomplete="name" maxlength="100" required value="${values.name ?? ''}" />
					<label for="email">Email</label>
					<input id="email" name="email" type="email" autocomplete="email" required value="${values.email ?? ''}" />
					<label for="message">Message</label>
					<textarea id="message" name="message" rows="5" maxlength="10000" required>${values.message ?? ''}</textarea>
					<button type="submit" class="btn">Send</button>
				</form>
				${signInLink({ label: 'Sign in to your conversation', explanation: ' to verify your email, notify Jesse for a timely response, and read replies on any device.' })}
			</section>`;
	}

	return html`
		<article data-messages>
			<header data-feed-header>
				<img src="./icon.svg" alt="" width="48" height="48" />
				<div>
					<h1>Jessages</h1>
					<p>Messages to Jesse</p>
				</div>
				<nav aria-label="Jessages links">
					<a href="${paths.messagesFeed}">RSS feed</a>
					<a href="${paths.messagesDocs}">About Jessages</a>
					${data.vapidPublicKey && html`
						<form method="post" action="${paths.messagePush}" data-return="${paths.messages}" data-push data-key="${data.vapidPublicKey}" data-no-enhance hidden>
							<button type="submit" class="btn btn--outline" aria-pressed="false">${user ? 'Enable message notifications' : 'Enable post notifications'}</button>
						</form>`}
				</nav>
			</header>
			${error && html`<p role="alert">${error}</p>`}
			${notice && html`<p role="status">${notice}</p>`}
			<div data-microblog-grid>
				<section aria-label="Public feed" data-feed>
					<h2>Feed</h2>
					${isOwner && ownerPostComposer(data)}
					${data.posts?.length ? html`
						<ol aria-label="Public posts">
							${data.posts.map((post) => { return html`<li>${postCard(post, { origin, isOwner })}</li>`; })}
						</ol>` : html`<p>No public posts yet.</p>`}
				</section>
				${inboxSection()}
			</div>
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
		: 'Short-form posts, photos, videos, and messages with Jesse Hattabaugh.';
	const canonicalUrl = post ? `${origin}${paths.messages}?post=${encodeURIComponent(post.id)}` : `${origin}${paths.messages}`;
	const postImage = post?.media?.find((item) => { return item.kind === 'image'; });
	const ogImage = postImage ? `${origin}${paths.messagesMedia}?id=${encodeURIComponent(postImage.id)}` : `${origin}${paths.avatar}`;

	return layout({
		title: pageTitle,
		path: paths.messages,
		app: 'messages',
		user: data.user,
		description,
		body: messagesFragment(data),
		head: html`
			<link rel="manifest" href="./manifest.webmanifest" />
			<link rel="stylesheet" href="./styles.css" />
			<link rel="alternate" type="application/rss+xml" title="Jessages RSS Feed" href="${paths.messagesFeed}" />
			<meta property="og:type" content="${post ? 'article' : 'website'}" />
			<meta property="og:title" content="${pageTitle}" />
			<meta property="og:description" content="${description}" />
			${origin && html`<meta property="og:url" content="${canonicalUrl}" />`}
			${origin && html`<meta property="og:image" content="${ogImage}" />`}
			<meta name="twitter:card" content="${postImage ? 'summary_large_image' : 'summary'}" />`,
		scripts: html`<script type="module" src="./app.js" data-service-worker="./sw.js" data-scope="./"></script>`,
	});
}
