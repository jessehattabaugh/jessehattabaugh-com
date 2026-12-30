import { timingSafeEqualStrings } from '../crypto/timing-safe.js';
import { claimOwner, getOwner, getOrCreateUserByEmail, getUserById, getUserByEmailAny, normalizeEmail } from '../data/accounts.js';
import { createPasskey, getPasskeyById, getPasskeysByUserId, updatePasskeyCounter, createChallenge, consumeChallenge } from '../data/passkeys.js';
import { getOrCreateConversation } from '../apps/messages/data.js';
import { getEmailVerification, getEmailVerificationByCodeHash, countRecentEmailCodeFailures, recordEmailCodeFailure, completeEmailVerification, hasPendingPasskeyVerification } from '../data/email-verification.js';
import { verifyRegistration, verifyAuthentication, createRegistrationOptions, createAuthenticationOptions } from './webauthn.js';
import { createSession, sessionCookieHeader } from './session.js';
import { EMAIL_CODE_LENGTH, emailCodeHash } from './email-code.js';
import { toBase64url } from '../crypto/encoding.js';
import { sessionUser, emailVerification, validEmail, returnTarget, loginRedirect } from './service.js';
import { notifyNewMessage } from '../apps/messages/notifications.js';
import { authPage, authFragment } from '../templates/auth.js';
import { paths } from '../../shared/routes.js';
import { readForm, readJson } from '../http/request.js';
import { createPageRenderer, json, redirect } from '../http/responses.js';
import { logError } from '../log.js';
/** @import { RouteContext } from '../types.js' */

const MAX_FAILED_CODE_ATTEMPTS = 10;
const CODE_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

/** Hash the client IP so failed-code throttling never persists raw addresses.
 * @param {Request} request */
async function clientAttemptKey(request) {
	const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip));
	return toBase64url(new Uint8Array(digest));
}

/** Combine repeated single-digit `code` inputs or a single pasted code string.
 * @param {FormData | null} form */
function extractSubmittedCode(form) {
	if (!form?.has('code')) { return null; }
	const parts = form.getAll('code').map((value) => { return String(value); });
	const raw = parts.join('');
	const compact = raw.replace(/[\s-]/g, '');
	const digits = parts.length === EMAIL_CODE_LENGTH && parts.every((part) => { return part.length <= 1; })
		? parts
		: Array.from({ length: EMAIL_CODE_LENGTH }, (_, index) => { return compact[index] ?? ''; });
	return { raw, digits };
}

const authResponse = createPageRenderer(authPage, authFragment);

/** @param {Request} request @param {import('../types.js').Env} env @param {URL} url @param {NonNullable<Awaited<ReturnType<typeof sessionUser>>>} user @param {import('../templates/auth.js').AuthData} [extra] @param {number} [status] */
async function renderAccountPage(request, env, url, user, extra = {}, status = 200) {
	const checkEmail = request.method === 'GET' && url.searchParams.has('checkEmail');
	const canSetup = !checkEmail && !!env.OWNER_SETUP_TOKEN && user.email_verified === 1 && !user.is_owner && !await getOwner(env.DB);
	return authResponse(request, { user, screen: 'profile', canSetup, returnTo: returnTarget(url.searchParams.get('returnTo')),
		step: checkEmail ? 'check-email' : undefined, notice: checkEmail ? 'Check your email to confirm your request.' : undefined,
		...extra, values: { email: user.email ?? '', ...extra.values } }, status);
}

