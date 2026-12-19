import { getOwner, claimOwner } from '../../data/accounts.js';
import {
	getOrCreateConversation,
	getVisitorConversation,
	getUserConversation,
	getAllConversations,
	getMessages,
	getPublicPosts,
	getAllMessagesFeed,
	getPostById,
	setMessageVisibility,
	createMessage,
	getMediaMetadata,
	getMediaChunks,
	getPreviewMetadata,
	getPreviewImage,
	savePushSubscription,
	deleteUserPushSubscription,
	hasUserPushSubscription,
	saveFeedPushSubscription,
	deleteFeedPushSubscription,
	hasFeedPushSubscription,
} from './data.js';
import { loginRedirect, sessionUser } from '../../auth/service.js';
import { notifyNewMessage, notifyNewPublicPost } from './notifications.js';
import { validateMedia, splitMediaChunks, parseByteRange, MEDIA_CHUNK_BYTES } from './media.js';
import { fetchPostOpenGraph } from './opengraph.js';
import { renderRssFeed } from './rss.js';
import { createPageRenderer, json, redirect } from '../../http/responses.js';
import { messagesPage, messagesFragment } from './templates.js';
import { paths } from '../../../shared/routes.js';
import { readForm, RequestBodyError } from '../../http/request.js';
import { timingSafeEqualStrings } from '../../crypto/timing-safe.js';
import { validPushEndpoint, validPushKeys, vapidConfig } from '../../push/vapid.js';
/** @import { RouteContext } from '../../types.js' */

const MAX_MULTIPART_BYTES = 11 * 1024 * 1024; // 10 MiB video + multipart overhead
const MAX_URLENCODED_BYTES = 131_072; // 128 KiB for plain text forms
const MAX_STREAM_RANGE_BYTES = 2 * 1024 * 1024; // Cap single-range video slices to keep Worker RAM bounded
const STREAM_CHUNK_BATCH = 4; // 4 × 512 KiB = 2 MiB per pull
const CONVERSATIONS_PAGE_SIZE = 100;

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

