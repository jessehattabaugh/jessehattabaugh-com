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

/** @param {number} bytes @param {number} [digits] */
export function formatMegabytes(bytes, digits) {
	const size = bytes / (1024 * 1024);
	return `${digits === undefined ? size : size.toFixed(digits)} MB`;
}

/** @param {number} seconds */
function formatDuration(seconds) {
	const minutes = seconds / 60;
	if (Number.isInteger(minutes)) { return `${minutes} minute${minutes === 1 ? '' : 's'}`; }
	return `${seconds} second${seconds === 1 ? '' : 's'}`;
}

export const mediaLimits = {
	photoUpload: formatMegabytes(MAX_RAW_IMAGE_BYTES),
	videoUpload: formatMegabytes(MAX_RAW_VIDEO_BYTES),
	photo: formatMegabytes(MAX_IMAGE_BYTES),
	video: formatMegabytes(MAX_VIDEO_BYTES),
	duration: formatDuration(MAX_CONVERTIBLE_VIDEO_SECONDS),
};

export const photoChoice = `a JPEG, PNG, WebP, or GIF photo up to ${mediaLimits.photoUpload}`;
export const videoChoice = `an MP4, WebM, or MOV video up to ${mediaLimits.videoUpload}`;
export const mediaChoice = `Choose ${photoChoice} or ${videoChoice}.`;
export const videoDurationRule = `Videos over ${mediaLimits.video} must be ${mediaLimits.duration} or shorter`;
export const mediaHint = `Photos up to ${mediaLimits.photoUpload} (JPEG, PNG, WebP, GIF) or videos up to ${mediaLimits.videoUpload} (MP4, WebM, MOV). The server compresses photos over ${mediaLimits.photo} and videos over ${mediaLimits.video}. ${videoDurationRule}.`;

const contentRequirement = `(up to ${MAX_CONTENT_LENGTH.toLocaleString('en-US')} characters) or attach a photo or video.`;

/** @typedef {'post' | 'reply' | 'message'} ComposerKind */

/** @param {boolean} owner @param {boolean} isReplying @returns {ComposerKind} */
export function composerKind(owner, isReplying) {
	if (isReplying) { return 'reply'; }
	return owner ? 'post' : 'message';
}

/** @param {ComposerKind} kind @param {string} [senderName] */
export function composerLabels(kind, senderName) {
	if (kind === 'reply') {
		const name = senderName?.trim();
		return {
			title: 'Reply',
			ariaLabel: name ? `Reply to ${name}` : 'Reply',
			cta: 'Write your reply',
			submitLabel: 'Reply',
			validationError: `Write a reply ${contentRequirement}`,
			hint: 'Only you and I can see this reply at first. I can publish your reply and any attachment under your name on the public feed and in RSS.',
		};
	}
	if (kind === 'post') {
		return {
			title: 'New post',
			ariaLabel: 'New post',
			cta: 'What’s happening?',
			submitLabel: 'Post',
			validationError: `Write a post ${contentRequirement}`,
			hint: '',
		};
	}
	return {
		title: 'New message',
		ariaLabel: 'Send message',
		cta: 'Send a message to Jesse',
		submitLabel: 'Send to Jesse',
		validationError: `Write a message ${contentRequirement}`,
		hint: 'Only you and I can see this at first. I can publish your message and any attachment under your name on the public feed and in RSS.',
	};
}
