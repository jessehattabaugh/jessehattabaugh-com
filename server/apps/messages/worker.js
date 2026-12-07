import { createUser, getUserById, getUserByEmailAny, getOwner, claimOwner, normalizeEmail } from '../../data/accounts.js';
import { getOrCreateConversation, getConversation, getUserConversation, getAllConversations, getMessages, createMessage, savePushSubscription, deleteUserPushSubscription, hasUserPushSubscription } from './data.js';
import { sessionUser, emailVerification, validEmail } from '../../auth/service.js';
import { notifyNewMessage } from './notifications.js';
import { json, redirect } from '../../http/responses.js';
import { render } from '../../../shared/html.js';
import { messagesPage, messagesFragment } from './templates.js';
import { paths } from '../../../shared/routes.js';
import { readForm } from '../../http/request.js';
import { timingSafeEqualStrings } from '../../crypto/timing-safe.js';
import { validPushEndpoint, validPushKeys } from '../../push/vapid.js';

/** @param {Request} request @param {import('./templates.js').MessagesData} data @param {number} [status] */
function page(request, data, status = 200) {
	const fragment = request.headers.get('X-Fragment') === 'true';
	return new Response(render(fragment ? messagesFragment(data) : messagesPage(data)), {
		status,
		headers: { 'Content-Type': 'text/html;charset=utf-8', Vary: 'X-Fragment', 'Cache-Control': 'no-store' },
	});
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {URL} url @param {import('./templates.js').MessagesData} [extra] @param {number} [status] @param {Awaited<ReturnType<typeof sessionUser>>} [resolvedUser] */
async function renderMessagesPage(request, env, url, extra = {}, status = 200, resolvedUser = undefined) {
	const user = resolvedUser === undefined ? await sessionUser(request, env) : resolvedUser;
	if (!user && url.searchParams.has('conversationId')) {
		return redirect(paths.login, {}, 302);
	}
	/** @type {import('./templates.js').MessagesData} */
	const data = { user, notice: url.searchParams.has('sent') ? 'Message sent — Jesse will get back to you.' : undefined };
	if (url.searchParams.has('checkEmail')) {
		data.notice = 'Your message has been submitted unverified. To ensure a timely response, please click the link in the verification email we just sent you.';
	}
	if (url.searchParams.has('verified')) { data.notice = 'Your email and message are verified. Jesse has been notified.'; }
	if (user) {
		data.values = { name: user.display_name, email: user.email ?? '' };
		data.canRegister = true;
		data.canUpdateEmail = true;
		data.canSetup = !!env.OWNER_SETUP_TOKEN && user.email_verified === 1 && !user.is_owner && !(await getOwner(env.DB));
		data.vapidPublicKey = env.VAPID_PRIVATE_KEY ? env.VAPID_PUBLIC_KEY : undefined;
		let conversationId = extra.conversationId ?? url.searchParams.get('conversationId') ?? undefined;
		if (user.is_owner) {
			const all = await getAllConversations(env.DB);
			data.conversations = all.map((conversation) => {
				return {
					id: conversation.id, 'display_name': conversation.display_name,
					href: `${paths.messages}?conversationId=${encodeURIComponent(conversation.id)}`,
				};
			});
			if (conversationId && !all.some((conversation) => { return conversation.id === conversationId; })) {
				return page(request, { user, error: 'Conversation not found.' }, 404);
			}
		} else {
			const own = await getUserConversation(env.DB, user.id);
			if (conversationId && conversationId !== own?.id) {
				return page(request, { user, error: 'Conversation not found.' }, 404);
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
	return page(request, { ...data, ...extra, values: { ...data.values, ...extra.values } }, status);
}

/** @param {Request} request @param {import('../../types.js').Env} env @param {ExecutionContext} ctx @param {URL} url */
async function submitMessage(request, env, ctx, url) {
	const form = await readForm(request);
	const user = await sessionUser(request, env);
	const shared = ['title', 'text', 'url'].map((name) => {
		return String(form.get(name) ?? '').trim();
	}).filter(Boolean).join('\n');
	const message = String(form.get('message') ?? shared).trim();
	const name = String(form.get('name') ?? '').trim();
	const email = normalizeEmail(String(form.get('email') ?? ''));
	const values = user ? { message } : { name, email, message };
	let conversationId = String(form.get('conversationId') ?? '');
	const draft = { values, conversationId: conversationId || undefined };
	if (!message || message.length > 10000) {
		return renderMessagesPage(request, env, url, { ...draft, error: 'Enter a message of at most 10,000 characters.' }, 422, user);
	}
	if (!user && (!name || name.length > 100 || !validEmail(email))) {
		return renderMessagesPage(request, env, url, { ...draft, error: 'Enter your name and a valid email address.' }, 422, user);
	}
	if (!user || (user.email_verified !== 1 && user.email)) {
		const senderEmail = user?.email ?? email;
		let guest = await getUserByEmailAny(env.DB, senderEmail);
		if (!guest) {
			const id = crypto.randomUUID();
			await createUser(env.DB, { id, displayName: name, email });
			guest = await getUserById(env.DB, id);
		}
		if (!guest) { throw new Error('Guest account missing'); }
		// An existing email is never sufficient to acquire its session or modify it.
		const conversation = await getOrCreateConversation(env.DB, guest.id);
		await emailVerification(env, request, { userId: guest.id, email: senderEmail, name: user?.display_name ?? name, message, conversationId: conversation.id, purpose: 'guest-message' });
		return redirect(`${paths.messages}?checkEmail=1`);
	}
	if (!user.is_owner) {
		const own = await getOrCreateConversation(env.DB, user.id);
		if (conversationId && conversationId !== own.id) {
			return page(request, { user, error: 'Conversation not found.' }, 404);
		}
		conversationId = own.id;
	} else if (!conversationId || !(await getConversation(env.DB, conversationId))) {
		return renderMessagesPage(request, env, url, { error: 'Select a conversation before sending a reply.', values }, 422, user);
	}
	await createMessage(env.DB, { id: crypto.randomUUID(), conversationId, senderUserId: user.id, content: message, verified: user.email_verified === 1 });
	if (user.email_verified === 1) {
		ctx.waitUntil(
			notifyNewMessage(env, { conversationId, senderIsOwner: !!user.is_owner, senderName: user.display_name, content: message })
				.catch((error) => { console.error('Message notification failed', error); }),
		);
	}
	return redirect(`${paths.messages}?conversationId=${encodeURIComponent(conversationId)}&sent=1`);
}

/** @typedef {{ request: Request, env: import('../../types.js').Env, ctx: ExecutionContext, url: URL }} RouteContext */

/** Per-route handlers for the Messages app. */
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
		if (!user) { return redirect(paths.login, {}, 302); }
		const form = await readForm(request);
		const endpoint = String(form.get('endpoint') ?? '');
		if (!validPushEndpoint(endpoint, [url.origin, env.SITE_ORIGIN])) {
			return renderMessagesPage(request, env, url, { error: 'A valid push subscription is required.' }, 422, user);
		}
		if (form.get('operation') === 'status') {
			return json({ enabled: await hasUserPushSubscription(env.DB, endpoint, user.id) });
		}
		if (form.get('operation') === 'unsubscribe') {
			await deleteUserPushSubscription(env.DB, endpoint, user.id);
		} else {
			const p256dh = String(form.get('p256dh') ?? '');
			const auth = String(form.get('auth') ?? '');
			if (!validPushKeys(p256dh, auth)) { return renderMessagesPage(request, env, url, { error: 'Subscription keys are required.' }, 422, user); }
			await savePushSubscription(env.DB, { id: crypto.randomUUID(), userId: user.id, endpoint, p256dh, auth });
		}
		return redirect(paths.messages);
	},
};