/** @param {Request} request @param {import('../types.js').Env} env @param {URL} url @param {boolean} registration */
async function completePasskey(request, env, url, registration) {
	const rawBody = await readJson(request);
	if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
		return json({ error: 'Invalid credential payload.' }, 400);
	}
	const body = /** @type {Record<string, unknown>} */ (rawBody);
	const stored = await consumeChallenge(env.DB, String(body.challengeId ?? ''));
	const validType = registration
		? stored?.type === 'register' || stored?.type === 'register-signup' || stored?.type === 'register-link'
		: stored?.type === 'login';
	if (!stored || stored.expires_at < Date.now() || !validType) {
		return json({ error: 'The credential request expired. Please try again.' }, 422);
	}
	const { hostname: rpId, origin } = url;
	if (registration && (stored.type === 'register-signup' || stored.type === 'register-link')) {
		let info;
		try {
			info = await verifyRegistration({ credential: body.credential, expectedChallenge: stored.challenge, expectedOrigin: origin, expectedRPID: rpId });
		} catch (error) {
			logError(error, { component: 'auth', operation: 'verifyRegistration', type: stored.type });
			return json({ error: 'The passkey could not be verified.' }, 422);
		}
		const payload = JSON.parse(stored.payload ?? '{}');
		const returnTo = returnTarget(payload.returnTo ?? body.returnTo);
		const checkEmailUrl = `${paths.login}?checkEmail=1&returnTo=${encodeURIComponent(returnTo)}`;
		const passkeyData = { id: info.credentialId, publicKey: info.publicKey, counter: info.counter, transports: info.transports, backedUp: info.backedUp };
		if (stored.type === 'register-signup') {
			const email = normalizeEmail(String(payload.email ?? ''));
			const displayName = String(payload.displayName ?? '').trim();
			if (!displayName || !validEmail(email)) {
				return json({ error: 'The credential request is invalid. Please try again.' }, 422);
			}
			const user = await getOrCreateUserByEmail(env.DB, { displayName, email });
			await emailVerification(env, request, { userId: user.id, email: user.email ?? email, returnTo, purpose: 'passkey-link', passkey: passkeyData });
			return json({ location: checkEmailUrl }, 200);
		}
		const user = stored.user_id ? await getUserById(env.DB, stored.user_id) : null;
		const email = normalizeEmail(String(payload.email ?? ''));
		if (!user || user.email !== email) {
			return json({ error: 'The account could not be found.' }, 422);
		}
		await emailVerification(env, request, { userId: user.id, email, returnTo, purpose: 'passkey-link', passkey: passkeyData });
		return json({ location: checkEmailUrl }, 200);
	}
	let authenticatedUser;
	if (registration) {
		const user = await sessionUser(request, env);
		if (!user || user.id !== stored.user_id) { return redirect(paths.login, {}, 302); }
		let info;
		try {
			info = await verifyRegistration({ credential: body.credential, expectedChallenge: stored.challenge, expectedOrigin: origin, expectedRPID: rpId });
		} catch (error) {
			logError(error, { component: 'auth', operation: 'verifyRegistration', type: stored.type });
			return json({ error: 'The passkey could not be verified.' }, 422);
		}
		await createPasskey(env.DB, { id: info.credentialId, userId: user.id, publicKey: info.publicKey, counter: info.counter, transports: info.transports, backedUp: info.backedUp });
		authenticatedUser = user;
	} else {
		const credentialId = body.credential && typeof body.credential === 'object' && 'id' in body.credential ? String(body.credential.id ?? '') : '';
		const passkey = await getPasskeyById(env.DB, credentialId);
		if (!passkey) {
			const pending = await hasPendingPasskeyVerification(env.DB, credentialId);
			return json({ error: 'That passkey is no longer recognized. Try another passkey or sign in with email.' }, pending ? 422 : 404);
		}
		let info;
		try {
			info = await verifyAuthentication({ credential: body.credential, expectedChallenge: stored.challenge, expectedOrigin: origin, expectedRPID: rpId, storedPublicKey: passkey.public_key, storedCounter: passkey.counter });
		} catch (error) {
			logError(error, { component: 'auth', operation: 'verifyAuthentication' });
			return json({ error: 'The passkey could not be verified.' }, 422);
		}
		await updatePasskeyCounter(env.DB, { id: passkey.id, counter: info.newCounter, backedUp: info.backedUp });
		authenticatedUser = await getUserById(env.DB, passkey.user_id);
	}
	if (!authenticatedUser) {
		return json({ error: 'The account could not be found.' }, 422);
	}
	if (!registration && authenticatedUser.email && authenticatedUser.email_verified !== 1) {
		return json({ error: 'Verify your email address before signing in with a passkey.' }, 422);
	}
	if (!authenticatedUser.is_owner) { await getOrCreateConversation(env.DB, authenticatedUser.id); }
	if (!env.SESSION_SECRET) { throw new Error('SESSION_SECRET is not configured'); }
	return json({ location: returnTarget(body.returnTo) }, 200, { 'Set-Cookie': sessionCookieHeader(await createSession(env.SESSION_SECRET, authenticatedUser.id)) });
}

