/** YouTube video URL parsing and privacy-enhanced embed URL builders for Jessages. */

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
	'youtube.com',
	'www.youtube.com',
	'm.youtube.com',
	'music.youtube.com',
	'youtube-nocookie.com',
	'www.youtube-nocookie.com',
]);
const YOUTU_BE_HOSTS = new Set(['youtu.be', 'www.youtu.be']);
const MAX_YOUTUBE_EMBEDS_PER_POST = 3;
const MAX_START_SECONDS = 86_400;

/**
 * @typedef {object} YouTubeVideo
 * @property {string} id
 * @property {number | null} startSeconds
 * @property {string} watchUrl
 * @property {string} embedUrl
 */

/**
 * Parse a YouTube timestamp parameter (`"90"`, `"90s"`, `"1h2m3s"`, `"2m30s"`) into seconds.
 * @param {string | null | undefined} raw
 * @returns {number | null}
 */
export function parseYouTubeTimestamp(raw) {
	if (!raw) { return null; }
	const trimmed = raw.trim().toLowerCase();
	if (!trimmed) { return null; }
	/** @type {number} */
	let seconds;
	if (/^\d+s?$/.test(trimmed)) {
		seconds = Number.parseInt(trimmed, 10);
	} else {
		const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(trimmed);
		if (!match) { return null; }
		const [, hours, minutes, secs] = match;
		if (!hours && !minutes && !secs) { return null; }
		seconds = (hours ? Number.parseInt(hours, 10) * 3600 : 0)
			+ (minutes ? Number.parseInt(minutes, 10) * 60 : 0)
			+ (secs ? Number.parseInt(secs, 10) : 0);
	}
	if (!Number.isInteger(seconds) || seconds < 1 || seconds > MAX_START_SECONDS) {
		return null;
	}
	return seconds;
}

/**
 * Parse a single HTTP(S) URL as a YouTube video link, or return `null` for non-video links.
 * @param {string} rawUrl
 * @returns {YouTubeVideo | null}
 */
export function parseYouTubeUrl(rawUrl) {
	if (typeof rawUrl !== 'string' || !rawUrl) { return null; }
	let url;
	try { url = new URL(rawUrl); } catch { return null; }
	if (url.protocol !== 'http:' && url.protocol !== 'https:') { return null; }
	const host = url.hostname.toLowerCase();
	const segments = url.pathname.split('/').filter(Boolean);

	/** @type {string} */
	let videoId;
	if (YOUTU_BE_HOSTS.has(host)) {
		[videoId = ''] = segments;
	} else if (YOUTUBE_HOSTS.has(host)) {
		if (url.pathname === '/watch' || url.pathname === '/watch/') {
			videoId = url.searchParams.get('v') ?? '';
		} else if (
			segments.length >= 2
			&& (segments[0] === 'shorts' || segments[0] === 'live' || segments[0] === 'embed' || segments[0] === 'v')
		) {
			[, videoId] = segments;
		} else {
			return null;
		}
	} else {
		return null;
	}

	if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) { return null; }

	let rawStart = url.searchParams.get('t') ?? url.searchParams.get('start');
	if (!rawStart && url.hash) {
		const hashParams = new URLSearchParams(url.hash.slice(1));
		rawStart = hashParams.get('t') ?? hashParams.get('start');
	}
	const startSeconds = parseYouTubeTimestamp(rawStart);
	const watchUrl = `https://www.youtube.com/watch?v=${videoId}${startSeconds ? `&t=${startSeconds}s` : ''}`;
	const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&playsinline=1&rel=0${startSeconds ? `&start=${startSeconds}` : ''}`;

	return { id: videoId, startSeconds, watchUrl, embedUrl };
}

/**
 * Extract unique YouTube video links from plain text message content, preserving order.
 * @param {string} text
 * @param {number} [limit]
 * @returns {YouTubeVideo[]}
 */
export function extractYouTubeVideos(text, limit = MAX_YOUTUBE_EMBEDS_PER_POST) {
	if (!text || limit <= 0) { return []; }
	const matches = text.match(/https?:\/\/[^\s<>()[\]"']+/gi) ?? [];
	/** @type {YouTubeVideo[]} */
	const videos = [];
	const seen = new Set();
	for (const raw of matches) {
		const cleaned = raw.replace(/[.,!?;:)'"]+$/, '');
		const parsed = parseYouTubeUrl(cleaned);
		if (!parsed || seen.has(parsed.id)) { continue; }
		seen.add(parsed.id);
		videos.push(parsed);
		if (videos.length >= limit) { break; }
	}
	return videos;
}