/** @param {Request} request @param {import('../../types.js').Env} env @param {URL} url @param {import('./templates.js').MessagesData} [extra] @param {number} [status] @param {Awaited<ReturnType<typeof sessionUser>>} [resolvedUser] */
async function renderMessagesPage(request, env, url, extra = {}, status = 200, resolvedUser = undefined) {
	const user = resolvedUser === undefined ? await sessionUser(request, env) : resolvedUser;
	if (!user && (url.searchParams.has('conversationId') || url.searchParams.get('view') === 'inbox')) {
		return redirect(paths.login, {}, 302);
	}

	const origin = env.SITE_ORIGIN || url.origin;
	const postId = url.searchParams.get('post');
	if (postId) {
		const selectedPost = await getPostById(env.DB, postId, user);
		if (!selectedPost) {
			return page(request, { user, origin, error: 'Post not found.' }, 404);
		}
		return page(request, {
			user,
			origin,
			selectedPost,
			openCompose: extra.openCompose ?? url.searchParams.get('compose') === '1',
			vapidPublicKey: vapidConfig(env)?.vapidPublicKey,
			...extra,
		}, status);
	}

	let notice;
	if (url.searchParams.has('posted')) { notice = 'Published to Jessages.'; }
	else if (url.searchParams.has('sent')) { notice = 'Message sent.'; }
	else if (url.searchParams.get('visibility') === 'public') {
		notice = 'Anyone can now read this post here or in the RSS feed.';
	} else if (url.searchParams.get('visibility') === 'private') {
		notice = 'Removed from the public feed. RSS readers may still have a copy.';
	}

	/** @type {'feed' | 'public' | 'inbox'} */
	let view = 'feed';
	if (extra.conversationId || url.searchParams.has('conversationId') || url.searchParams.get('view') === 'inbox') {
		view = 'inbox';
	} else if (url.searchParams.get('view') === 'public' && user?.is_owner) {
		view = 'public';
	}

	const rawConversationsPage = Number.parseInt(url.searchParams.get('conversationsPage') ?? '1', 10);
	const conversationsPage = Number.isInteger(rawConversationsPage) && rawConversationsPage > 1 ? rawConversationsPage : 1;
	const requestedConversationId = extra.conversationId ?? url.searchParams.get('conversationId') ?? undefined;
	const shouldLoadPosts = view !== 'inbox';
	const userConversationPromise = user && !user.is_owner ? getUserConversation(env.DB, user.id) : Promise.resolve(null);
	const allConversationsPromise = user?.is_owner
		? getAllConversations(env.DB, CONVERSATIONS_PAGE_SIZE, (conversationsPage - 1) * CONVERSATIONS_PAGE_SIZE)
		: Promise.resolve(null);
	const selectedConversationPromise = user?.is_owner && requestedConversationId
		? getVisitorConversation(env.DB, requestedConversationId)
		: Promise.resolve(null);
	const ownerPromise = user && env.OWNER_SETUP_TOKEN && user.email_verified === 1 && !user.is_owner
		? getOwner(env.DB)
		: Promise.resolve({ id: 'skip', 'display_name': '' });
	let postsPromise = Promise.resolve(/** @type {import('./data.js').HydratedMessage[] | undefined} */ (undefined));
	if (shouldLoadPosts) {
		postsPromise = view === 'feed' && user?.is_owner ? getAllMessagesFeed(env.DB, 50) : getPublicPosts(env.DB, 50);
	}

	const [posts, existingOwner, allConversations, selectedConversation, ownConversation] = await Promise.all([
		postsPromise,
		ownerPromise,
		allConversationsPromise,
		selectedConversationPromise,
		userConversationPromise,
	]);

	/** @type {import('./templates.js').MessagesData} */
	const data = {
		user,
		origin,
		notice,
		view,
		openCompose: extra.openCompose ?? url.searchParams.get('compose') === '1',
		vapidPublicKey: vapidConfig(env)?.vapidPublicKey,
		posts,
	};

	if (user) {
		data.values = { name: user.display_name, email: user.email ?? '' };
		data.canRegister = true;
		data.canUpdateEmail = true;
		data.canSetup = !!env.OWNER_SETUP_TOKEN && user.email_verified === 1 && !user.is_owner && !existingOwner;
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
				return params.size ? `${paths.messages}?${params}` : paths.messages;
			};
			data.conversations = allConversations.items.map((conversation) => {
				const params = new URLSearchParams({ conversationId: conversation.id });
				if (conversationsPage > 1) { params.set('conversationsPage', String(conversationsPage)); }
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
				const thread = await getMessages(env.DB, conversationId, { limit: 100, before, after });
				data.messages = thread.items.map((message) => {
					return { ...message, sent: message.sender_user_id === user.id };
				});
				const threadHref = (/** @type {{ before?: string, after?: string }} */ cursor = {}) => {
					const params = new URLSearchParams({ conversationId });
					if (user.is_owner && conversationsPage > 1) { params.set('conversationsPage', String(conversationsPage)); }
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
		values: { ...data.values, ...extra.values },
		postValues: { ...data.postValues, ...extra.postValues },
	}, status);
}

/**
 * Extract and validate an optional uploaded photo or video from a form.
 * @param {FormData} form
 * @returns {Promise<{ valid: true, media: { kind: 'image' | 'video', mime: string, bytes: Uint8Array, width: number | null, height: number | null } | null } | { valid: false }>}
 */
async function readOptionalMedia(form) {
	const file = form.get('media');
	if (!file || typeof file === 'string' || file.size === 0) {
		return { valid: true, media: null };
	}
	const validated = validateMedia(await file.arrayBuffer());
	if (!validated) { return { valid: false }; }
	return { valid: true, media: validated };
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {ExecutionContext} ctx @param {URL} url @param {FormData} form @param {NonNullable<Awaited<ReturnType<typeof sessionUser>>> | null} user */
async function submitOwnerPost(request, env, ctx, url, form, user) {
	if (!user) { return loginRedirect(paths.messages); }
	if (!user.is_owner) {
		return renderMessagesPage(request, env, url, { error: 'Only the site owner can publish directly to the public feed.' }, 403, user);
	}
	if (user.email_verified !== 1) {
		return renderMessagesPage(request, env, url, { error: 'Verify your email address before sending messages.' }, 403, user);
	}
	const content = String(form.get('content') ?? '').trim();
	const alt = String(form.get('alt') ?? '').trim().slice(0, 300);
	const postValues = { content, alt };
	const mediaCheck = await readOptionalMedia(form);
	if (!mediaCheck.valid) {
		return renderMessagesPage(request, env, url, {
			postValues, openCompose: true,
			error: 'Choose a JPEG, PNG, WebP, or GIF photo (up to 2 MB) or an MP4, WebM, or MOV video (up to 10 MB).',
		}, 422, user);
	}
	if ((!content && !mediaCheck.media) || content.length > 10000) {
		return renderMessagesPage(request, env, url, {
			postValues, openCompose: true,
			error: 'Write a post (up to 10,000 characters) or attach a photo or video.',
		}, 422, user);
	}

	const feedConversation = await getOrCreateConversation(env.DB, user.id);
	const postId = crypto.randomUUID();
	const previews = content ? await fetchPostOpenGraph(content, [url.origin, env.SITE_ORIGIN]) : [];
	await createMessage(env.DB, {
		id: postId,
		conversationId: feedConversation.id,
		senderUserId: user.id,
		content,
		verified: true,
		isPublic: true,
		media: mediaCheck.media ? {
			id: crypto.randomUUID(),
			kind: mediaCheck.media.kind,
			mime: mediaCheck.media.mime,
			byteSize: mediaCheck.media.bytes.byteLength,
			alt,
			width: mediaCheck.media.width ?? null,
			height: mediaCheck.media.height ?? null,
			chunks: splitMediaChunks(mediaCheck.media.bytes),
		} : null,
		previews,
	});
	ctx.waitUntil(
		notifyNewPublicPost(env, {
			postId,
			senderName: user.display_name,
			content,
			mediaKind: mediaCheck.media?.kind,
		}).catch((error) => { console.error('Public post notification failed', error); }),
	);
	return redirect(`${paths.messages}?posted=1`);
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {ExecutionContext} ctx @param {URL} url */
async function submitMessage(request, env, ctx, url) {
	const user = await sessionUser(request, env);
	if (!user) {
		await request.body?.cancel();
		return loginRedirect(paths.messages);
	}
	if (user.email_verified !== 1) {
		return renderMessagesPage(request, env, url, { error: 'Verify your email address before sending messages.' }, 403, user);
	}

	const contentType = request.headers.get('Content-Type') ?? '';
	const isMultipart = contentType.split(';')[0].trim().toLowerCase() === 'multipart/form-data';
	let form;
	try {
		form = await readForm(request, { maxBytes: isMultipart ? MAX_MULTIPART_BYTES : MAX_URLENCODED_BYTES });
	} catch (error) {
		if (!(error instanceof RequestBodyError)) { throw error; }
		return renderMessagesPage(request, env, url, {
			error: 'The upload was too large or unreadable. Choose a JPEG, PNG, WebP, or GIF photo (up to 2 MB) or an MP4, WebM, or MOV video (up to 10 MB).',
		}, error.status, user);
	}

	if (String(form.get('mode') ?? '') === 'post') {
		return submitOwnerPost(request, env, ctx, url, form, user);
	}

	const shared = ['title', 'text', 'url'].map((name) => {
		return String(form.get(name) ?? '').trim();
	}).filter(Boolean).join('\n');
	const message = String(form.get('message') ?? shared).trim();
	const alt = String(form.get('alt') ?? '').trim().slice(0, 300);
	const values = { message, alt };
	let conversationId = String(form.get('conversationId') ?? '');
	const draft = { values, conversationId: conversationId || undefined, openCompose: String(form.get('composer') ?? '') === 'modal' };

	const mediaCheck = await readOptionalMedia(form);
	if (!mediaCheck.valid) {
		return renderMessagesPage(request, env, url, {
			...draft,
			error: 'Choose a JPEG, PNG, WebP, or GIF photo (up to 2 MB) or an MP4, WebM, or MOV video (up to 10 MB).',
		}, 422, user);
	}
	if ((!message && !mediaCheck.media) || message.length > 10000) {
		return renderMessagesPage(request, env, url, { ...draft, error: 'Write a message (up to 10,000 characters) or attach a photo or video.' }, 422, user);
	}
	if (!user.is_owner) {
		const own = await getOrCreateConversation(env.DB, user.id);
		if (conversationId && conversationId !== own.id) {
			return page(request, { user, origin: env.SITE_ORIGIN || url.origin, error: 'Conversation not found.' }, 404);
		}
		conversationId = own.id;
	} else if (!conversationId || !(await getVisitorConversation(env.DB, conversationId))) {
		return renderMessagesPage(request, env, url, { view: 'inbox', error: 'Select a conversation before sending a reply.', values }, 422, user);
	}
	const messageId = crypto.randomUUID();
	const previews = message ? await fetchPostOpenGraph(message, [url.origin, env.SITE_ORIGIN]) : [];
	await createMessage(env.DB, {
		id: messageId,
		conversationId,
		senderUserId: user.id,
		content: message,
		verified: true,
		isPublic: false,
		media: mediaCheck.media ? {
			id: crypto.randomUUID(),
			kind: mediaCheck.media.kind,
			mime: mediaCheck.media.mime,
			byteSize: mediaCheck.media.bytes.byteLength,
			alt,
			width: mediaCheck.media.width ?? null,
			height: mediaCheck.media.height ?? null,
			chunks: splitMediaChunks(mediaCheck.media.bytes),
		} : null,
		previews,
	});
	ctx.waitUntil(
		notifyNewMessage(env, {
			conversationId,
			senderIsOwner: !!user.is_owner,
			senderName: user.display_name,
			content: message || (mediaCheck.media ? `Sent a ${mediaCheck.media.kind}` : ''),
			verified: true,
		}).catch((error) => { console.error('Message notification failed', error); }),
	);
	return redirect(`${paths.messages}?conversationId=${encodeURIComponent(conversationId)}&sent=1`);
}

/** Per-route handlers for the Messages / Jessages app. */
export const messagesHandlers = {
	/** @param {RouteContext} context */
	messages({ request, env, ctx, url }) {
		return request.method === 'GET' ? renderMessagesPage(request, env, url) : submitMessage(request, env, ctx, url);
	},
	/** @param {RouteContext} context */
	async setup({ request, env, url }) {
		const user = await sessionUser(request, env);
		if (!user) { return loginRedirect(); }
		if (user.email_verified !== 1) {
			return renderMessagesPage(request, env, url, { error: 'Verify your email address before claiming site ownership.' }, 403, user);
		}
		const token = String((await readForm(request)).get('setupToken') ?? '');
		if (!env.OWNER_SETUP_TOKEN || !(await timingSafeEqualStrings(token, env.OWNER_SETUP_TOKEN))) {
			return renderMessagesPage(request, env, url, { error: 'The owner setup token is invalid.' }, 422, user);
		}
		if (!(await claimOwner(env.DB, user.id))) {
			return renderMessagesPage(request, env, url, { error: 'A site owner has already been configured.' }, 409, user);
		}
		return redirect(paths.messages);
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
	async messagesVisibility({ request, env, url }) {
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
		const returnTo = String(form.get('returnTo') ?? '');
		const flag = makePublic ? 'public' : 'private';
		if (returnTo === 'public') {
			return redirect(`${paths.messages}?view=public&visibility=${flag}`);
		}
		if (returnTo === 'conversation' && updated.conversationId) {
			return redirect(`${paths.messages}?conversationId=${encodeURIComponent(updated.conversationId)}&visibility=${flag}`);
		}
		return redirect(`${paths.messages}?visibility=${flag}`);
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
			const preview = await getPreviewImage(env.DB, previewId, viewerId, viewerIsOwner);
			if (!preview) { return new Response('Not found', { status: 404 }); }
			const bytes = toUint8Array(preview.image);
			const headers = {
				'Content-Type': preview.mime,
				'Content-Disposition': 'inline',
				'Cache-Control': preview.isPublic ? 'public, max-age=3600' : 'private, no-store',
			};
			if (preview.isPublic) {
				ctx.waitUntil(caches.default.put(cacheKey, new Response(bytes, { headers })).catch((error) => {
					console.error('Messages preview cache write failed', error);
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
		} else if (meta.kind === 'image') {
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
					console.error('Messages media cache write failed', error);
				}));
			}
			return new Response(assembled, { status: 200, headers });
		}
		// Pipe through FixedLengthStream so Workers preserves Content-Length on streamed bodies.
		const body = streamMediaRange(env.DB, meta.id, start, end).pipeThrough(new FixedLengthStream(length));
		return new Response(body, { status: range ? 206 : 200, headers });
	},
};
