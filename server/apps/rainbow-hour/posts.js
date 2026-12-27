import { rainbowHref, rainbowLikeControl } from './templates.js';
import {
	RAINBOW_MAX_MESSAGE_LENGTH,
	RAINBOW_MAX_ALT_LENGTH,
	RAINBOW_MAX_IMAGE_BYTES,
	RAINBOW_MAX_RAW_IMAGE_BYTES,
} from '../../../shared/rainbow-hour/posts.js';
import {
	EXIF_HEADER_READ_BYTES,
	extractImageMetadata,
	parseTakenAtInput,
} from '../../../shared/media/exif.js';
import {
	MAX_REPLY_DEPTH,
	MAX_DAILY_POSTS,
	PHOTOS_PAGE_SIZE,
	parseBeforeCursor,
	countRecentRainbowPosts,
	createRainbowPost,
	getRainbowPosts,
	getNearbyRainbowPosts,
	getRainbowPostById,
	getRainbowPostAncestors,
	getRainbowRepliesForPost,
	getRainbowReplyDepthFromRoot,
	setRainbowPostLike,
	deleteRainbowPost,
	getRainbowPhotoMetadata,
} from './data.js';
import { paths } from '../../../shared/routes.js';
import { readForm, RequestBodyError } from '../../http/request.js';
import { MultipartBodyError } from '../../http/multipart.js';
import { redirect } from '../../http/responses.js';
import { readFormOrUpload, processImageUpload, deleteR2Keys, cleanupTempUpload } from '../../media/upload.js';
import { serveR2Media } from '../../media/serve.js';
import { handleLikeRequest } from '../../social/likes.js';
import { resolveReplyRedirectPath } from '../../social/threads.js';
import { loginRedirect, sessionUser } from '../../auth/service.js';
import { logError } from '../../log.js';
/** @import { ExecutionContext } from '@cloudflare/workers-types' */
/** @import { Env, RouteContext } from '../../types.js' */
/** @import { RainbowData, RainbowPostValues, RainbowValues } from './templates.js' */
/** @import { StreamedUploadResult } from '../../media/upload.js' */

/**
 * @typedef {(options: {
 *   request: Request,
 *   env: Env,
 *   ctx: ExecutionContext,
 *   url: URL,
 *   user: Awaited<ReturnType<typeof sessionUser>>,
 *   forecastParams?: URLSearchParams,
 *   beforeOverride?: string,
 *   pageSizeOverride?: string,
 *   extra?: Partial<RainbowData>,
 *   statusOverride?: number,
 * }) => Promise<Response>} RenderRainbowPage
 */

const MAX_MULTIPART_BYTES = RAINBOW_MAX_RAW_IMAGE_BYTES + 2 * 1024 * 1024;
const MAX_URLENCODED_BYTES = 65_536;
const DAILY_POST_LIMIT_ERROR = `Daily post limit reached. You can post up to ${MAX_DAILY_POSTS} rainbow photos or replies per day.`;

/**
 * Build the edge cache key for a published Rainbow Hour photo.
 * @param {string} origin
 * @param {string} postId
 */
function rainbowMediaCacheKey(origin, postId) {
	return new Request(new URL(`/_cache/rainbow-media/${encodeURIComponent(postId)}`, origin));
}

/**
 * Parse and validate a `returnTo` / `forecastUrl` path constrained strictly to `paths.rainbow`.
 * Rebuilds a canonical URL containing only whitelisted forecast parameters and optional `post` or feed pagination.
 * @param {unknown} raw
 * @param {string} origin
 * @param {{ allowPageSize?: boolean }} [options]
 * @returns {{ values: RainbowValues, postId: string, before: string, pageSize: string, href: string }}
 */
