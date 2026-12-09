import { getOrCreateUserByEmail, getOwner, claimOwner, normalizeEmail } from '../../data/accounts.js';
import {
	getOrCreateConversation,
	getConversation,
	getUserConversation,
	getAllConversations,
	getMessages,
	getPublicPosts,
	getPostById,
	setMessageVisibility,
	createMessage,
	saveMessageMedia,
	getMediaMetadata,
	getMediaChunks,
	saveLinkPreviews,
	getPreviewImage,
	savePushSubscription,
	deleteUserPushSubscription,
	hasUserPushSubscription,
	saveFeedPushSubscription,
	deleteFeedPushSubscription,
	hasFeedPushSubscription,
} from './data.js';
import { sessionUser, emailVerification, validEmail } from '../../auth/service.js';
import { notifyNewMessage, notifyNewPublicPost } from './notifications.js';
import { validateMedia, splitMediaChunks, parseByteRange, MEDIA_CHUNK_BYTES } from './media.js';
import { fetchPostOpenGraph } from './opengraph.js';
import { renderRssFeed } from './rss.js';
import { htmlResponse, json, redirect } from '../../http/responses.js';
import { messagesPage, messagesFragment } from './templates.js';
import { paths } from '../../../shared/routes.js';
import { readForm } from '../../http/request.js';
import { timingSafeEqualStrings } from '../../crypto/timing-safe.js';
import { validPushEndpoint, validPushKeys } from '../../push/vapid.js';

const MAX_MULTIPART_BYTES = 11 * 1024 * 1024; // 10 MiB video + multipart overhead
const MAX_URLENCODED_BYTES = 131_072; // 128 KiB for plain text forms

/** @param {Request} request @param {import('./templates.js').MessagesData} data @param {number} [status] */
function page(request, data, status = 200) {
	return htmlResponse(request, () => { return messagesPage(data); }, () => { return messagesFragment(data); }, { status });
}

