import { getUserById, normalizeEmail } from '../data/accounts.js';
import { createEmailVerification, deleteEmailVerification } from '../data/email-verification.js';
import { getSessionUser } from './session.js';
import { createEmailCode, createEmailToken, emailCodeHash } from './email-code.js';
import { paths } from '../../shared/routes.js';
import { html } from '../../shared/html.js';
import { ServiceError } from '../http/request.js';
import { redirect } from '../http/responses.js';

/** Only server-known app destinations can receive a successful sign-in.
 * @param {unknown} value
 */
export function returnTarget(value) {
	return [paths.home, paths.messages, paths.rainbow, paths.lightsfinder, paths.crunch, paths.analytics].find((path) => { return path === value; }) ?? paths.messages;
}

/** Redirect unauthenticated protected requests to `/login` with a validated return destination.
 * @param {string} [returnTo] */
export function loginRedirect(returnTo) {
	if (!returnTo) { return redirect(paths.login, {}, 302); }
	return redirect(`${paths.login}?returnTo=${encodeURIComponent(returnTarget(returnTo))}`, {}, 302);
}

/** @typedef {import('../data/accounts.js').User & { avatar?: string }} SessionUser */

/** Compute a Gravatar URL from an account email address without exposing the raw email.
 * @param {string} email */
async function avatarUrl(email) {
	const encoded = new TextEncoder().encode(normalizeEmail(email));
	const digest = await crypto.subtle.digest('SHA-256', encoded);
	const hash = Array.from(new Uint8Array(digest), (byte) => { return byte.toString(16).padStart(2, '0'); }).join('');
	return `https://www.gravatar.com/avatar/${hash}?s=80&d=mp`;
}

/** @param {Request} request @param {import('../types.js').Env} env @returns {Promise<SessionUser | null>} */
export async function sessionUser(request, env) {
	const id = await getSessionUser(request, env.SESSION_SECRET);
	const user = id ? await getUserById(env.DB, id) : null;
	// This release's host-only cookie is issued only after email or passkey proof.
	// Legacy passkey accounts can enroll a recovery email after signing in.
	return user?.email ? { ...user, avatar: await avatarUrl(user.email) } : user;
}


/** @param {string} email */
export function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254; }

/** Atomically reserve a unique active 6-digit code and verification token, retrying on conflicts.
 * @param {import('@cloudflare/workers-types').D1Database} db
 * @param {{ userId: string, email: string, purpose: string, payload?: string | null }} data
 * @param {{ generateCode?: () => string, attemptsLeft?: number }} [options]
 * @returns {Promise<{ token: string, code: string }>} */
export async function reserveEmailVerification(db, data, { generateCode = createEmailCode, attemptsLeft = 5 } = {}) {
	const token = createEmailToken();
	const code = generateCode();
	const codeHash = await emailCodeHash(code);
	if (!codeHash) { throw new Error('Invalid generated email code'); }
	const reserved = await createEmailVerification(db, {
		id: token, codeHash, userId: data.userId, email: data.email, purpose: data.purpose, payload: data.payload,
	});
	if (reserved) {
		return { token, code };
	}
	if (attemptsLeft <= 1) {
		throw new Error('Could not reserve unique email code');
	}
	return reserveEmailVerification(db, data, { generateCode, attemptsLeft: attemptsLeft - 1 });
}

/**
 * Delivery failures are failures, never a misleading "check your inbox" success.
 * No raw binding errors are shown to the user; the outer Worker renders 500.
 * @param {import('../types.js').Env} env
 * @param {Request} request
 * @param {{ userId: string, email: string, purpose: 'login' | 'profile' | 'passkey-link', returnTo?: string, passkey?: { id: string, publicKey: string, counter: number, transports: string[], backedUp: boolean } }} data
 */
export async function emailVerification(env, request, data) {
	const skipDelivery = Boolean(env.PREVIEW_BRANCH && normalizeEmail(data.email).endsWith('.invalid'));
	if (!skipDelivery && !env.EMAIL) { throw new ServiceError('EMAIL_BINDING_MISSING'); }
	if (!skipDelivery && !env.EMAIL_FROM) { throw new ServiceError('EMAIL_SENDER_MISSING'); }
	if (!env.SESSION_SECRET) { throw new ServiceError('SESSION_SECRET_MISSING'); }
	const payload = data.passkey
		? { returnTo: returnTarget(data.returnTo), passkey: data.passkey }
		: { returnTo: returnTarget(data.returnTo) };
	const { token, code } = await reserveEmailVerification(env.DB, {
		userId: data.userId, email: data.email, purpose: data.purpose,
		payload: JSON.stringify(payload),
	});
	if (skipDelivery) { return; }
	if (!env.EMAIL) { throw new ServiceError('EMAIL_BINDING_MISSING'); }
	if (!env.EMAIL_FROM) { throw new ServiceError('EMAIL_SENDER_MISSING'); }
	const link = new URL(paths.verify, request.url);
	link.searchParams.set('token', token);
	const action = {
		login: 'Sign in',
		'passkey-link': 'Add a passkey',
		profile: 'Change your recovery email',
	}[data.purpose];
	const subject = `${action} on ${link.host}`;
	const instructions = `Enter or paste this 6-digit code in the app or browser where you want to sign in. Only enter it on ${link.host}.`;
	const alternative = 'You can also use the link below. You’ll sign in where the link opens.';
	const warning = 'Use the code or the link once within 15 minutes. Never share either one. If you didn’t request this, ignore this email.';
	try {
		await env.EMAIL.send({
			to: data.email, from: env.EMAIL_FROM,
			subject,
			text: [subject, instructions, code, warning, alternative, link.href].join('\n\n'),
			html: html`<p>${subject}</p><p>${instructions}</p>
				<p><strong style="font: bold 1.5em monospace; letter-spacing: 0.25em">${code}</strong></p>
				<p>${warning}</p><p>${alternative}</p>
				<p><a href="${link.href}" style="overflow-wrap:anywhere">${link.href}</a></p>`.value,
		});
	} catch (error) {
		await deleteEmailVerification(env.DB, token);
		const errorCode = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
		const known = ['E_SENDER_NOT_VERIFIED', 'E_SENDER_DOMAIN_NOT_AVAILABLE', 'E_RECIPIENT_NOT_ALLOWED', 'E_RECIPIENT_SUPPRESSED', 'E_VALIDATION_ERROR', 'E_FIELD_MISSING', 'E_UNVERIFIED_SENDER', 'E_INVALID_EMAIL', 'E_INVALID_ARGUMENT', 'E_DELIVERY_FAILED', 'E_RATE_LIMIT_EXCEEDED', 'E_DAILY_LIMIT_EXCEEDED', 'E_INTERNAL_SERVER_ERROR', 'E_UNAUTHORIZED', 'E_NOT_AUTHORIZED'];
		throw new ServiceError(known.includes(errorCode) ? errorCode : 'EMAIL_DELIVERY_FAILED', error);
	}
}