function parseRainbowReturnTo(raw, origin, { allowPageSize = false } = {}) {
	/** @type {RainbowValues} */
	const emptyValues = {
		lat: '',
		lon: '',
		maxAngle: '',
		alt: '',
		rainRadius: '',
		maxCloud: '',
		minRainProb: '',
	};
	if (typeof raw !== 'string') { return { values: emptyValues, postId: '', before: '', pageSize: '', href: paths.rainbow }; }
	const trimmed = raw.trim();
	if (!trimmed.startsWith(paths.rainbow) || trimmed.startsWith('//')) {
		return { values: emptyValues, postId: '', before: '', pageSize: '', href: paths.rainbow };
	}
	/** @type {URL} */
	let parsed;
	try {
		parsed = new URL(trimmed, origin);
	} catch {
		return { values: emptyValues, postId: '', before: '', pageSize: '', href: paths.rainbow };
	}
	if (parsed.origin !== origin || parsed.pathname !== paths.rainbow) {
		return { values: emptyValues, postId: '', before: '', pageSize: '', href: paths.rainbow };
	}
	const param = (/** @type {string} */ key) => { return (parsed.searchParams.get(key) ?? '').trim(); };
	const values = {
		lat: param('lat'),
		lon: param('lon'),
		maxAngle: param('maxAngle'),
		alt: param('alt'),
		rainRadius: param('rainRadius'),
		maxCloud: param('maxCloud'),
		minRainProb: param('minRainProb'),
	};
	const postId = param('post');
	const rawBefore = param('before');
	const before = !postId && parseBeforeCursor(rawBefore) ? rawBefore : '';
	const rawPageSize = allowPageSize ? Number.parseInt(param('pageSize'), 10) : Number.NaN;
	const pageSize = Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize < PHOTOS_PAGE_SIZE ? String(rawPageSize) : '';
	let href = rainbowHref(values, pageSize ? { pageSize } : {});
	if (postId) { href = rainbowHref(values, { post: postId, ...(pageSize ? { pageSize } : {}) }); }
	else if (before) { href = rainbowHref(values, { before, ...(pageSize ? { pageSize } : {}) }); }
	return { values, postId, before, pageSize, href };
}

/** @param {RainbowValues} values */
function forecastValuesToParams(values) {
	const params = new URLSearchParams();
	for (const key of /** @type {const} */ (['lat', 'lon', 'maxAngle', 'alt', 'rainRadius', 'maxCloud', 'minRainProb'])) {
		if (values[key]) { params.set(key, values[key]); }
	}
	return params;
}

/**
 * Load Rainbow Hour feed or thread state concurrently with the weather forecast.
 * @param {{
 *   db: Env['DB'],
 *   viewerUserId: string | null,
 *   queryPostId: string,
 *   candidatePostId: string,
 *   replyToId?: string,
 *   existingReplyToPost: RainbowData['replyToPost'],
 *   statusOverride?: number,
 *   pageSize: number,
 *   before?: string,
 *   nearby?: { latitude: number, longitude: number, radiusMi: number },
 * }} options
 */
export async function loadPostsContext({
	db,
	viewerUserId,
	queryPostId,
	candidatePostId,
	replyToId,
	existingReplyToPost,
	statusOverride,
	pageSize,
	before,
	nearby,
}) {
	const replyToPromise = existingReplyToPost === undefined && replyToId
		? getRainbowPostById(db, replyToId, viewerUserId)
		: Promise.resolve(existingReplyToPost);

	if (candidatePostId) {
		const [replyToPost, selectedPost] = await Promise.all([
			replyToPromise,
			getRainbowPostById(db, candidatePostId, viewerUserId),
		]);
		if (replyToId && !replyToPost && statusOverride !== 404) {
			const feed = await getRainbowPosts(db, { limit: pageSize, viewerUserId });
			return { notFound: /** @type {const} */ (true), posts: feed.posts, replyToPost: null };
		}
		if (!selectedPost && queryPostId) {
			const feed = await getRainbowPosts(db, { limit: pageSize, viewerUserId });
			return { notFound: /** @type {const} */ (true), posts: feed.posts, replyToPost: null };
		}
		if (selectedPost) {
			const [selectedPostReplies, replyAncestors] = await Promise.all([
				getRainbowRepliesForPost(db, selectedPost.id, viewerUserId),
				getRainbowPostAncestors(db, selectedPost, viewerUserId),
			]);
			return { notFound: /** @type {const} */ (false), selectedPost, selectedPostReplies, replyAncestors, replyToPost };
		}
		const feed = await getRainbowPosts(db, { limit: pageSize, viewerUserId, before });
		return { notFound: /** @type {const} */ (false), ...feed, nearbyPosts: /** @type {import('./data.js').RainbowPost[]} */ ([]), replyToPost };
	}

	const [replyToPost, feed, nearbyPosts] = await Promise.all([
		replyToPromise,
		getRainbowPosts(db, { limit: pageSize, viewerUserId, before }),
		nearby ? getNearbyRainbowPosts(db, { ...nearby, viewerUserId }) : Promise.resolve(/** @type {import('./data.js').RainbowPost[]} */ ([])),
	]);
	if (replyToId && !replyToPost && statusOverride !== 404) {
		return { notFound: /** @type {const} */ (true), posts: feed.posts, replyToPost: null };
	}
	return { notFound: /** @type {const} */ (false), ...feed, nearbyPosts, replyToPost };
}