/** @param {ArrayBuffer | number[]} raw */
function toUint8Array(raw) {
	return raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array(raw);
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {URL} url @param {import('./templates.js').MessagesData} [extra] @param {number} [status] @param {Awaited<ReturnType<typeof sessionUser>>} [resolvedUser] */
async function renderMessagesPage(request, env, url, extra = {}, status = 200, resolvedUser = undefined) {
	const user = resolvedUser === undefined ? await sessionUser(request, env) : resolvedUser;
	if (!user && url.searchParams.has('conversationId')) {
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
			vapidPublicKey: env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY : undefined,
			...extra,
		}, status);
	}

	let notice;
	if (url.searchParams.has('posted')) { notice = 'Published to Jessages.'; }
	else if (url.searchParams.has('sent')) { notice = 'Message sent — Jesse will get back to you.'; }
	else if (url.searchParams.has('checkEmail')) {
		notice = 'Your message has been submitted unverified. To ensure a timely response, please click the link in the verification email we just sent you.';
	} else if (url.searchParams.has('verified')) {
		notice = 'Your email and message are verified. Jesse has been notified.';
	} else if (url.searchParams.get('visibility') === 'public') {
		notice = 'Post is now visible on the public feed.';
	} else if (url.searchParams.get('visibility') === 'private') {
		notice = 'Post removed from the public feed.';
	}

	/** @type {import('./templates.js').MessagesData} */
	const data = {
		user,
		origin,
		notice,
		vapidPublicKey: env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY : undefined,
		posts: await getPublicPosts(env.DB, 50),
	};

	if (user) {
		data.values = { name: user.display_name, email: user.email ?? '' };
		data.canRegister = true;
		data.canUpdateEmail = true;
		data.canSetup = !!env.OWNER_SETUP_TOKEN && user.email_verified === 1 && !user.is_owner && !(await getOwner(env.DB));
		let conversationId = extra.conversationId ?? url.searchParams.get('conversationId') ?? undefined;
		if (user.is_owner) {
			const all = await getAllConversations(env.DB);
			data.conversations = all.map((conversation) => {
				return {
					id: conversation.id,
					'display_name': conversation.display_name,
					href: `${paths.messages}?conversationId=${encodeURIComponent(conversation.id)}`,
				};
			});
			if (conversationId && !all.some((conversation) => { return conversation.id === conversationId; })) {
				return page(request, { user, origin, error: 'Conversation not found.' }, 404);
			}
		} else {
			const own = await getUserConversation(env.DB, user.id);
			if (conversationId && conversationId !== own?.id) {
				return page(request, { user, origin, error: 'Conversation not found.' }, 404);
			}
			conversationId = own?.id;
		}
		if (conversationId) {
			data.conversationId = conversationId;
			data.refreshHref = `${paths.messages}?conversationId=${encodeURIComponent(conversationId)}`;
			data.messages = (await getMessages(env.DB, conversationId)).map((message) => {
				return { ...message, sent: message.sender_user_id === user.id };
			});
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
 * @returns {Promise<{ valid: true, media: { kind: 'image' | 'video', mime: string, bytes: Uint8Array } | null } | { valid: false }>}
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
	if (!user) { return redirect(paths.login, {}, 302); }
	if (!user.is_owner) {
		return renderMessagesPage(request, env, url, { error: 'Only the site owner can publish directly to the public feed.' }, 403, user);
	}
	const content = String(form.get('content') ?? '').trim();
	const alt = String(form.get('alt') ?? '').trim().slice(0, 300);
	const postValues = { content, alt };
	const mediaCheck = await readOptionalMedia(form);
	if (!mediaCheck.valid) {
		return renderMessagesPage(request, env, url, {
			postValues,
			error: 'Choose a JPEG, PNG, WebP, or GIF photo (up to 2 MB) or an MP4, WebM, or MOV video (up to 10 MB).',
		}, 422, user);
	}
	if ((!content && !mediaCheck.media) || content.length > 10000) {
		return renderMessagesPage(request, env, url, {
			postValues,
			error: 'Write a post (up to 10,000 characters) or attach a photo or video.',
		}, 422, user);
	}

	const feedConversation = await getOrCreateConversation(env.DB, user.id);
	const postId = crypto.randomUUID();
	await createMessage(env.DB, {
		id: postId,
		conversationId: feedConversation.id,
		senderUserId: user.id,
		content,
		verified: true,
		isPublic: true,
	});
	if (mediaCheck.media) {
		await saveMessageMedia(env.DB, {
			id: crypto.randomUUID(),
			messageId: postId,
			kind: mediaCheck.media.kind,
			mime: mediaCheck.media.mime,
			byteSize: mediaCheck.media.bytes.byteLength,
			alt,
			chunks: splitMediaChunks(mediaCheck.media.bytes),
		});
	}
	if (content) {
		const previews = await fetchPostOpenGraph(content);
		if (previews.length > 0) {
			await saveLinkPreviews(env.DB, postId, previews);
		}
	}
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
	const contentType = request.headers.get('Content-Type') ?? '';
	const isMultipart = contentType.split(';')[0].trim().toLowerCase() === 'multipart/form-data';
	const form = await readForm(request, { maxBytes: isMultipart ? MAX_MULTIPART_BYTES : MAX_URLENCODED_BYTES });
	const user = await sessionUser(request, env);

	if (String(form.get('mode') ?? '') === 'post') {
		return submitOwnerPost(request, env, ctx, url, form, user);
	}

	const shared = ['title', 'text', 'url'].map((name) => {
		return String(form.get(name) ?? '').trim();
	}).filter(Boolean).join('\n');
	const message = String(form.get('message') ?? shared).trim();
	const name = String(form.get('name') ?? '').trim();
	const email = normalizeEmail(String(form.get('email') ?? ''));
	const alt = String(form.get('alt') ?? '').trim().slice(0, 300);
	const values = user ? { message, alt } : { name, email, message };
	let conversationId = String(form.get('conversationId') ?? '');
	const draft = { values, conversationId: conversationId || undefined };

	const uploadedFile = form.get('media');
	const hasUploadedFile = Boolean(uploadedFile && typeof uploadedFile !== 'string' && uploadedFile.size > 0);
	if (hasUploadedFile && (!user || user.email_verified !== 1)) {
		return renderMessagesPage(request, env, url, {
			...draft,
			error: 'Verify your email address before attaching photos or videos.',
		}, 422, user);
	}
	const mediaCheck = user && user.email_verified === 1 ? await readOptionalMedia(form) : { valid: true, media: null };
	if (!mediaCheck.valid) {
		return renderMessagesPage(request, env, url, {
			...draft,
			error: 'Choose a JPEG, PNG, WebP, or GIF photo (up to 2 MB) or an MP4, WebM, or MOV video (up to 10 MB).',
		}, 422, user);
	}
	if ((!message && !mediaCheck.media) || message.length > 10000) {
		return renderMessagesPage(request, env, url, { ...draft, error: 'Enter a message of at most 10,000 characters.' }, 422, user);
	}
	if (!user && (!name || name.length > 100 || !validEmail(email))) {
		return renderMessagesPage(request, env, url, { ...draft, error: 'Enter your name and a valid email address.' }, 422, user);
	}
	if (!user || (user.email_verified !== 1 && user.email)) {
		const senderEmail = user?.email ?? email;
		// An existing email is never sufficient to acquire its session or modify it.
		const guest = await getOrCreateUserByEmail(env.DB, { displayName: user?.display_name ?? name, email: senderEmail });
		const conversation = await getOrCreateConversation(env.DB, guest.id);
		await emailVerification(env, request, { userId: guest.id, email: senderEmail, name: user?.display_name ?? name, message, conversationId: conversation.id, purpose: 'guest-message' });
		return redirect(`${paths.messages}?checkEmail=1`);
	}
	if (!user.is_owner) {
		const own = await getOrCreateConversation(env.DB, user.id);
		if (conversationId && conversationId !== own.id) {
			return page(request, { user, origin: env.SITE_ORIGIN || url.origin, error: 'Conversation not found.' }, 404);
		}
		conversationId = own.id;
	} else if (!conversationId || !(await getConversation(env.DB, conversationId))) {
		return renderMessagesPage(request, env, url, { error: 'Select a conversation before sending a reply.', values }, 422, user);
	}
	const messageId = crypto.randomUUID();
	await createMessage(env.DB, {
		id: messageId,
		conversationId,
		senderUserId: user.id,
		content: message,
		verified: user.email_verified === 1,
		isPublic: false,
	});
	if (mediaCheck.media) {
		await saveMessageMedia(env.DB, {
			id: crypto.randomUUID(),
			messageId,
			kind: mediaCheck.media.kind,
			mime: mediaCheck.media.mime,
			byteSize: mediaCheck.media.bytes.byteLength,
			alt,
			chunks: splitMediaChunks(mediaCheck.media.bytes),
		});
	}
	if (message) {
		const previews = await fetchPostOpenGraph(message);
		if (previews.length > 0) {
			await saveLinkPreviews(env.DB, messageId, previews);
		}
	}
	if (user.email_verified === 1) {
		ctx.waitUntil(
			notifyNewMessage(env, {
				conversationId,
				senderIsOwner: !!user.is_owner,
				senderName: user.display_name,
				content: message || (mediaCheck.media ? `Sent a ${mediaCheck.media.kind}` : ''),
			}).catch((error) => { console.error('Message notification failed', error); }),
		);
	}
	return redirect(`${paths.messages}?conversationId=${encodeURIComponent(conversationId)}&sent=1`);
}

/** @typedef {{ request: Request, env: import('../../types.js').Env, ctx: ExecutionContext, url: URL }} RouteContext */

/** Per-route handlers for the Messages / Jessages app. */
export const messagesHandlers = {
	/** @param {RouteContext} context */
	messages({ request, env, ctx, url }) {
		return request.method === 'GET' ? renderMessagesPage(request, env, url) : submitMessage(request, env, ctx, url);
	},
	/** @param {RouteContext} context */
	async setup({ request, env, url }) {
		const user = await sessionUser(request, env);
		if (!user) { return redirect(paths.login, {}, 302); }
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
			const enabled = user
				? await hasUserPushSubscription(env.DB, endpoint, user.id)
				: await hasFeedPushSubscription(env.DB, endpoint);
			return json({ enabled });
		}
		if (operation === 'unsubscribe') {
			if (user) { await deleteUserPushSubscription(env.DB, endpoint, user.id); }
			else { await deleteFeedPushSubscription(env.DB, endpoint); }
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
	async messagesMedia({ request, env, url }) {
		const user = await sessionUser(request, env);
		const viewerId = user?.id ?? null;
		const viewerIsOwner = Boolean(user?.is_owner);

		const previewId = url.searchParams.get('preview');
		if (previewId) {
			const preview = await getPreviewImage(env.DB, previewId, viewerId, viewerIsOwner);
			if (!preview) { return new Response('Not found', { status: 404 }); }
			return new Response(toUint8Array(preview.image), {
				status: 200,
				headers: {
					'Content-Type': preview.mime,
					'Content-Disposition': 'inline',
					'Cache-Control': preview.isPublic ? 'public, max-age=3600' : 'private, no-store',
				},
			});
		}

		const mediaId = url.searchParams.get('id') ?? '';
		const meta = mediaId ? await getMediaMetadata(env.DB, mediaId, viewerId, viewerIsOwner) : null;
		if (!meta) { return new Response('Not found', { status: 404 }); }

		const cacheControl = meta.isPublic ? 'public, max-age=3600' : 'private, no-store';
		const rangeHeader = request.headers.get('Range');
		const range = parseByteRange(rangeHeader, meta.byteSize);
		if (range === 'unsatisfiable') {
			return new Response(null, {
				status: 416,
				headers: { 'Content-Range': `bytes */${meta.byteSize}` },
			});
		}

		const start = range ? range.start : 0;
		const end = range ? range.end : meta.byteSize - 1;
		const startChunk = Math.floor(start / MEDIA_CHUNK_BYTES);
		const endChunk = Math.floor(end / MEDIA_CHUNK_BYTES);
		const chunks = await getMediaChunks(env.DB, meta.id, startChunk, endChunk);
		const assembled = new Uint8Array(end - start + 1);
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

		/** @type {Record<string, string>} */
		const headers = {
			'Content-Type': meta.mime,
			'Content-Disposition': 'inline',
			'Accept-Ranges': 'bytes',
			'Content-Length': String(assembled.byteLength),
			'Cache-Control': cacheControl,
		};
		if (range) {
			headers['Content-Range'] = `bytes ${start}-${end}/${meta.byteSize}`;
		}
		return new Response(assembled, { status: range ? 206 : 200, headers });
	},
};