/** Per-route handlers for authentication, account settings, and WebAuthn ceremonies. */
export const authHandlers = {
	/** @param {RouteContext} context */
	async login({ request, env, url }) {
		if (request.method === 'GET') {
			const [returnTo, user] = [returnTarget(url.searchParams.get('returnTo')), await sessionUser(request, env)];
			if (url.searchParams.has('checkEmail')) {
				return authResponse(request, { user, returnTo, screen: 'login', step: 'check-email', notice: 'Check your email for a one-time code.' });
			}
			if (url.searchParams.get('mode') === 'passkey') {
				return authResponse(request, { user, returnTo, screen: 'login', step: 'passkey-email' });
			}
			return authResponse(request, { user, returnTo, screen: 'login', step: 'email' });
		}
		const form = await readForm(request);
		const returnTo = returnTarget(form.get('returnTo'));
		const mode = String(form.get('mode') ?? '');
		const email = normalizeEmail(String(form.get('email') ?? ''));
		if (mode === 'passkey') {
			if (!validEmail(email)) {
				return authResponse(request, { user: await sessionUser(request, env), screen: 'login', step: 'passkey-email', returnTo, error: 'Enter a valid email address.', values: { email } }, 422);
			}
			const existing = await getUserByEmailAny(env.DB, email);
			return authResponse(request, { user: await sessionUser(request, env), screen: 'login', step: existing ? 'passkey-register-existing' : 'passkey-register-new', returnTo, values: { email } });
		}
		if (!validEmail(email)) {
			return authResponse(request, { user: await sessionUser(request, env), screen: 'login', step: 'email', returnTo, error: 'Enter a valid email address.', values: { email } }, 422);
		}
		const existing = await getUserByEmailAny(env.DB, email);
		if (existing) {
			await emailVerification(env, request, { userId: existing.id, email: existing.email ?? email, returnTo, purpose: 'login' });
			return redirect(`${paths.login}?checkEmail=1&returnTo=${encodeURIComponent(returnTo)}`);
		}
		if (!form.has('name')) {
			return authResponse(request, { user: await sessionUser(request, env), screen: 'login', step: 'email-name', returnTo, values: { email } });
		}
		const name = String(form.get('name') ?? '').trim();
		if (!name || name.length > 100) {
			return authResponse(request, { user: await sessionUser(request, env), screen: 'login', step: 'email-name', returnTo, error: 'Enter your name (up to 100 characters).', values: { email, name } }, 422);
		}
		const user = await getOrCreateUserByEmail(env.DB, { displayName: name, email });
		await emailVerification(env, request, { userId: user.id, email, returnTo, purpose: 'login' });
		return redirect(`${paths.login}?checkEmail=1&returnTo=${encodeURIComponent(returnTo)}`);
	},
	/** GET displays a confirmation form; only POST consumes the token so mail-scanner prefetches cannot burn links.
	 * @param {RouteContext} context */
	async verify({ request, env, ctx, url }) {
		const form = request.method === 'POST' ? await readForm(request) : null;
		const submittedCode = extractSubmittedCode(form);
		const linkToken = form ? String(form.get('token') ?? '') : url.searchParams.get('token');
		let clientKey = '';
		/** @type {import('../data/email-verification.js').EmailVerification | null} */
		let verification;
		if (submittedCode !== null) {
			clientKey = await clientAttemptKey(request);
			if (await countRecentEmailCodeFailures(env.DB, clientKey, CODE_ATTEMPT_WINDOW_MS) >= MAX_FAILED_CODE_ATTEMPTS) {
				return authResponse(request, {
					user: await sessionUser(request, env), screen: 'login', step: 'check-email', returnTo: returnTarget(form?.get('returnTo')),
					error: 'Too many incorrect codes. Wait a few minutes, request a new code, or use the link in your email.',
					values: { codeDigits: submittedCode.digits },
				}, 429);
			}
			const codeHash = await emailCodeHash(submittedCode.raw);
			verification = codeHash ? await getEmailVerificationByCodeHash(env.DB, codeHash) : null;
		} else {
			verification = linkToken ? await getEmailVerification(env.DB, linkToken) : null;
		}
		/** @param {string} linkError */
		const invalid = async (linkError) => {
			const user = await sessionUser(request, env);
			if (submittedCode !== null) {
				await recordEmailCodeFailure(env.DB, clientKey, CODE_ATTEMPT_WINDOW_MS);
				return authResponse(request, {
					user, screen: 'login', step: 'check-email', returnTo: returnTarget(form?.get('returnTo')),
					error: 'That code is invalid, expired or already used. Check the code or request a new one.',
					values: { codeDigits: submittedCode.digits },
				}, 422);
			}
			return authResponse(request, { user, screen: 'verify', error: linkError }, 400);
		};
		if (!verification || verification.expires_at < Date.now() || verification.consumed_at) {
			return invalid('That verification link has expired or is invalid.');
		}
		// Entering a code to sign in must never silently authorize an account change.
		if (request.method === 'GET' || (submittedCode !== null && verification.purpose !== 'login')) {
			return authResponse(request, { user: await sessionUser(request, env), screen: 'verify', token: verification.id, purpose: verification.purpose });
		}
		if (!env.SESSION_SECRET) { throw new Error('Session signing is not configured'); }
		const user = await getUserById(env.DB, verification.user_id);
		if (!user || (verification.purpose !== 'profile' && user.email !== verification.email)) {
			return invalid('That verification link is no longer valid.');
		}
		if (verification.purpose === 'profile') {
			const existing = await getUserByEmailAny(env.DB, verification.email);
			if (existing && existing.id !== user.id) {
				return authResponse(request, { user: await sessionUser(request, env), screen: 'verify', error: 'That email belongs to another account.' }, 409);
			}
		}
		let content = null;
		if (verification.purpose === 'guest-message') {
			const payload = JSON.parse(verification.payload ?? '{}');
			content = payload.message ? String(payload.message).trim() : null;
			if (content !== null && (!content || content.length > 10000)) { throw new Error('Invalid held message'); }
		}
		// Prepare the cookie before committing so signing failures cannot burn proof.
		const cookie = sessionCookieHeader(await createSession(env.SESSION_SECRET, user.id));
		const completed = await completeEmailVerification(env.DB, verification, content);
		if (!completed) {
			return invalid('That verification link has already been used or is no longer valid.');
		}
		if (completed.content && completed.conversationId) {
			// Push is best effort after commit; run off the critical path so external
			// push-service latency or failures never delay the sender's session redirect.
			ctx.waitUntil(
				notifyNewMessage(env, { conversationId: completed.conversationId, senderIsOwner: !!user.is_owner, senderName: user.display_name, content: completed.content, verified: true })
					.catch((error) => { logError(error, { component: 'auth', operation: 'messageNotification' }); }),
			);
		}
		const destination = verification.purpose === 'guest-message' ? paths.messages : returnTarget(JSON.parse(verification.payload ?? '{}').returnTo);
		return redirect(destination + (completed.content ? '?verified=1' : ''), { 'Set-Cookie': cookie });
	},
	/** @param {RouteContext} context */
	async logout({ request }) {
		const form = await readForm(request);
		return redirect(returnTarget(form.get('returnTo')), {
			'Set-Cookie': sessionCookieHeader('', true),
			'Clear-Site-Data': '"cookies", "storage", "cache"',
		});
	},
	/** @param {RouteContext} context */
	async setup({ request, env, url }) {
		const user = await sessionUser(request, env);
		if (!user) { return loginRedirect(); }
		if (user.email_verified !== 1) {
			return renderAccountPage(request, env, url, user, { error: 'Verify your email address before claiming site ownership.' }, 403);
		}
		const form = await readForm(request);
		const returnTo = returnTarget(form.get('returnTo'));
		const token = String(form.get('setupToken') ?? '');
		if (!env.OWNER_SETUP_TOKEN || !(await timingSafeEqualStrings(token, env.OWNER_SETUP_TOKEN))) {
			return renderAccountPage(request, env, url, user, { returnTo, error: 'The owner setup token is invalid.', values: { setupToken: token } }, 422);
		}
		if (!(await claimOwner(env.DB, user.id))) {
			return renderAccountPage(request, env, url, user, { returnTo, error: 'A site owner has already been configured.' }, 409);
		}
		return redirect(paths.messages);
	},
	/** @param {RouteContext} context */
	async profile({ request, env, url }) {
		const user = await sessionUser(request, env);
		if (!user) { return loginRedirect(url.searchParams.get('returnTo') ?? undefined); }
		if (request.method === 'GET') { return renderAccountPage(request, env, url, user); }
		const form = await readForm(request);
		const returnTo = returnTarget(form.get('returnTo'));
		const email = normalizeEmail(String(form.get('email') ?? ''));
		if (!validEmail(email)) { return renderAccountPage(request, env, url, user, { returnTo, error: 'Enter a valid recovery email address.', values: { email } }, 422); }
		const existing = await getUserByEmailAny(env.DB, email);
		if (existing && existing.id !== user.id) { return renderAccountPage(request, env, url, user, { returnTo, error: 'That email belongs to another account.', values: { email } }, 409); }
		await emailVerification(env, request, { userId: user.id, email, returnTo, purpose: 'profile' });
		return redirect(`${paths.profile}?checkEmail=1&returnTo=${encodeURIComponent(returnTo)}`);
	},
	// WebAuthn exchanges return protocol JSON; email sign-in remains the no-JS baseline.
	/** @param {RouteContext} context */
	async registerBegin({ request, env, url }) {
		const form = await readForm(request);
		const returnTo = returnTarget(form.get('returnTo'));
		if (form.has('email')) {
			const email = normalizeEmail(String(form.get('email') ?? ''));
			if (!validEmail(email)) { return json({ error: 'Enter a valid email address.' }, 422); }
			const existing = await getUserByEmailAny(env.DB, email);
			if (existing) {
				const passkeys = await getPasskeysByUserId(env.DB, existing.id);
				const excludeCredentials = passkeys.map((row) => {
					/** @type {string[]} */
					let transports = [];
					try { transports = JSON.parse(row.transports || '[]'); } catch { /* ignore malformed transports */ }
					return { id: row.id, transports };
				});
				const { challenge, options } = createRegistrationOptions({ rpName: 'Jesse Hattabaugh', rpId: url.hostname, userId: existing.id, displayName: existing.display_name, excludeCredentials });
				const challengeId = crypto.randomUUID();
				await createChallenge(env.DB, { id: challengeId, challenge, userId: existing.id, type: 'register-link', payload: JSON.stringify({ email: existing.email ?? email, returnTo }) });
				return json({ challengeId, options, returnTo });
			}
			const name = String(form.get('name') ?? '').trim();
			if (!name || name.length > 100) { return json({ error: 'Enter your name (up to 100 characters).' }, 422); }
			const userId = crypto.randomUUID();
			const { challenge, options } = createRegistrationOptions({ rpName: 'Jesse Hattabaugh', rpId: url.hostname, userId, displayName: name });
			const challengeId = crypto.randomUUID();
			await createChallenge(env.DB, { id: challengeId, challenge, userId: null, type: 'register-signup', payload: JSON.stringify({ userId, email, displayName: name, returnTo }) });
			return json({ challengeId, options, returnTo });
		}
		const user = await sessionUser(request, env);
		if (!user) { return redirect(paths.login, {}, 302); }
		if (user.email && user.email_verified !== 1) {
			return json({ error: 'Verify your email address before adding a passkey.' }, 403);
		}
		const passkeys = await getPasskeysByUserId(env.DB, user.id);
		const excludeCredentials = passkeys.map((row) => {
			/** @type {string[]} */
			let transports = [];
			try { transports = JSON.parse(row.transports || '[]'); } catch { /* ignore malformed transports */ }
			return { id: row.id, transports };
		});
		const { challenge, options } = createRegistrationOptions({ rpName: 'Jesse Hattabaugh', rpId: url.hostname, userId: user.id, displayName: user.display_name, excludeCredentials });
		const challengeId = crypto.randomUUID();
		await createChallenge(env.DB, { id: challengeId, challenge, userId: user.id, type: 'register' });
		return json({ challengeId, options, returnTo });
	},
	/** @param {RouteContext} context */
	async loginBegin({ request, env, url }) {
		const returnTo = returnTarget((await readForm(request)).get('returnTo'));
		const { challenge, options } = createAuthenticationOptions({ rpId: url.hostname });
		const challengeId = crypto.randomUUID();
		await createChallenge(env.DB, { id: challengeId, challenge, type: 'login' });
		return json({ challengeId, options, returnTo });
	},
	/** @param {RouteContext} context */
	registerComplete({ request, env, url }) {
		return completePasskey(request, env, url, true);
	},
	/** @param {RouteContext} context */
	loginComplete({ request, env, url }) {
		return completePasskey(request, env, url, false);
	},
};
