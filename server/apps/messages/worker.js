import { normalizeEmail } from '../../data/accounts.js';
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
	mediaChoice,
	mediaLimits,
	photoChoice,
	videoDurationRule,
} from '../../../shared/messages/composer.js';
import {
	MEDIA_CHUNK_BYTES,
	cleanRasterImage,
	compressLargeImage,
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
import { render } from '../../../shared/html.js';
import { paths } from '../../../shared/routes.js';
import { readForm, RequestBodyError } from '../../http/request.js';
import { readStreamingMultipart, MultipartBodyError } from '../../http/multipart.js';
import { r2Key, R2StreamWriter, copyR2Object } from '../../media/r2.js';
import { logError } from '../../log.js';
import { validPushEndpoint, validPushKeys, vapidConfig } from '../../push/vapid.js';
/** @import { RouteContext } from '../../types.js' */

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

const renderPage = createPageRenderer(messagesPage, messagesFragment);

/** @param {Request} request @param {import('./templates.js').MessagesData} data @param {number} status */
async function page(request, data, status) {
	if (data.user?.email) {
		const email = new TextEncoder().encode(normalizeEmail(data.user.email));
		const digest = await crypto.subtle.digest('SHA-256', email);
		const hash = Array.from(new Uint8Array(digest), (byte) => { return byte.toString(16).padStart(2, '0'); }).join('');
		const avatar = `https://www.gravatar.com/avatar/${hash}?s=80&d=mp`;
		return renderPage(request, { ...data, avatar }, status);
	}
	return renderPage(request, data, status);
}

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

/** @param {Request} request @param {import('../../types.js').Env} env @param {URL} url @param {import('./templates.js').MessagesData} [extra] @param {number} [status] @param {Awaited<ReturnType<typeof sessionUser>>} [resolvedUser] */
async function renderMessagesPage(request, env, url, extra = {}, status = 200, resolvedUser = undefined) {
	const user = resolvedUser === undefined ? await sessionUser(request, env) : resolvedUser;
	if (!user && (url.searchParams.has('conversationId') || url.searchParams.get('view') === 'inbox')) {
		return redirect(paths.login, {}, 302);
	}
	if (!user && (url.searchParams.get('compose') === '1' || url.searchParams.has('replyTo'))) {
		return loginRedirect(paths.messages);
	}

	const origin = env.SITE_ORIGIN || url.origin;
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

	const queryPostId = url.searchParams.get('post');
	const draftPostId = !queryPostId && extra.replyReturnTo === 'post' && extra.replyReturnPostId
		? extra.replyReturnPostId
		: null;
	const candidatePostId = queryPostId ?? draftPostId;
	if (candidatePostId) {
		const selectedPost = await getPostById(env.DB, candidatePostId, user);
		if (!selectedPost && queryPostId) {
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
		replyToPost,
		openCompose,
		postValues: { ...data.postValues, ...extra.postValues },
	}, status);
}

/**
 * @typedef {object} StreamedUploadResult
 * @property {string} tmpKey
 * @property {number} byteSize
 * @property {Uint8Array} headBytes
 * @property {Uint8Array | null} smallBytes
 * @property {boolean} storedInR2
 */

/**
 * Validate, sanitize, or transcode an uploaded photo/video and store it at a permanent R2 key.
 * @param {import('../../types.js').Env} env
 * @param {StreamedUploadResult | null} upload
 * @returns {Promise<{ valid: true, media: { id: string, kind: 'image' | 'video', mime: string, byteSize: number, width: number | null, height: number | null, r2Key: string } | null } | { valid: false, error: string }>}
 */
async function processUploadedMedia(env, upload) {
	if (!upload || upload.byteSize === 0) {
		return { valid: true, media: null };
	}
	const sniffed = sniffMediaKind(upload.headBytes);
	if (!sniffed) {
		return { valid: false, error: MEDIA_ERROR_DEFAULT };
	}
	const mediaId = crypto.randomUUID();
	const finalKey = r2Key(env, 'messages', 'media', mediaId);

	/** @param {{ bytes: Uint8Array, mime: string, width: number | null, height: number | null }} file */
	const store = async ({ bytes, mime, width, height }) => {
		await env.MEDIA_BUCKET.put(finalKey, bytes, { httpMetadata: { contentType: mime } });
		return {
			valid: /** @type {const} */ (true),
			media: { id: mediaId, kind: sniffed.kind, mime, byteSize: bytes.byteLength, width, height, r2Key: finalKey },
		};
	};

	if (sniffed.kind === 'image') {
		if (upload.byteSize > MAX_RAW_IMAGE_BYTES) {
			return { valid: false, error: `Choose ${photoChoice}.` };
		}
		const cleaned = upload.byteSize <= MAX_IMAGE_BYTES && upload.smallBytes
			? cleanRasterImage(/** @type {ArrayBuffer} */ (upload.smallBytes.buffer))
			: await compressLargeImage(env, upload);
		if (!cleaned) {
			return { valid: false, error: 'Could not process this image. Try a smaller image or a different file.' };
		}
		return store(cleaned);
	}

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
async function deleteR2Keys(env, keys) {
	if (keys.length === 0) { return; }
	await Promise.allSettled(keys.map((key) => {
		return env.MEDIA_BUCKET.delete(key).catch((error) => {
			logError(error, { app: 'messages', operation: 'rollbackR2Media', key });
		});
	}));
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
 * @returns {{ kind: 'reply' | 'post' | 'message', content: string, alt: string, draft: import('./templates.js').MessagesData }}
 */
function parseSubmission(fields) {
	const alt = (fields.get('alt') ?? '').trim().slice(0, MAX_ALT_LENGTH);
	const replyToId = (fields.get('replyTo') ?? '').trim();
	const openCompose = fields.get('composer') === 'modal';
	// Owner replies also carry mode=post.
	if (replyToId) {
		const content = (fields.get('message') ?? fields.get('content') ?? '').trim();
		const returnTo = fields.get('returnTo')?.trim();
		return {
			kind: 'reply', content, alt,
			draft: {
				replyToId,
				replyReturnTo: returnTo === 'public' || returnTo === 'post' ? returnTo : 'feed',
				replyReturnPostId: (fields.get('returnPostId') ?? '').trim(),
				openCompose: true,
				values: { message: content, alt },
				postValues: { content, alt },
			},
		};
	}
	if (fields.get('mode') === 'post') {
		const content = (fields.get('content') ?? '').trim();
		return { kind: 'post', content, alt, draft: { postValues: { content, alt }, openCompose } };
	}
	const shared = ['title', 'text', 'url'].map((name) => {
		return (fields.get(name) ?? '').trim();
	}).filter(Boolean).join('\n');
	const content = (fields.get('message') ?? shared).trim();
	return {
		kind: 'message', content, alt,
		draft: { values: { message: content, alt }, conversationId: fields.get('conversationId') || undefined, openCompose },
	};
}

/** @typedef {NonNullable<Awaited<ReturnType<typeof sessionUser>>>} Sender */

/**
 * @param {D1Database} db
 * @param {Sender} user
 * @param {string} parentId
 * @param {string} replyId
 * @param {import('./templates.js').MessagesData} draft
 */
async function replyRedirect(db, user, parentId, replyId, { replyReturnTo: returnTo, replyReturnPostId: returnPostId = '' }) {
	const isPostReturn = returnTo === 'post' && Boolean(returnPostId);
	const isPublicReturn = returnTo === 'public' && Boolean(user.is_owner);
	const parentDepth = await getReplyDepthFromRoot(db, parentId, isPostReturn ? returnPostId : null, user, {
		includePrivate: !isPublicReturn,
		maxDepth: MAX_REPLY_DEPTH,
	});
	const params = new URLSearchParams();
	if (parentDepth === null || parentDepth >= MAX_REPLY_DEPTH) {
		params.set('post', parentId);
	} else if (isPostReturn) {
		params.set('post', returnPostId);
	} else if (isPublicReturn) {
		params.set('view', 'public');
	}
	params.set('replied', '1');
	return redirect(`${paths.messages}?${params}#post-${encodeURIComponent(replyId)}`);
}

/**
 * @param {Request} request
 * @param {import('../../types.js').Env} env
 * @param {ExecutionContext} ctx
 * @param {URL} url
 * @param {Sender} user
 * @param {ReturnType<typeof parseSubmission>} submission
 * @param {StreamedUploadResult | null} upload
 */
async function submitDraft(request, env, ctx, url, user, { kind, content, alt, draft }, upload) {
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
		return invalid(`Write a ${kind} (up to ${MAX_CONTENT_LENGTH.toLocaleString('en-US')} characters) or attach a photo or video.`);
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

	const mediaCheck = await processUploadedMedia(env, upload);
	if (!mediaCheck.valid) { return invalid(mediaCheck.error); }
	const { media } = mediaCheck;
	const messageId = crypto.randomUUID();
	const isPublic = kind !== 'message' && Boolean(user.is_owner);
	const cleanupKeys = media ? [media.r2Key] : [];
	try {
		conversationId ??= (await getOrCreateConversation(env.DB, user.id)).id;
		const rawPreviews = content ? await fetchPostOpenGraph(content, [url.origin, env.SITE_ORIGIN]) : [];
		const previews = await storePreviewImages(env, rawPreviews, cleanupKeys);
		await createMessage(env.DB, {
			id: messageId,
			conversationId,
			senderUserId: user.id,
			content,
			verified: true,
			isPublic,
			replyToMessageId: replyToPost?.id,
			media: media ? { ...media, alt } : null,
			previews,
		});
	} catch (error) {
		await deleteR2Keys(env, cleanupKeys);
		throw error;
	}

	if (isPublic) {
		ctx.waitUntil(
			notifyNewPublicPost(env, {
				postId: messageId,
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
				url: replyToPost ? `${paths.messages}?post=${encodeURIComponent(replyToPost.id)}` : undefined,
			}).catch((error) => { logError(error, { app: 'messages', operation: 'notifyNewMessage' }); }),
		);
	}
	if (replyToPost) {
		return replyRedirect(env.DB, user, replyToPost.id, messageId, draft);
	}
	if (kind === 'post') { return redirect(`${paths.messages}?posted=1`); }
	return redirect(`${paths.messages}?conversationId=${encodeURIComponent(conversationId)}&sent=1`);
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {ExecutionContext} ctx @param {URL} url */
async function submitMessage(request, env, ctx, url) {
	const user = await sessionUser(request, env);
	if (!user) {
		await request.body?.cancel();
		return loginRedirect(paths.messages);
	}
	if (user.email_verified !== 1) {
		await request.body?.cancel();
		return renderMessagesPage(request, env, url, { error: 'Verify your email address before sending messages.' }, 403, user);
	}

	const contentType = request.headers.get('Content-Type') ?? '';
	const isMultipart = contentType.split(';')[0].trim().toLowerCase() === 'multipart/form-data';
	/** @type {Map<string, string>} */
	let fields;
	/** @type {StreamedUploadResult | null} */
	let upload = null;
	try {
		if (isMultipart) {
			const parsed = await readStreamingMultipart(request, {
				maxTotalBytes: MAX_MULTIPART_BYTES,
				fileField: 'media',
				onFileStart: () => {
					const tmpKey = r2Key(env, 'tmp', 'messages', crypto.randomUUID());
					const writer = new R2StreamWriter(env.MEDIA_BUCKET, tmpKey, {
						maxBytes: MAX_RAW_VIDEO_BYTES,
						deferSmallPut: true,
					});
					return {
						write: (chunk) => { return writer.write(chunk); },
						abort: () => { return writer.abort(); },
						finish: async () => {
							const result = await writer.finish();
							return { tmpKey, ...result };
						},
					};
				},
			});
			({ fields } = parsed);
			upload = parsed.file;
		} else {
			const form = await readForm(request, { maxBytes: MAX_URLENCODED_BYTES });
			fields = new Map();
			for (const [name, value] of form) {
				if (typeof value === 'string') { fields.set(name, value); }
			}
		}
	} catch (error) {
		if (!(error instanceof RequestBodyError)) { throw error; }
		const draft = error instanceof MultipartBodyError && error.fields ? parseSubmission(error.fields).draft : {};
		return renderMessagesPage(request, env, url, {
			...draft,
			error: `The upload was too large or unreadable. ${MEDIA_ERROR_DEFAULT}`,
		}, error.status, user);
	}

	try {
		return await submitDraft(request, env, ctx, url, user, parseSubmission(fields), upload);
	} finally {
		if (upload?.storedInR2) {
			const { tmpKey } = upload;
			ctx.waitUntil(env.MEDIA_BUCKET.delete(tmpKey).catch((error) => {
				logError(error, { app: 'messages', operation: 'deleteTmpMedia', key: tmpKey });
			}));
		}
	}
}

/** Per-route handlers for the Messages / Jessages app. */
export const messagesHandlers = {
	/** @param {RouteContext} context */
	messages({ request, env, ctx, url }) {
		return request.method === 'GET' ? renderMessagesPage(request, env, url) : submitMessage(request, env, ctx, url);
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
			return redirect(`${paths.messages}?post=${encodeURIComponent(returnPostId)}&visibility=${flag}`);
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
	async messagesLike({ request, env, url }) {
		const user = await sessionUser(request, env);
		if (!user) { return loginRedirect(paths.messages); }
		const form = await readForm(request);
		const messageId = String(form.get('messageId') ?? '').trim();
		const liked = String(form.get('liked') ?? '') === '1';
		const returnTo = String(form.get('returnTo') ?? '');
		const result = messageId
			? await setMessageLike(env.DB, messageId, user.id, Boolean(user.is_owner), liked)
			: null;
		if (!result) {
			return renderMessagesPage(request, env, url, { error: 'Post not found.' }, 404, user);
		}
		if (request.headers.get('X-Fragment') === 'true') {
			return new Response(
				render(likeControl({ id: result.id, likeCount: result.likeCount, likedByViewer: result.liked }, { returnTo })),
				{
					status: 200,
					headers: {
						'Content-Type': 'text/html;charset=utf-8',
						Vary: 'X-Fragment',
					},
				},
			);
		}
		if (returnTo === 'post') {
			return redirect(`${paths.messages}?post=${encodeURIComponent(result.id)}`);
		}
		if (returnTo === 'public') {
			return redirect(`${paths.messages}?view=public#post-${encodeURIComponent(result.id)}`);
		}
		return redirect(`${paths.messages}#post-${encodeURIComponent(result.id)}`);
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
			if (meta.isPublic && cached) { return cached; }
			await cached?.body?.cancel();
			if (meta.imageR2Key) {
				const object = await env.MEDIA_BUCKET.get(meta.imageR2Key);
				if (!object) { return new Response('Not found', { status: 404 }); }
				const cacheControl = meta.isPublic ? 'public, max-age=3600' : 'private, no-store';
				if (request.headers.get('If-None-Match') === object.httpEtag) {
					await object.body?.cancel();
					return new Response(null, { status: 304, headers: { ETag: object.httpEtag, 'Cache-Control': cacheControl } });
				}
				const headers = {
					'Content-Type': meta.mime,
					'Content-Disposition': 'inline',
					'Content-Length': String(object.size),
					ETag: object.httpEtag,
					'Cache-Control': cacheControl,
				};
				if (meta.isPublic) {
					const [clientBody, cacheBody] = object.body.tee();
					ctx.waitUntil(caches.default.put(cacheKey, new Response(cacheBody, { status: 200, headers })).catch((error) => {
						logError(error, { app: 'messages', operation: 'previewCacheWrite', previewId });
					}));
					return new Response(clientBody, { status: 200, headers });
				}
				return new Response(object.body, { status: 200, headers });
			}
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
			const object = await env.MEDIA_BUCKET.get(meta.r2Key, range ? { range: { offset: start, length } } : undefined);
			if (!object) { return new Response('Not found', { status: 404 }); }
			if (!range && request.headers.get('If-None-Match') === object.httpEtag) {
				await object.body?.cancel();
				return new Response(null, { status: 304, headers: { ETag: object.httpEtag, 'Cache-Control': cacheControl } });
			}
			headers.ETag = object.httpEtag;
			if (meta.isPublic && meta.kind === 'image' && !range) {
				const [clientBody, cacheBody] = object.body.tee();
				ctx.waitUntil(caches.default.put(cacheKey, new Response(cacheBody, { status: 200, headers })).catch((error) => {
					logError(error, { app: 'messages', operation: 'mediaCacheWrite', mediaId });
				}));
				return new Response(clientBody, { status: 200, headers });
			}
			return new Response(object.body, { status: range ? 206 : 200, headers });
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
