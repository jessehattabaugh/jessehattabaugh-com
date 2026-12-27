/** Human-readable slug generation and collision resolution for Jessages posts. */

export const MAX_SLUG_LENGTH = 60;
const MIN_WORD_BOUNDARY = 24;

/** @param {string} text */
function stripUrls(text) {
	return text.replace(/https?:\/\/\S+/gi, ' ');
}

/**
 * Convert arbitrary text into a lowercase ASCII URL slug bounded to `MAX_SLUG_LENGTH`.
 * @param {string} text
 * @returns {string}
 */
export function slugifyText(text) {
	const cleaned = text
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/['’]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	if (cleaned.length <= MAX_SLUG_LENGTH) {
		return cleaned;
	}
	const slice = cleaned.slice(0, MAX_SLUG_LENGTH);
	if (cleaned[MAX_SLUG_LENGTH] === '-') {
		return slice.replace(/-+$/g, '');
	}
	const boundary = slice.lastIndexOf('-');
	const truncated = boundary >= MIN_WORD_BOUNDARY ? slice.slice(0, boundary) : slice;
	return truncated.replace(/-+$/g, '');
}

/**
 * Derive a deterministic base slug from a post's text, falling back to media alt text,
 * URL text, or media kind when no descriptive text is present.
 * @param {{ content?: string, alt?: string, mediaKind?: 'image' | 'video' | null }} post
 * @returns {string}
 */
export function baseSlugForPost({ content = '', alt = '', mediaKind = null }) {
	const fromText = slugifyText(stripUrls(content));
	if (fromText) { return fromText; }
	const fromAlt = slugifyText(alt);
	if (fromAlt) { return fromAlt; }
	const fromUrl = slugifyText(content.replace(/https?:\/\//gi, ''));
	if (fromUrl) { return fromUrl; }
	if (mediaKind === 'image') { return 'photo'; }
	if (mediaKind === 'video') { return 'video'; }
	return 'post';
}

/**
 * Pick the lowest available slug matching `baseSlug` or `baseSlug-<n>`.
 * @param {string} baseSlug
 * @param {Set<string>} existingSlugs
 * @returns {string}
 */
export function pickAvailableSlug(baseSlug, existingSlugs) {
	if (!existingSlugs.has(baseSlug)) {
		return baseSlug;
	}
	let suffix = 2;
	while (existingSlugs.has(`${baseSlug}-${suffix}`)) {
		suffix += 1;
	}
	return `${baseSlug}-${suffix}`;
}
