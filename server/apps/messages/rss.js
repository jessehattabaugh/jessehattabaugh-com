/** RSS 2.0 feed renderer for public Jessages posts. */
import { paths, messagePostPath } from '../../../shared/routes.js';

/** @param {string} value */
function escapeXml(value) {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

/**
 * @typedef {object} RssPost
 * @property {string} id
 * @property {string} slug
 * @property {string} content
 * @property {string} senderName
 * @property {string} createdAt
 * @property {string | null} [publishedAt]
 * @property {Array<{ id: string, kind: 'image' | 'video', mime: string, byteSize: number, alt: string }>} media
 * @property {Array<{ id: string, url: string, title: string, description: string, siteName: string }>} previews
 */

/**
 * @param {RssPost[]} posts
 * @param {string} origin
 * @returns {string}
 */
export function renderRssFeed(posts, origin) {
	const feedUrl = `${origin}${paths.messagesFeed}`;
	const siteUrl = `${origin}${paths.messages}`;
	const lastBuildSource = posts[0]?.publishedAt ?? posts[0]?.createdAt;
	const lastBuild = lastBuildSource ? new Date(lastBuildSource).toUTCString() : new Date().toUTCString();

	const items = posts.map((post) => {
		const postUrl = `${origin}${messagePostPath(post.slug)}`;
		// Keep the legacy ID-based URL as the GUID so existing RSS readers do not re-deliver posts.
		const guidUrl = `${siteUrl}?post=${encodeURIComponent(post.id)}`;
		const pubDate = new Date(post.publishedAt ?? post.createdAt).toUTCString();
		const firstLine = post.content.split(/\r?\n/).find((line) => { return line.trim().length > 0; }) ?? '';
		const firstLineChars = Array.from(firstLine);
		const summary = firstLine ? firstLineChars.slice(0, 80).join('') : `${post.senderName} shared ${post.media[0]?.kind ?? 'a post'}`;
		const title = firstLineChars.length > 80 ? `${summary}…` : summary;

		const descriptionParts = [];
		if (post.content) {
			descriptionParts.push(`<p>${escapeXml(post.content).replace(/\r?\n/g, '<br />')}</p>`);
		}
		for (const item of post.media) {
			const mediaUrl = `${origin}${paths.messagesMedia}?id=${encodeURIComponent(item.id)}`;
			if (item.kind === 'image') {
				descriptionParts.push(`<p><img src="${escapeXml(mediaUrl)}" alt="${escapeXml(item.alt)}" /></p>`);
			} else {
				descriptionParts.push(`<p><a href="${escapeXml(mediaUrl)}">Watch video</a></p>`);
			}
		}
		for (const preview of post.previews) {
			descriptionParts.push(`<p><a href="${escapeXml(preview.url)}">${escapeXml(preview.title || preview.url)}</a>${preview.description ? ` — ${escapeXml(preview.description)}` : ''}</p>`);
		}

		const [firstMedia] = post.media;
		const enclosure = firstMedia
			? `\n\t\t\t<enclosure url="${escapeXml(`${origin}${paths.messagesMedia}?id=${encodeURIComponent(firstMedia.id)}`)}" length="${firstMedia.byteSize}" type="${escapeXml(firstMedia.mime)}" />`
			: '';

		return `\t\t<item>
			<title>${escapeXml(title)}</title>
			<link>${escapeXml(postUrl)}</link>
			<guid isPermaLink="true">${escapeXml(guidUrl)}</guid>
			<pubDate>${escapeXml(pubDate)}</pubDate>
			<dc:creator>${escapeXml(post.senderName)}</dc:creator>
			<description>${escapeXml(descriptionParts.join(''))}</description>${enclosure}
		</item>`;
	}).join('\n');

	return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
	<channel>
		<title>Jessages — Jesse Hattabaugh</title>
		<link>${escapeXml(siteUrl)}</link>
		<description>Things I’ve posted and messages people have sent me that I’ve made public.</description>
		<language>en-us</language>
		<lastBuildDate>${escapeXml(lastBuild)}</lastBuildDate>
		<atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />
${items}
	</channel>
</rss>`;
}
