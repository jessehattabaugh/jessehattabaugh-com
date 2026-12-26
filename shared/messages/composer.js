/** Browser checks and file pickers are hints. The Worker verifies the uploaded bytes. */
export const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
export const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 10 * 1024 * 1024;
export const MAX_RAW_VIDEO_BYTES = 90 * 1024 * 1024;
export const MAX_CONVERTIBLE_VIDEO_SECONDS = 60;
export const MAX_CONTENT_LENGTH = 10000;
export const MAX_ALT_LENGTH = 300;

/** @param {boolean} owner @param {boolean} isReplying @param {string} [senderName] */
export function composerLabels(owner, isReplying, senderName) {
	if (isReplying) {
		const name = senderName?.trim();
		return {
			title: 'Reply',
			ariaLabel: name ? `Reply to ${name}` : 'Reply',
			cta: 'Write your reply',
			submitLabel: 'Reply',
			hint: 'Only you and I can see this reply at first. I can publish your reply and any attachment under your name on the public feed and in RSS.',
		};
	}
	if (owner) {
		return { title: 'New post', ariaLabel: 'New post', cta: 'What’s happening?', submitLabel: 'Post', hint: '' };
	}
	return {
		title: 'New message',
		ariaLabel: 'Send message',
		cta: 'Send a message to Jesse',
		submitLabel: 'Send to Jesse',
		hint: 'Only you and I can see this at first. I can publish your message and any attachment under your name on the public feed and in RSS.',
	};
}