/**
 * Parse submitted rainbow photo post fields into a reusable draft object.
 * @param {Map<string, string>} fields
 * @param {string} origin
 * @param {{ allowPageSize?: boolean }} [options]
 */
function parsePostSubmission(fields, origin, { allowPageSize = false } = {}) {
	const content = (fields.get('content') ?? '').trim();
	const alt = (fields.get('alt') ?? '').trim().slice(0, RAINBOW_MAX_ALT_LENGTH);
	const replyToId = (fields.get('replyTo') ?? '').trim();
	const returnTo = (fields.get('returnTo') ?? '').trim() === 'post' ? /** @type {const} */ ('post') : /** @type {const} */ ('feed');
	const returnPostId = (fields.get('returnPostId') ?? '').trim();
	const latitude = (fields.get('latitude') ?? '').trim();
	const longitude = (fields.get('longitude') ?? '').trim();
	const takenAt = (fields.get('takenAt') ?? '').trim();
	const takenAtOffset = (fields.get('takenAtOffset') ?? '').trim();
	const metadataMode = (fields.get('metadataMode') ?? '').trim() === 'client' ? 'client' : 'server';
	const usePhotoLocation = fields.get('usePhotoLocation') === '1';
	const usePhotoDate = fields.get('usePhotoDate') === '1';
	const forecastTarget = parseRainbowReturnTo(fields.get('forecastUrl'), origin, { allowPageSize });
	const forecastValues = forecastTarget.values;
	/** @type {RainbowPostValues} */
	const postValues = {
		content,
		alt,
		latitude,
		longitude,
		takenAt,
		takenAtOffset,
		metadataMode,
		usePhotoLocation,
		usePhotoDate,
	};
	return {
		isReply: Boolean(replyToId),
		replyToId,
		returnTo,
		returnPostId,
		content,
		alt,
		latitude,
		longitude,
		takenAt,
		takenAtOffset,
		metadataMode,
		usePhotoLocation,
		usePhotoDate,
		forecastValues,
		feedBefore: forecastTarget.before,
		pageSize: forecastTarget.pageSize,
		postValues,
	};
}

/**
 * Read EXIF metadata from raw uploaded bytes before stripping metadata on save.
 * @param {Env} env
 * @param {StreamedUploadResult | null} upload
 */
async function readRawExifMetadata(env, upload) {
	const empty = { latitude: null, longitude: null, takenAt: null, takenAtLocal: null, takenAtOffset: null };
	if (!upload || upload.byteSize === 0) {
		return empty;
	}
	if (upload.smallBytes) {
		return extractImageMetadata(upload.smallBytes);
	}
	if (upload.storedInR2) {
		const obj = await env.MEDIA_BUCKET.get(upload.tmpKey, { range: { offset: 0, length: EXIF_HEADER_READ_BYTES } });
		if (obj) {
			return extractImageMetadata(await obj.arrayBuffer());
		}
	}
	return empty;
}

/**
 * Build the Rainbow Hour photo-post, media, like, and delete handlers bound to `renderRainbowPage`.
 * @param {RenderRainbowPage} renderRainbowPage
 */
