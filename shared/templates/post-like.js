import { html } from '../html.js';
import { paths } from '../routes.js';

/**
 * Shared server-rendered light DOM for `<post-like>` across apps.
 * @param {object} opts
 * @param {string} opts.action Form POST endpoint URL.
 * @param {string} [opts.fieldName] Hidden input name carrying the post/message ID.
 * @param {string} opts.postId Target post/message ID.
 * @param {number} [opts.likeCount] Current total likes.
 * @param {boolean} [opts.likedByViewer] Whether the current signed-in viewer liked this item.
 * @param {string} [opts.returnTo] Optional return context hint for non-JS redirects.
 * @param {import('../html.js').Raw} [opts.extraFields] Optional extra hidden inputs for app-specific redirect state.
 */
export function postLike({
	action,
	fieldName = 'messageId',
	postId,
	likeCount = 0,
	likedByViewer = false,
	returnTo = 'feed',
	extraFields = html``,
}) {
	const liked = Boolean(likedByViewer);
	const tooltip = liked ? 'Unlike' : 'Like';
	return html`<post-like><form method="post" action="${action}" data-like-form data-no-enhance>
		<input type="hidden" name="${fieldName}" value="${postId}" />
		<input type="hidden" name="liked" value="${liked ? '0' : '1'}" />
		<input type="hidden" name="returnTo" value="${returnTo}" />
		${extraFields}
		<button type="submit" data-like-button aria-pressed="${liked ? 'true' : 'false'}">
			<span data-action-icon aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><use href="${paths.postLike}icons.svg#heart" /></svg></span>
			<span class="sr-only">Like</span>
			<span data-like-count>${likeCount}</span>
			<span data-action-tooltip aria-hidden="true">${tooltip}</span>
		</button>
	</form></post-like>`;
}
