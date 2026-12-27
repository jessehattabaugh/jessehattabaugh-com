import {
	getOrCreateConversation,
	getVisitorConversation,
	getUserConversation,
	getAllConversations,
	getMessages,
	getPublicPosts,
	getAllMessagesFeed,
	getPublicPostById,
	getPostById,
	getPostBySlug,
	getPostAncestors,
	hydrateRepliesForPosts,
	getRepliesForPost,
	getReplyDepthFromRoot,
	hydrateReplyTargets,
	MAX_REPLY_DEPTH,
	setMessageVisibility,
	setMessageLike,
	createMessage,
	getMediaMetadata,
	getMediaChunks,
	getPreviewMetadata,
	getPreviewImage,
	getMessageAssetIds,
	savePushSubscription,
	deleteUserPushSubscription,
	hasUserPushSubscription,
	saveFeedPushSubscription,
	deleteFeedPushSubscription,
	hasFeedPushSubscription,
} from './data.js';
import { loginRedirect, sessionUser } from '../../auth/service.js';
import { notifyNewMessage, notifyNewPublicPost } from './notifications.js';
import {
	MAX_IMAGE_BYTES,
	MAX_RAW_IMAGE_BYTES,
	MAX_VIDEO_BYTES,
	MAX_RAW_VIDEO_BYTES,
	MAX_CONTENT_LENGTH,
	MAX_ALT_LENGTH,
	composerLabels,
	mediaChoice,
	mediaLimits,
	photoChoice,
	videoDurationRule,
} from '../../../shared/messages/composer.js';
import {
	MEDIA_CHUNK_BYTES,
	validateVideo,
	sniffMediaKind,
	parseIsoBmffDimensions,
	transcodeLargeVideo,
	parseByteRange,
} from './media.js';
import { fetchPostOpenGraph } from './opengraph.js';
import { renderRssFeed } from './rss.js';
import { createPageRenderer, json, redirect } from '../../http/responses.js';
import { messagesPage, messagesFragment, likeControl } from './templates.js';
import { paths, messagePostPath } from '../../../shared/routes.js';
import { readForm, requestTimeZone, RequestBodyError } from '../../http/request.js';
import { MultipartBodyError } from '../../http/multipart.js';
import { r2Key, copyR2Object } from '../../media/r2.js';
import { readFormOrUpload, processImageUpload, readRawExifMetadata, deleteR2Keys as removeR2Keys, cleanupTempUpload } from '../../media/upload.js';
import { serializePhotoExif } from '../../../shared/media/exif.js';
import { serveR2Media } from '../../media/serve.js';
import { handleLikeRequest } from '../../social/likes.js';
import { resolveReplyRedirectPath } from '../../social/threads.js';
import { logError } from '../../log.js';
import { validPushEndpoint, validPushKeys, vapidConfig } from '../../push/vapid.js';
/** @import { RouteContext } from '../../types.js' */
/** @import { StreamedUploadResult } from '../../media/upload.js' */

const MAX_MULTIPART_BYTES = MAX_RAW_VIDEO_BYTES + 2 * 1024 * 1024; // Allow for multipart overhead.
const MAX_URLENCODED_BYTES = 131_072; // 128 KiB for plain text forms
const MAX_STREAM_RANGE_BYTES = 2 * 1024 * 1024; // Cap single-range video slices to keep Worker RAM bounded
const STREAM_CHUNK_BATCH = 4; // 4 × 512 KiB = 2 MiB per pull
const CONVERSATIONS_PAGE_SIZE = 100;
const MEDIA_ERROR_DEFAULT = `${mediaChoice} ${videoDurationRule}.`;

/** @param {string} origin @param {'id' | 'preview'} kind @param {string} assetId */
function mediaCacheKey(origin, kind, assetId) {
	return new Request(new URL(`/_cache/messages-media/${kind}/${encodeURIComponent(assetId)}`, origin));
}

const page = createPageRenderer(messagesPage, messagesFragment);

/** @param {ArrayBuffer | number[]} raw */
function toUint8Array(raw) {
	return raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array(raw);
}

/**
 * Stream a byte range `[start, end]` of stored media chunks from D1 in bounded batches.
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {string} mediaId
 * @param {number} start
 * @param {number} end
 * @returns {ReadableStream<Uint8Array>}
 */