export function createRainbowPostHandlers(renderRainbowPage) {
	/**
	 * Validate and handle a new Rainbow Hour photo post or reply submission.
	 * @param {RouteContext} context
	 */
	async function submitRainbowPost({ request, env, ctx, url }) {
		const user = await sessionUser(request, env);
		if (!user) {
			await request.body?.cancel();
			return loginRedirect(paths.rainbow);
		}
		if (user.email_verified !== 1) {
			await request.body?.cancel();
			return renderRainbowPage({
				request,
				env,
				ctx,
				url,
				user,
				extra: { postError: 'Verify your email address before posting rainbow photos or replies.' },
				statusOverride: 403,
			});
		}
		if (await countRecentRainbowPosts(env.DB, user.id) >= MAX_DAILY_POSTS) {
			await request.body?.cancel();
			return renderRainbowPage({
				request,
				env,
				ctx,
				url,
				user,
				extra: { postError: DAILY_POST_LIMIT_ERROR },
				statusOverride: 429,
			});
		}

		/** @type {Map<string, string>} */
		let fields;
		/** @type {StreamedUploadResult | null} */
		let upload;
		try {
			({ fields, upload } = await readFormOrUpload(request, env, {
				tmpPrefix: 'rainbow-hour',
				fileField: 'media',
				maxTotalBytes: MAX_MULTIPART_BYTES,
				maxFileBytes: RAINBOW_MAX_RAW_IMAGE_BYTES,
				maxUrlEncodedBytes: MAX_URLENCODED_BYTES,
			}));
		} catch (error) {
			if (!(error instanceof RequestBodyError)) { throw error; }
			const draft = error instanceof MultipartBodyError && error.fields
				? parsePostSubmission(error.fields, url.origin, { allowPageSize: Boolean(env.PREVIEW_BRANCH) })
				: null;
			return renderRainbowPage({
				request,
				env,
				ctx,
				url,
				user,
				forecastParams: draft ? forecastValuesToParams(draft.forecastValues) : url.searchParams,
				beforeOverride: draft?.feedBefore || undefined,
				pageSizeOverride: draft?.pageSize || undefined,
				extra: {
					openCompose: true,
					replyToId: draft?.replyToId || undefined,
					replyReturnTo: draft?.returnTo,
					replyReturnPostId: draft?.returnPostId,
					postValues: draft?.postValues,
					postError: 'The upload was too large or unreadable. Choose a JPEG, PNG, WebP, or GIF photo up to 20 MB.',
				},
				statusOverride: error.status,
			});
		}

		try {
			const submission = parsePostSubmission(fields, url.origin, { allowPageSize: Boolean(env.PREVIEW_BRANCH) });
			const forecastParams = forecastValuesToParams(submission.forecastValues);
			const beforeOverride = submission.feedBefore || undefined;
			const pageSizeOverride = submission.pageSize || undefined;
			const replyToPost = submission.isReply
				? await getRainbowPostById(env.DB, submission.replyToId, user.id)
				: null;
			if (submission.isReply && !replyToPost) {
				return renderRainbowPage({
					request,
					env,
					ctx,
					url,
					user,
					forecastParams,
					beforeOverride,
					pageSizeOverride,
					extra: { postError: 'Post not found.' },
					statusOverride: 404,
				});
			}

			/** @param {string} postError */
			const invalid = (postError) => {
				return renderRainbowPage({
					request,
					env,
					ctx,
					url,
					user,
					forecastParams,
					beforeOverride,
					pageSizeOverride,
					extra: {
						openCompose: true,
						replyToId: submission.replyToId || undefined,
						replyToPost,
						replyReturnTo: submission.returnTo,
						replyReturnPostId: submission.returnPostId,
						postValues: submission.postValues,
						postError,
					},
					statusOverride: 422,
				});
			};

			const hasUpload = Boolean(upload && upload.byteSize > 0);
			if (submission.content.length > RAINBOW_MAX_MESSAGE_LENGTH) {
				return invalid(`Keep your message within ${RAINBOW_MAX_MESSAGE_LENGTH} characters.`);
			}
			if (submission.isReply && !submission.content && !hasUpload) {
				return invalid(`Write a reply (up to ${RAINBOW_MAX_MESSAGE_LENGTH} characters) or attach a photo.`);
			}
			if (!submission.isReply && !hasUpload) {
				return invalid('Choose a rainbow photo to post.');
			}

			/** @type {number | null} */
			let finalLat = null;
			/** @type {number | null} */
			let finalLon = null;
			/** @type {string | null} */
			let finalTakenAt = null;

			if (!submission.isReply) {
				const hasLatInput = submission.latitude !== '';
				const hasLonInput = submission.longitude !== '';
				if (hasLatInput !== hasLonInput) {
					return invalid('Enter both latitude and longitude (latitude within ±90 and longitude within ±180), or leave both blank to omit location.');
				}
				if (hasLatInput && hasLonInput) {
					const latNum = Number(submission.latitude);
					const lonNum = Number(submission.longitude);
					if (!Number.isFinite(latNum) || !Number.isFinite(lonNum) || Math.abs(latNum) > 90 || Math.abs(lonNum) > 180) {
						return invalid('Enter both latitude and longitude (latitude within ±90 and longitude within ±180), or leave both blank to omit location.');
					}
					finalLat = Math.round(latNum * 1_000_000) / 1_000_000;
					finalLon = Math.round(lonNum * 1_000_000) / 1_000_000;
				}

				const parsedTaken = parseTakenAtInput(submission.takenAt, submission.takenAtOffset);
				if (parsedTaken === undefined) {
					return invalid('Enter a valid date and time (or leave blank to omit it).');
				}
				finalTakenAt = parsedTaken;

				const needsServerLocation = finalLat === null && finalLon === null && submission.metadataMode !== 'client' && submission.usePhotoLocation;
				const needsServerDate = finalTakenAt === null && submission.metadataMode !== 'client' && submission.usePhotoDate;
				if (needsServerLocation || needsServerDate) {
					const exif = await readRawExifMetadata(env, upload);
					if (needsServerLocation && exif.latitude !== null && exif.longitude !== null) {
						finalLat = exif.latitude;
						finalLon = exif.longitude;
					}
					if (needsServerDate && exif.takenAt !== null) {
						finalTakenAt = exif.takenAt;
					}
				}
			}

			const mediaCheck = await processImageUpload(env, upload, {
				r2Segments: ['rainbow-hour', 'photos'],
				maxStoredBytes: RAINBOW_MAX_IMAGE_BYTES,
				maxRawBytes: RAINBOW_MAX_RAW_IMAGE_BYTES,
				allowGif: true,
				app: 'rainbow-hour',
				sizeError: 'Choose a JPEG, PNG, WebP, or GIF photo up to 20 MB.',
				typeError: 'Choose a JPEG, PNG, WebP, or GIF photo up to 20 MB.',
			});
			if (!mediaCheck.valid) {
				return invalid(mediaCheck.error);
			}
			const { media } = mediaCheck;
			const postId = crypto.randomUUID();
			/** @type {boolean} */
			let created;
			try {
				created = await createRainbowPost(env.DB, {
					id: postId,
					userId: user.id,
					replyToPostId: replyToPost?.id ?? null,
					content: submission.content,
					latitude: finalLat,
					longitude: finalLon,
					takenAt: finalTakenAt,
					photo: media
						? {
							mime: media.mime,
							byteSize: media.byteSize,
							alt: submission.alt,
							width: media.width,
							height: media.height,
							r2Key: media.r2Key,
						}
						: null,
				});
			} catch (error) {
				if (media) {
					await deleteR2Keys(env, [media.r2Key], 'rainbow-hour');
				}
				throw error;
			}
			if (!created) {
				if (media) {
					await deleteR2Keys(env, [media.r2Key], 'rainbow-hour');
				}
				return renderRainbowPage({
					request,
					env,
					ctx,
					url,
					user,
					forecastParams,
					beforeOverride,
					pageSizeOverride,
					extra: {
						openCompose: true,
						replyToId: submission.replyToId || undefined,
						replyToPost,
						replyReturnTo: submission.returnTo,
						replyReturnPostId: submission.returnPostId,
						postValues: submission.postValues,
						postError: DAILY_POST_LIMIT_ERROR,
					},
					statusOverride: 429,
				});
			}

			if (replyToPost) {
				const parentDepth = await getRainbowReplyDepthFromRoot(
					env.DB,
					replyToPost.id,
					submission.returnTo === 'post' && submission.returnPostId ? submission.returnPostId : null,
					{ maxDepth: MAX_REPLY_DEPTH },
				);
				const redirectsToPost = parentDepth === null
					|| parentDepth >= MAX_REPLY_DEPTH
					|| (submission.returnTo === 'post' && Boolean(submission.returnPostId));
				return redirect(resolveReplyRedirectPath({
					basePath: paths.rainbow,
					parentId: replyToPost.id,
					replyId: postId,
					parentDepth,
					returnTo: submission.returnTo === 'post' ? 'post' : undefined,
					returnPostId: submission.returnPostId,
					extraParams: {
						...Object.fromEntries(forecastParams),
						...(!redirectsToPost && submission.feedBefore ? { before: submission.feedBefore } : {}),
						...(submission.pageSize ? { pageSize: submission.pageSize } : {}),
					},
					maxDepth: MAX_REPLY_DEPTH,
				}));
			}
			return redirect(`${rainbowHref(submission.forecastValues, {
				...(submission.pageSize ? { pageSize: submission.pageSize } : {}),
				posted: '1',
			})}#post-${encodeURIComponent(postId)}`);
		} finally {
			cleanupTempUpload(env, ctx, upload, 'rainbow-hour');
		}
	}

	/** @param {RouteContext} context */
	async function rainbowMedia({ request, env, ctx, url }) {
		const postId = (url.searchParams.get('id') ?? '').trim();
		if (!postId) { return new Response('Not found', { status: 404 }); }
		const cacheKey = rainbowMediaCacheKey(url.origin, postId);
		const [meta, cached] = await Promise.all([
			getRainbowPhotoMetadata(env.DB, postId),
			caches.default.match(cacheKey),
		]);
		if (!meta) {
			await cached?.body?.cancel();
			return new Response('Not found', { status: 404 });
		}
		return serveR2Media(request, env, ctx, {
			key: meta.r2Key,
			mime: meta.mime,
			isPublic: true,
			publicCacheControl: 'public, max-age=31536000, immutable',
			cacheKey,
			cached,
			logContext: { app: 'rainbow-hour', postId },
		});
	}

	/** @param {RouteContext} context */
	async function rainbowDelete({ request, env, ctx, url }) {
		const user = await sessionUser(request, env);
		if (!user) { return loginRedirect(paths.rainbow); }
		const form = await readForm(request);
		const postId = String(form.get('postId') ?? '').trim();
		const target = parseRainbowReturnTo(form.get('returnTo'), url.origin, { allowPageSize: Boolean(env.PREVIEW_BRANCH) });
		const beforeOverride = target.before || undefined;
		const pageSizeOverride = target.pageSize || undefined;
		if (!postId) {
			return renderRainbowPage({
				request,
				env,
				ctx,
				url,
				user,
				forecastParams: forecastValuesToParams(target.values),
				beforeOverride,
				pageSizeOverride,
				extra: { postError: 'Post not found.' },
				statusOverride: 404,
			});
		}
		const result = await deleteRainbowPost(env.DB, postId, { userId: user.id, isOwner: user.is_owner === 1 });
		if (result.status === 'not_found') {
			return renderRainbowPage({
				request,
				env,
				ctx,
				url,
				user,
				forecastParams: forecastValuesToParams(target.values),
				beforeOverride,
				pageSizeOverride,
				extra: { postError: 'Post not found.' },
				statusOverride: 404,
			});
		}
		if (result.status === 'forbidden') {
			return renderRainbowPage({
				request,
				env,
				ctx,
				url,
				user,
				forecastParams: forecastValuesToParams(target.values),
				beforeOverride,
				pageSizeOverride,
				extra: { postError: 'You can only delete your own posts.' },
				statusOverride: 403,
			});
		}
		await deleteR2Keys(env, result.r2Keys, 'rainbow-hour');
		await Promise.all(result.deletedIds.map((id) => {
			return caches.default.delete(rainbowMediaCacheKey(url.origin, id)).catch((error) => {
				logError(error, { app: 'rainbow-hour', operation: 'mediaCachePurge', postId: id });
			});
		}));
		if (target.postId) {
			if (!result.deletedIds.includes(target.postId)) {
				return redirect(rainbowHref(target.values, { post: target.postId, deleted: '1' }));
			}
			if (result.replyToPostId) {
				return redirect(rainbowHref(target.values, { post: result.replyToPostId, deleted: '1' }));
			}
		}
		return redirect(rainbowHref(target.values, {
			...(target.before ? { before: target.before } : {}),
			...(target.pageSize ? { pageSize: target.pageSize } : {}),
			deleted: '1',
		}));
	}

	/** @param {RouteContext} context */
	function rainbowLike({ request, env, ctx, url }) {
		return handleLikeRequest({
			request,
			env,
			idField: 'postId',
			loginReturnTo: paths.rainbow,
			toggleLike: (db, postId, user, liked) => {
				return setRainbowPostLike(db, postId, user.id, liked);
			},
			renderLike: (result, { returnTo }) => {
				const target = parseRainbowReturnTo(returnTo, url.origin, { allowPageSize: Boolean(env.PREVIEW_BRANCH) });
				return rainbowLikeControl(
					{ id: result.id, likeCount: result.likeCount, likedByViewer: result.liked },
					{ returnHref: target.href },
				);
			},
			onNotFound: (user, form) => {
				const target = parseRainbowReturnTo(form.get('returnTo'), url.origin, { allowPageSize: Boolean(env.PREVIEW_BRANCH) });
				return renderRainbowPage({
					request,
					env,
					ctx,
					url,
					user,
					forecastParams: forecastValuesToParams(target.values),
					beforeOverride: target.before || undefined,
					pageSizeOverride: target.pageSize || undefined,
					extra: { postError: 'Post not found.' },
					statusOverride: 404,
				});
			},
			redirectUrl: (result, { returnTo }) => {
				const target = parseRainbowReturnTo(returnTo, url.origin, { allowPageSize: Boolean(env.PREVIEW_BRANCH) });
				return `${target.href}#post-${encodeURIComponent(result.id)}`;
			},
		});
	}

	return { submitRainbowPost, rainbowMedia, rainbowDelete, rainbowLike };
}
