import {
	getConversation,
	getPushSubscriptionsByUser,
	getOwnerPushSubscriptions,
	getAllFeedPushSubscriptions,
	deletePushSubscription,
} from './data.js';
import { notifyAll, vapidConfig } from '../../push/vapid.js';
import { paths } from '../../../shared/routes.js';

/** @param {import('../../types.js').Env} env @param {{ conversationId: string, senderIsOwner: boolean, senderName: string, content: string, verified?: boolean }} data */
export async function notifyNewMessage(env, data) {
	const vapid = vapidConfig(env);
	if (!vapid) { return; }
	const conversation = await getConversation(env.DB, data.conversationId);
	if (!conversation) { return; }
	const subscriptions = data.senderIsOwner
		? await getPushSubscriptionsByUser(env.DB, String(conversation.visitor_user_id))
		: await getOwnerPushSubscriptions(env.DB);
	await notifyAll(subscriptions, vapid, (endpoint) => { return deletePushSubscription(env.DB, endpoint); }, JSON.stringify({
		// Push carries a preview, not the full stored message. Bound both text
		// fields (including legacy display names), preserving Unicode code points
		// so JSON + UTF-8 + encryption overhead fit the single Web Push record.
		verified: data.verified ?? false,
		senderName: Array.from(data.senderName).slice(0, 100).join(''),
		content: Array.from(data.content).slice(0, 200).join(''),
		url: `${paths.messages}?conversationId=${encodeURIComponent(data.conversationId)}`,
	}));
}

/**
 * Broadcast a push notification to every device subscribed to Jessages when
 * the site owner publishes a new public post.
 * @param {import('../../types.js').Env} env
 * @param {{ postId: string, senderName: string, content: string, mediaKind?: 'image' | 'video' }} data
 */
export async function notifyNewPublicPost(env, data) {
	const vapid = vapidConfig(env);
	if (!vapid) { return; }
	const subscriptions = await getAllFeedPushSubscriptions(env.DB);
	const fallback = data.mediaKind ? `Shared a ${data.mediaKind}` : 'Published a new post';
	const previewText = data.content.trim() || fallback;
	await notifyAll(subscriptions, vapid, (endpoint) => { return deletePushSubscription(env.DB, endpoint); }, JSON.stringify({
		kind: 'post',
		senderName: Array.from(data.senderName).slice(0, 100).join(''),
		content: Array.from(previewText).slice(0, 200).join(''),
		url: `${paths.messages}?post=${encodeURIComponent(data.postId)}`,
	}));
}