function streamMediaRange(db, mediaId, start, end) {
	const endChunk = Math.floor(end / MEDIA_CHUNK_BYTES);
	let nextChunk = Math.floor(start / MEDIA_CHUNK_BYTES);
	return new ReadableStream({
		async pull(controller) {
			if (nextChunk > endChunk) {
				controller.close();
				return;
			}
			const batchStart = nextChunk;
			const batchEnd = Math.min(endChunk, batchStart + STREAM_CHUNK_BATCH - 1);
			nextChunk = batchEnd + 1;
			const chunks = await getMediaChunks(db, mediaId, batchStart, batchEnd);
			for (const chunk of chunks) {
				const chunkStart = chunk.chunkIndex * MEDIA_CHUNK_BYTES;
				const bytes = toUint8Array(chunk.data);
				const sliceStart = Math.max(0, start - chunkStart);
				const sliceEnd = Math.min(bytes.byteLength, end - chunkStart + 1);
				if (sliceEnd > sliceStart) {
					controller.enqueue(bytes.subarray(sliceStart, sliceEnd));
				}
			}
			if (nextChunk > endChunk) {
				controller.close();
			}
		},
	});
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {URL} url @param {import('./templates.js').MessagesData} [extra] @param {number} [status] @param {Awaited<ReturnType<typeof sessionUser>>} [resolvedUser] @param {string} [postSlug] */
async function renderMessagesPage(request, env, url, extra = {}, status = 200, resolvedUser = undefined, postSlug = undefined) {
	const user = resolvedUser === undefined ? await sessionUser(request, env) : resolvedUser;
	if (!user && (url.searchParams.has('conversationId') || url.searchParams.get('view') === 'inbox')) {
		return redirect(paths.login, {}, 302);
	}
	if (!user && (url.searchParams.get('compose') === '1' || url.searchParams.has('replyTo'))) {
		return loginRedirect(paths.messages);
	}

	const origin = env.SITE_ORIGIN || url.origin;
	const timeZone = requestTimeZone(request);
	const nowMs = Date.now();
	const replyToId = extra.replyToId ?? ((url.searchParams.get('replyTo') ?? '').trim() || undefined);
	const replyToPost = extra.replyToPost ?? (replyToId ? await getPublicPostById(env.DB, replyToId, user?.id ?? null) : undefined);
	if (replyToId && !replyToPost) {
		return page(request, { user, origin, error: 'Post not found.' }, 404);
	}
	const openCompose = Boolean(extra.openCompose ?? (url.searchParams.get('compose') === '1' || Boolean(replyToPost)));

	let notice;
	if (url.searchParams.has('posted')) { notice = 'Published to Jessages.'; }
	else if (url.searchParams.has('replied')) {
		notice = user?.is_owner
			? 'Reply posted.'
			: 'Reply sent. Only you and Jesse can see it until it’s made public.';
	} else if (url.searchParams.has('sent')) { notice = 'Message sent.'; }
	else if (url.searchParams.get('visibility') === 'public') {
		notice = 'Anyone can now read this post here or in the RSS feed.';
	} else if (url.searchParams.get('visibility') === 'private') {
		notice = 'Removed from the public feed. RSS readers may still have a copy.';
	}

	const queryPostId = postSlug ? null : url.searchParams.get('post');
	if (queryPostId) {
		const legacyPost = await getPostById(env.DB, queryPostId, user) ?? await getPostBySlug(env.DB, queryPostId, user);
		if (!legacyPost) {
			return page(request, { user, origin, error: 'Post not found.' }, 404);
		}
		const forwarded = new URLSearchParams();
		for (const key of ['compose', 'replyTo', 'visibility', 'replied', 'posted', 'sent']) {
			const value = url.searchParams.get(key);
			if (value !== null) { forwarded.set(key, value); }
		}
		const destination = forwarded.size
			? `${messagePostPath(legacyPost.slug)}?${forwarded}`
			: messagePostPath(legacyPost.slug);
		return legacyPost.isPublic === 1
			? redirect(destination, {}, 301)
			: redirect(destination, { 'Cache-Control': 'no-store' }, 302);
	}

	const draftPostId = !postSlug && extra.replyReturnTo === 'post' && extra.replyReturnPostId
		? extra.replyReturnPostId
		: null;
	if (postSlug || draftPostId) {
		const selectedPost = postSlug
			? await getPostBySlug(env.DB, postSlug, user)
			: await getPostById(env.DB, draftPostId ?? '', user);
		if (!selectedPost && postSlug) {
			return page(request, { user, origin, error: 'Post not found.' }, 404);
		}
		if (selectedPost) {
			const [selectedPostReplies, replyAncestors] = await Promise.all([
				getRepliesForPost(env.DB, selectedPost.id, user, { includePrivate: true }),
				getPostAncestors(env.DB, selectedPost, user),
			]);
			return page(request, {
				user,
				origin,
				timeZone,
				nowMs,
				notice,
				selectedPost,
				selectedPostReplies,
				replyAncestors,
				vapidPublicKey: vapidConfig(env)?.vapidPublicKey,
				...extra,
				replyToPost,
				openCompose,
			}, status);
		}
	}

	/** @type {'feed' | 'public' | 'inbox'} */
	let view = 'feed';
	if (extra.conversationId || url.searchParams.has('conversationId') || url.searchParams.get('view') === 'inbox') {
		view = 'inbox';
	} else if ((url.searchParams.get('view') === 'public' || extra.replyReturnTo === 'public') && user?.is_owner) {
		view = 'public';
	}

	const rawPageSize = env.PREVIEW_BRANCH ? Number.parseInt(url.searchParams.get('pageSize') ?? '', 10) : Number.NaN;
	const pageSize = Number.isInteger(rawPageSize) && rawPageSize >= 1 && rawPageSize < CONVERSATIONS_PAGE_SIZE ? rawPageSize : CONVERSATIONS_PAGE_SIZE;
	const customPageSize = pageSize !== CONVERSATIONS_PAGE_SIZE ? String(pageSize) : null;
	const rawConversationsPage = Number.parseInt(url.searchParams.get('conversationsPage') ?? '1', 10);
	const conversationsPage = Number.isInteger(rawConversationsPage) && rawConversationsPage > 1 ? rawConversationsPage : 1;
	const requestedConversationId = extra.conversationId ?? url.searchParams.get('conversationId') ?? undefined;
	const shouldLoadPosts = view !== 'inbox';
	const userConversationPromise = user && !user.is_owner ? getUserConversation(env.DB, user.id) : Promise.resolve(null);
	const allConversationsPromise = user?.is_owner
		? getAllConversations(env.DB, pageSize, (conversationsPage - 1) * pageSize)
		: Promise.resolve(null);
	const selectedConversationPromise = user?.is_owner && requestedConversationId
		? getVisitorConversation(env.DB, requestedConversationId)
		: Promise.resolve(null);
	let postsPromise = Promise.resolve(/** @type {import('./data.js').HydratedMessage[] | undefined} */ (undefined));
	if (shouldLoadPosts) {
		postsPromise = view === 'feed' && user?.is_owner
			? getAllMessagesFeed(env.DB, 50, user.id, { topLevelOnly: true })
			: getPublicPosts(env.DB, 50, user?.id ?? null, { topLevelOnly: true });
	}

	const [rawPosts, allConversations, selectedConversation, ownConversation] = await Promise.all([
		postsPromise,
		allConversationsPromise,
		selectedConversationPromise,
		userConversationPromise,
	]);
	const posts = rawPosts
		? await hydrateRepliesForPosts(env.DB, rawPosts, user, { includePrivate: view !== 'public' && Boolean(user) })
		: undefined;

	/** @type {import('./templates.js').MessagesData} */
	const data = {
		user,
		origin,
		notice,
		view,
		replyToPost,
		openCompose,
		vapidPublicKey: vapidConfig(env)?.vapidPublicKey,
		posts,
	};

	if (user) {
		let conversationId = requestedConversationId;
		if (user.is_owner && allConversations) {
			if (conversationId && !selectedConversation) {
				return page(request, { user, origin, error: 'Conversation not found.' }, 404);
			}
			const conversationsPageHref = (/** @type {number} */ targetPage) => {
				const params = new URLSearchParams();
				if (conversationId) { params.set('conversationId', conversationId); }
				else if (view !== 'feed') { params.set('view', view); }
				if (targetPage > 1) { params.set('conversationsPage', String(targetPage)); }
				if (customPageSize) { params.set('pageSize', customPageSize); }
				return params.size ? `${paths.messages}?${params}` : paths.messages;
			};
			data.conversations = allConversations.items.map((conversation) => {
				const params = new URLSearchParams({ conversationId: conversation.id });
				if (conversationsPage > 1) { params.set('conversationsPage', String(conversationsPage)); }
				if (customPageSize) { params.set('pageSize', customPageSize); }
				return {
					id: conversation.id,
					'display_name': conversation.display_name,
					href: `${paths.messages}?${params}`,
				};
			});
			data.conversationsPagination = {
				page: conversationsPage,
				prevHref: conversationsPage > 1 ? conversationsPageHref(conversationsPage - 1) : undefined,
				nextHref: allConversations.hasMore ? conversationsPageHref(conversationsPage + 1) : undefined,
			};
		} else {
			if (conversationId && conversationId !== ownConversation?.id) {
				return page(request, { user, origin, error: 'Conversation not found.' }, 404);
			}
			conversationId = ownConversation?.id;
		}
		if (conversationId) {
			data.conversationId = conversationId;
			data.refreshHref = `${paths.messages}?conversationId=${encodeURIComponent(conversationId)}`;
			if (view === 'inbox') {
				const before = url.searchParams.get('before') || undefined;
				const after = !before ? (url.searchParams.get('after') || undefined) : undefined;
				const thread = await getMessages(env.DB, conversationId, { limit: pageSize, before, after });
				const itemsWithTargets = await hydrateReplyTargets(env.DB, thread.items, user);
				data.messages = itemsWithTargets.map((message) => {
					return { ...message, sent: message.sender_user_id === user.id };
				});
				const threadHref = (/** @type {{ before?: string, after?: string }} */ cursor = {}) => {
					const params = new URLSearchParams({ conversationId });
					if (user.is_owner && conversationsPage > 1) { params.set('conversationsPage', String(conversationsPage)); }
					if (customPageSize) { params.set('pageSize', customPageSize); }
					if (cursor.before) { params.set('before', cursor.before); }
					if (cursor.after) { params.set('after', cursor.after); }
					return `${paths.messages}?${params}`;
				};
				if (before) {
					data.refreshHref = threadHref({ before });
				} else if (after) {
					data.refreshHref = threadHref({ after });
				} else {
					data.refreshHref = threadHref();
				}
				data.messagesPagination = {
					olderHref: thread.hasOlder && thread.olderCursor ? threadHref({ before: thread.olderCursor }) : undefined,
					newerHref: thread.hasNewer && thread.newerCursor ? threadHref({ after: thread.newerCursor }) : undefined,
					latestHref: thread.hasNewer ? threadHref() : undefined,
				};
			}
		}
	}
	return page(request, {
		...data,
		...extra,
		timeZone,
		nowMs,
		replyToPost,
		openCompose,
		postValues: { ...data.postValues, ...extra.postValues },
	}, status);
}

/**
 * Validate, sanitize, or transcode an uploaded photo/video and store it at a permanent R2 key.
 * @param {import('../../types.js').Env} env
 * @param {StreamedUploadResult | null} upload
 * @param {{ includeExif?: boolean }} [options]
 * @returns {Promise<{ valid: true, media: { id: string, kind: 'image' | 'video', mime: string, byteSize: number, width: number | null, height: number | null, r2Key: string, exifJson?: string | null } | null } | { valid: false, error: string }>}
 */
async function processUploadedMedia(env, upload, { includeExif = false } = {}) {
	if (!upload || upload.byteSize === 0) {
		return { valid: true, media: null };
	}
	const sniffed = sniffMediaKind(upload.headBytes);
	if (!sniffed) {
		return { valid: false, error: MEDIA_ERROR_DEFAULT };
	}
	if (sniffed.kind === 'image') {
		const rawExif = includeExif ? await readRawExifMetadata(env, upload) : null;
		const result = await processImageUpload(env, upload, {
			r2Segments: ['messages', 'media'],
			maxStoredBytes: MAX_IMAGE_BYTES,
			maxRawBytes: MAX_RAW_IMAGE_BYTES,
			allowGif: true,
			app: 'messages',
			sizeError: `Choose ${photoChoice}.`,
			typeError: MEDIA_ERROR_DEFAULT,
		});
		if (!result.valid || !result.media) { return result; }
		const exifJson = includeExif ? serializePhotoExif(rawExif?.exif, { includeTakenAt: true }) : null;
		return { valid: true, media: { ...result.media, exifJson } };
	}

	const mediaId = crypto.randomUUID();
	const finalKey = r2Key(env, 'messages', 'media', mediaId);
	/** @param {{ bytes: Uint8Array, mime: string, width: number | null, height: number | null }} file */
	const store = async ({ bytes, mime, width, height }) => {
		await env.MEDIA_BUCKET.put(finalKey, bytes, { httpMetadata: { contentType: mime } });
		return {
			valid: /** @type {const} */ (true),
			media: { id: mediaId, kind: /** @type {const} */ ('video'), mime, byteSize: bytes.byteLength, width, height, r2Key: finalKey },
		};
	};

	// Video path
	if (upload.byteSize <= MAX_VIDEO_BYTES) {
		if (upload.smallBytes) {
			const validated = validateVideo(/** @type {ArrayBuffer} */ (upload.smallBytes.buffer));
			if (!validated) {
				return { valid: false, error: MEDIA_ERROR_DEFAULT };
			}
			return store(validated);
		}
		// Already streamed to tmpKey. Copy directly inside R2 without buffering.
		const copiedSize = await copyR2Object(env.MEDIA_BUCKET, upload.tmpKey, finalKey, {
			contentType: sniffed.mime,
		});
		if (copiedSize === null) {
			return { valid: false, error: MEDIA_ERROR_DEFAULT };
		}
		/** @type {{ width: number | null, height: number | null }} */
		let dims = { width: null, height: null };
		if (sniffed.mime !== 'video/webm') {
			const headObj = await env.MEDIA_BUCKET.get(finalKey, { range: { offset: 0, length: 65_536 } });
			if (headObj) {
				dims = parseIsoBmffDimensions(new Uint8Array(await headObj.arrayBuffer()));
			}
		}
		return {
			valid: true,
			media: {
				id: mediaId,
				kind: 'video',
				mime: sniffed.mime,
				byteSize: copiedSize,
				width: dims.width,
				height: dims.height,
				r2Key: finalKey,
			},
		};
	}

	if (!upload.storedInR2) {
		return { valid: false, error: MEDIA_ERROR_DEFAULT };
	}
	const transcoded = await transcodeLargeVideo(env, upload.tmpKey, sniffed.mime);
	if (!transcoded.ok) {
		let error;
		if (transcoded.reason === 'too-long') {
			const duration = transcoded.durationSeconds;
			const detail = duration === undefined ? '' : `This video is ${Math.ceil(duration)} seconds long. `;
			error = `${detail}${videoDurationRule} so the server can compress them without trimming.`;
		} else if (transcoded.reason === 'too-large') {
			error = `This video is still over ${mediaLimits.video} after compression. Try trimming it to under ${mediaLimits.duration} or lowering the resolution.`;
		} else {
			error = `Could not convert this video on the server. Videos over ${mediaLimits.video} must be H.264 MP4 clips up to ${mediaLimits.duration} long with readable duration metadata so they can be compressed under ${mediaLimits.video}.`;
		}
		return { valid: false, error };
	}
	return store(transcoded);
}

/**
 * Best-effort deletion of permanent R2 keys during submission rollback.
 * @param {import('../../types.js').Env} env
 * @param {string[]} keys
 */
function deleteR2Keys(env, keys) {
	return removeR2Keys(env, keys, 'messages');
}

/**
 * Store any fetched OpenGraph preview images in R2 and return preview rows ready for D1.
 * Appends each successfully written key to `cleanupKeys` after all concurrent writes settle,
 * so partial failures never orphan already-written preview objects.
 * @param {import('../../types.js').Env} env
 * @param {import('./opengraph.js').OpenGraphPreview[]} rawPreviews
 * @param {string[]} cleanupKeys
 * @returns {Promise<Array<{ id: string, url: string, title: string, description: string, siteName: string, imageMime: string | null, imageBlob: null, imageR2Key: string | null, imageWidth: number | null, imageHeight: number | null }>>}
 */
async function storePreviewImages(env, rawPreviews, cleanupKeys) {
	const results = await Promise.allSettled(rawPreviews.map(async (preview) => {
		const id = crypto.randomUUID();
		/** @type {string | null} */
		let imageR2Key = null;
		if (preview.imageBlob && preview.imageMime) {
			const key = r2Key(env, 'messages', 'previews', id);
			await env.MEDIA_BUCKET.put(key, preview.imageBlob, {
				httpMetadata: { contentType: preview.imageMime },
			});
			imageR2Key = key;
		}
		return {
			id,
			url: preview.url,
			title: preview.title,
			description: preview.description,
			siteName: preview.siteName,
			imageMime: preview.imageMime,
			imageBlob: null,
			imageR2Key,
			imageWidth: preview.imageWidth,
			imageHeight: preview.imageHeight,
		};
	}));
	/** @type {Array<{ id: string, url: string, title: string, description: string, siteName: string, imageMime: string | null, imageBlob: null, imageR2Key: string | null, imageWidth: number | null, imageHeight: number | null }>} */
	const previews = [];
	let hasError = false;
	/** @type {unknown} */
	let firstError;
	for (const result of results) {
		if (result.status === 'fulfilled') {
			previews.push(result.value);
			if (result.value.imageR2Key) {
				cleanupKeys.push(result.value.imageR2Key);
			}
		} else if (!hasError) {
			hasError = true;
			firstError = result.reason;
		}
	}
	if (hasError) {
		throw firstError;
	}
	return previews;
}

/**
 * Use the same draft for body parsing errors and validation failures.
 * @param {Map<string, string>} fields
 * @returns {{ kind: import('../../../shared/messages/composer.js').ComposerKind, content: string, alt: string, includeExif: boolean, draft: import('./templates.js').MessagesData }}
 */
function parseSubmission(fields) {
	const alt = (fields.get('alt') ?? '').trim().slice(0, MAX_ALT_LENGTH);
	const includeExif = fields.get('includeExif') === '1';
	const replyToId = (fields.get('replyTo') ?? '').trim();
	const openCompose = fields.get('composer') === 'modal';
	// Owner replies also carry mode=post.
	if (replyToId) {
		const content = (fields.get('message') ?? fields.get('content') ?? '').trim();
		const returnTo = fields.get('returnTo')?.trim();
		return {
			kind: 'reply', content, alt, includeExif,
			draft: {
				replyToId,
				replyReturnTo: returnTo === 'public' || returnTo === 'post' ? returnTo : 'feed',
				replyReturnPostId: (fields.get('returnPostId') ?? '').trim(),
				openCompose: true,
				values: { message: content, alt, includeExif },
				postValues: { content, alt, includeExif },
			},
		};
	}
	if (fields.get('mode') === 'post') {
		const content = (fields.get('content') ?? '').trim();
		return { kind: 'post', content, alt, includeExif, draft: { postValues: { content, alt, includeExif }, openCompose } };
	}
	const shared = ['title', 'text', 'url'].map((name) => {
		return (fields.get(name) ?? '').trim();
	}).filter(Boolean).join('\n');
	const content = (fields.get('message') ?? shared).trim();
	return {
		kind: 'message', content, alt, includeExif,
		draft: { values: { message: content, alt, includeExif }, conversationId: fields.get('conversationId') || undefined, openCompose },
	};
}

/** @typedef {NonNullable<Awaited<ReturnType<typeof sessionUser>>>} Sender */

/**
 * @param {D1Database} db
 * @param {Sender} user
 * @param {{ id: string, slug: string }} parentPost
 * @param {string} replyId
 * @param {import('./templates.js').MessagesData} draft
 */
async function replyRedirect(db, user, parentPost, replyId, { replyReturnTo: returnTo, replyReturnPostId: returnPostId = '' }) {
	const isPostReturn = returnTo === 'post' && Boolean(returnPostId);
	const isPublicReturn = returnTo === 'public' && Boolean(user.is_owner);
	const parentDepth = await getReplyDepthFromRoot(db, parentPost.id, isPostReturn ? returnPostId : null, user, {
		includePrivate: !isPublicReturn,
		maxDepth: MAX_REPLY_DEPTH,
	});
	/** @type {Map<string, string>} */
	const slugs = new Map([[parentPost.id, parentPost.slug]]);
	if (isPostReturn && returnPostId !== parentPost.id) {
		const returnPost = await getPostById(db, returnPostId, user);
		if (returnPost) { slugs.set(returnPost.id, returnPost.slug); }
	}
	let resolvedReturnTo;
	if (isPublicReturn) { resolvedReturnTo = 'public'; }
	else if (isPostReturn && slugs.has(returnPostId)) { resolvedReturnTo = 'post'; }
	return redirect(resolveReplyRedirectPath({
		basePath: paths.messages,
		parentId: parentPost.id,
		replyId,
		parentDepth,
		returnTo: resolvedReturnTo,
		returnPostId: isPostReturn && slugs.has(returnPostId) ? returnPostId : '',
		postPath: (postId) => {
			const slug = slugs.get(postId);
			return slug ? messagePostPath(slug) : paths.messages;
		},
		maxDepth: MAX_REPLY_DEPTH,
	}));
}

/**
 * @param {RouteContext & {
 *   user: Sender,
 *   submission: ReturnType<typeof parseSubmission>,
 *   upload: StreamedUploadResult | null,
 * }} options
 */
async function submitDraft({ request, env, ctx, url, user, submission, upload }) {
	const { kind, content, alt, draft } = submission;
	if (kind === 'post' && !user.is_owner) {
		return renderMessagesPage(request, env, url, { error: 'Only the site owner can publish directly to the public feed.' }, 403, user);
	}
	const replyToPost = draft.replyToId ? await getPublicPostById(env.DB, draft.replyToId, user.id) : undefined;
	if (draft.replyToId && !replyToPost) {
		return renderMessagesPage(request, env, url, { error: 'Post not found.' }, 404, user);
	}

	/** @param {string} error */
	const invalid = (error) => {
		return renderMessagesPage(request, env, url, { ...draft, replyToPost, error }, 422, user);
	};
	if ((!content && !upload?.byteSize) || content.length > MAX_CONTENT_LENGTH) {
		return invalid(composerLabels(kind).validationError);
	}

	let { conversationId } = draft;
	if (kind === 'message') {
		if (!user.is_owner) {
			const own = await getOrCreateConversation(env.DB, user.id);
			if (conversationId && conversationId !== own.id) {
				return page(request, { user, origin: env.SITE_ORIGIN || url.origin, error: 'Conversation not found.' }, 404);
			}
			conversationId = own.id;
		} else if (!conversationId || !(await getVisitorConversation(env.DB, conversationId))) {
			return renderMessagesPage(request, env, url, { view: 'inbox', error: 'Select a conversation before sending a reply.', values: draft.values }, 422, user);
		}
	}

	const mediaCheck = await processUploadedMedia(env, upload, { includeExif: submission.includeExif });
	if (!mediaCheck.valid) { return invalid(mediaCheck.error); }
	const { media } = mediaCheck;
	const messageId = crypto.randomUUID();
	const isPublic = kind !== 'message' && Boolean(user.is_owner);
	const cleanupKeys = media ? [media.r2Key] : [];
	let messageSlug;
	try {
		conversationId ??= (await getOrCreateConversation(env.DB, user.id)).id;
		const rawPreviews = content ? await fetchPostOpenGraph(content, [url.origin, env.SITE_ORIGIN]) : [];
		const previews = await storePreviewImages(env, rawPreviews, cleanupKeys);
		({ slug: messageSlug } = await createMessage(env.DB, {
			id: messageId,
			conversationId,
			senderUserId: user.id,
			content,
			verified: true,
			isPublic,
			replyToMessageId: replyToPost?.id,
			media: media ? { ...media, alt } : null,
			previews,
		}));
	} catch (error) {
		await deleteR2Keys(env, cleanupKeys);
		throw error;
	}

	if (isPublic) {
		ctx.waitUntil(
			notifyNewPublicPost(env, {
				postSlug: messageSlug,
				senderName: user.display_name,
				content,
				mediaKind: media?.kind,
			}).catch((error) => { logError(error, { app: 'messages', operation: 'notifyNewPublicPost' }); }),
		);
	} else {
		ctx.waitUntil(
			notifyNewMessage(env, {
				conversationId,
				senderIsOwner: Boolean(user.is_owner),
				senderName: user.display_name,
				content: content || (media ? `Sent a ${media.kind}` : ''),
				verified: true,
				url: replyToPost ? messagePostPath(replyToPost.slug) : undefined,
			}).catch((error) => { logError(error, { app: 'messages', operation: 'notifyNewMessage' }); }),
		);
	}
	if (replyToPost) {
		return replyRedirect(env.DB, user, replyToPost, messageId, draft);
	}
	if (kind === 'post') { return redirect(`${paths.messages}?posted=1`); }
	return redirect(`${paths.messages}?conversationId=${encodeURIComponent(conversationId)}&sent=1`);
}

/** @param {RouteContext} context */
async function submitMessage(context) {
	const { request, env, ctx, url } = context;
	const user = await sessionUser(request, env);
	if (!user) {
		await request.body?.cancel();
		return loginRedirect(paths.messages);
	}
	if (user.email_verified !== 1) {
		await request.body?.cancel();
		return renderMessagesPage(request, env, url, { error: 'Verify your email address before sending messages.' }, 403, user);
	}

	/** @type {Map<string, string>} */
	let fields;
	/** @type {StreamedUploadResult | null} */
	let upload;
	try {
		({ fields, upload } = await readFormOrUpload(request, env, {
			tmpPrefix: 'messages',
			fileField: 'media',
			maxTotalBytes: MAX_MULTIPART_BYTES,
			maxFileBytes: MAX_RAW_VIDEO_BYTES,
			maxUrlEncodedBytes: MAX_URLENCODED_BYTES,
		}));
	} catch (error) {
		if (!(error instanceof RequestBodyError)) { throw error; }
		const draft = error instanceof MultipartBodyError && error.fields ? parseSubmission(error.fields).draft : {};
		return renderMessagesPage(request, env, url, {
			...draft,
			error: `The upload was too large or unreadable. ${MEDIA_ERROR_DEFAULT}`,
		}, error.status, user);
	}

	try {
		return await submitDraft({ ...context, user, submission: parseSubmission(fields), upload });
	} finally {
		cleanupTempUpload(env, ctx, upload, 'messages');
	}
}

/** Per-route handlers for the Messages / Jessages app. */
export const messagesHandlers = {
	/** @param {RouteContext} context */
	messages(context) {
		const { request, env, url } = context;
		return request.method === 'GET' ? renderMessagesPage(request, env, url) : submitMessage(context);
	},
	/** @param {RouteContext} context */
	async messagePost({ request, env, url }) {
		const prefix = `${paths.messages}posts/`;
		const rawSegment = url.pathname.slice(prefix.length);
		let slug;
		try {
			slug = decodeURIComponent(rawSegment);
		} catch {
			return page(request, { user: await sessionUser(request, env), origin: env.SITE_ORIGIN || url.origin, error: 'Post not found.' }, 404);
		}
		if (!slug) {
			return page(request, { user: await sessionUser(request, env), origin: env.SITE_ORIGIN || url.origin, error: 'Post not found.' }, 404);
		}
		return renderMessagesPage(request, env, url, {}, 200, undefined, slug);
	},
	/** @param {RouteContext} context */
	async messagePush({ request, env, url }) {
		const user = await sessionUser(request, env);
		const form = await readForm(request);
		const endpoint = String(form.get('endpoint') ?? '');
		if (!validPushEndpoint(endpoint, [url.origin, env.SITE_ORIGIN])) {
			return renderMessagesPage(request, env, url, { error: 'A valid push subscription is required.' }, 422, user);
		}
		const operation = form.get('operation');
		if (operation === 'status') {
			const [userEnabled, feedEnabled] = await Promise.all([
				user ? hasUserPushSubscription(env.DB, endpoint, user.id) : Promise.resolve(false),
				hasFeedPushSubscription(env.DB, endpoint),
			]);
			return json({ enabled: userEnabled || feedEnabled });
		}
		if (operation === 'unsubscribe') {
			await Promise.all([
				user ? deleteUserPushSubscription(env.DB, endpoint, user.id) : Promise.resolve(),
				deleteFeedPushSubscription(env.DB, endpoint),
			]);
		} else {
			const p256dh = String(form.get('p256dh') ?? '');
			const auth = String(form.get('auth') ?? '');
			if (!validPushKeys(p256dh, auth)) {
				return renderMessagesPage(request, env, url, { error: 'Subscription keys are required.' }, 422, user);
			}
			if (user) {
				await savePushSubscription(env.DB, { id: crypto.randomUUID(), userId: user.id, endpoint, p256dh, auth });
			} else {
				await saveFeedPushSubscription(env.DB, { id: crypto.randomUUID(), endpoint, p256dh, auth });
			}
		}
		return redirect(paths.messages);
	},
	/** @param {RouteContext} context */
	async messagesVisibility({ request, env, ctx, url }) {
		const user = await sessionUser(request, env);
		if (!user) { return redirect(paths.login, {}, 302); }
		if (!user.is_owner) {
			return renderMessagesPage(request, env, url, { error: 'Only the site owner can change post visibility.' }, 403, user);
		}
		const form = await readForm(request);
		const messageId = String(form.get('messageId') ?? '');
		const makePublic = String(form.get('public') ?? '') === '1';
		const updated = messageId ? await setMessageVisibility(env.DB, messageId, makePublic) : null;
		if (!updated) {
			return renderMessagesPage(request, env, url, { error: 'Message not found.' }, 404, user);
		}
		if (!makePublic) {
			ctx.waitUntil((async () => {
				const { mediaIds, previewIds } = await getMessageAssetIds(env.DB, messageId);
				await Promise.all([
					...mediaIds.map((id) => { return caches.default.delete(mediaCacheKey(url.origin, 'id', id)); }),
					...previewIds.map((id) => { return caches.default.delete(mediaCacheKey(url.origin, 'preview', id)); }),
				]);
			})().catch((error) => {
				logError(error, { app: 'messages', operation: 'evictMediaCache', messageId });
			}));
		}
		const returnTo = String(form.get('returnTo') ?? '');
		const returnPostId = String(form.get('returnPostId') ?? '').trim();
		const flag = makePublic ? 'public' : 'private';
		if (returnTo === 'post' && returnPostId) {
			const target = returnPostId === updated.id && updated.slug
				? { slug: updated.slug }
				: await getPostById(env.DB, returnPostId, user);
			if (target?.slug) {
				return redirect(`${messagePostPath(target.slug)}?visibility=${flag}`);
			}
			return redirect(`${paths.messages}?visibility=${flag}`);
		}
		if (returnTo === 'public') {
			return redirect(`${paths.messages}?view=public&visibility=${flag}`);
		}
		if (returnTo === 'conversation' && updated.conversationId) {
			return redirect(`${paths.messages}?conversationId=${encodeURIComponent(updated.conversationId)}&visibility=${flag}`);
		}
		return redirect(`${paths.messages}?visibility=${flag}`);
	},
	/** @param {RouteContext} context */
	messagesLike({ request, env, url }) {
		return handleLikeRequest({
			request,
			env,
			idField: 'messageId',
			loginReturnTo: paths.messages,
			toggleLike: (db, messageId, user, liked) => {
				return setMessageLike(db, messageId, user.id, Boolean(user.is_owner), liked);
			},
			renderLike: (result, { returnTo }) => {
				return likeControl({ id: result.id, likeCount: result.likeCount, likedByViewer: result.liked }, { returnTo });
			},
			onNotFound: (user) => {
				return renderMessagesPage(request, env, url, { error: 'Post not found.' }, 404, user);
			},
			redirectUrl: (result, { returnTo }) => {
				if (returnTo === 'post') {
					return messagePostPath(result.slug);
				}
				if (returnTo === 'public') {
					return `${paths.messages}?view=public#post-${encodeURIComponent(result.id)}`;
				}
				return `${paths.messages}#post-${encodeURIComponent(result.id)}`;
			},
		});
	},
	/** @param {RouteContext} context */
	async messagesFeed({ env, url }) {
		const posts = await getPublicPosts(env.DB, 50);
		const origin = env.SITE_ORIGIN || url.origin;
		return new Response(renderRssFeed(posts, origin), {
			status: 200,
			headers: {
				'Content-Type': 'application/rss+xml; charset=utf-8',
				'Cache-Control': 'public, max-age=300',
			},
		});
	},
	/** @param {RouteContext} context */
	async messagesMedia({ request, env, ctx, url }) {
		const user = await sessionUser(request, env);
		const viewerId = user?.id ?? null;
		const viewerIsOwner = Boolean(user?.is_owner);
		const rangeHeader = request.headers.get('Range');
		const previewId = url.searchParams.get('preview');
		if (previewId) {
			const cacheKey = mediaCacheKey(url.origin, 'preview', previewId);
			const [meta, cached] = await Promise.all([
				getPreviewMetadata(env.DB, previewId, viewerId, viewerIsOwner),
				caches.default.match(cacheKey),
			]);
			if (!meta) {
				await cached?.body?.cancel();
				return new Response('Not found', { status: 404 });
			}
			if (meta.imageR2Key) {
				return serveR2Media(request, env, ctx, {
					key: meta.imageR2Key,
					mime: meta.mime,
					isPublic: Boolean(meta.isPublic),
					cacheKey,
					cached,
					logContext: { app: 'messages', previewId },
				});
			}
			if (meta.isPublic && cached) { return cached; }
			await cached?.body?.cancel();
			const preview = await getPreviewImage(env.DB, previewId, viewerId, viewerIsOwner);
			if (!preview || !preview.image) { return new Response('Not found', { status: 404 }); }
			const bytes = toUint8Array(preview.image);
			const headers = {
				'Content-Type': preview.mime,
				'Content-Disposition': 'inline',
				'Cache-Control': preview.isPublic ? 'public, max-age=3600' : 'private, no-store',
			};
			if (preview.isPublic) {
				ctx.waitUntil(caches.default.put(cacheKey, new Response(bytes, { headers })).catch((error) => {
					logError(error, { app: 'messages', operation: 'previewCacheWrite', previewId });
				}));
			}
			return new Response(bytes, { status: 200, headers });
		}

		const mediaId = url.searchParams.get('id') ?? '';
		if (!mediaId) { return new Response('Not found', { status: 404 }); }
		const cacheKey = mediaCacheKey(url.origin, 'id', mediaId);
		const [meta, cached] = await Promise.all([
			getMediaMetadata(env.DB, mediaId, viewerId, viewerIsOwner),
			!rangeHeader ? caches.default.match(cacheKey) : Promise.resolve(undefined),
		]);
		if (!meta) {
			await cached?.body?.cancel();
			return new Response('Not found', { status: 404 });
		}
		if (meta.isPublic && meta.kind === 'image' && !rangeHeader && cached) { return cached; }
		await cached?.body?.cancel();

		const cacheControl = meta.isPublic ? 'public, max-age=3600' : 'private, no-store';
		const parsedRange = parseByteRange(rangeHeader, meta.byteSize);
		if (parsedRange === 'unsatisfiable') {
			return new Response(null, {
				status: 416,
				headers: { 'Content-Range': `bytes */${meta.byteSize}` },
			});
		}

		const range = parsedRange
			? { start: parsedRange.start, end: Math.min(parsedRange.end, parsedRange.start + MAX_STREAM_RANGE_BYTES - 1) }
			: null;
		const start = range ? range.start : 0;
		const end = range ? range.end : meta.byteSize - 1;
		const length = end - start + 1;

		/** @type {Record<string, string>} */
		const headers = {
			'Content-Type': meta.mime,
			'Content-Disposition': 'inline',
			'Accept-Ranges': 'bytes',
			'Content-Length': String(length),
			'Cache-Control': cacheControl,
		};
		if (range) {
			headers['Content-Range'] = `bytes ${start}-${end}/${meta.byteSize}`;
		}
		if (meta.r2Key) {
			return serveR2Media(request, env, ctx, {
				key: meta.r2Key,
				mime: meta.mime,
				isPublic: Boolean(meta.isPublic),
				cacheKey: meta.kind === 'image' ? cacheKey : undefined,
				cached,
				rangeHeader,
				byteSize: meta.byteSize,
				maxRangeBytes: MAX_STREAM_RANGE_BYTES,
				logContext: { app: 'messages', mediaId },
			});
		}
		if (!range && meta.kind === 'image') {
			const startChunk = Math.floor(start / MEDIA_CHUNK_BYTES);
			const endChunk = Math.floor(end / MEDIA_CHUNK_BYTES);
			const chunks = await getMediaChunks(env.DB, meta.id, startChunk, endChunk);
			const assembled = new Uint8Array(length);
			let destOffset = 0;
			for (const chunk of chunks) {
				const chunkStart = chunk.chunkIndex * MEDIA_CHUNK_BYTES;
				const bytes = toUint8Array(chunk.data);
				const sliceStart = Math.max(0, start - chunkStart);
				const sliceEnd = Math.min(bytes.byteLength, end - chunkStart + 1);
				if (sliceEnd > sliceStart) {
					assembled.set(bytes.subarray(sliceStart, sliceEnd), destOffset);
					destOffset += sliceEnd - sliceStart;
				}
			}
			if (meta.isPublic) {
				ctx.waitUntil(caches.default.put(cacheKey, new Response(assembled, { status: 200, headers })).catch((error) => {
					logError(error, { app: 'messages', operation: 'mediaCacheWrite', mediaId });
				}));
			}
			return new Response(assembled, { status: 200, headers });
		}
		// Pipe through FixedLengthStream so Workers preserves Content-Length on streamed bodies.
		const body = streamMediaRange(env.DB, meta.id, start, end).pipeThrough(new FixedLengthStream(length));
		return new Response(body, { status: range ? 206 : 200, headers });
	},
};
