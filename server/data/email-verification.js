/** @import { D1Database } from '@cloudflare/workers-types' */
import { normalizeEmail } from './accounts.js';

/** Email proof and held-message approval share one transaction; keep that atomic boundary intact. */

/**
 * @typedef {{ id: string, user_id: string, email: string, purpose: string, payload: string | null, expires_at: number, consumed_at: number | null }} EmailVerification
 */

/** Remove stale verification records to keep the table small. @param {D1Database} db */
export function cleanExpiredEmailVerifications(db) {
	return db.prepare('DELETE FROM email_verifications WHERE expires_at < ?').bind(Date.now()).run();
}

/**
 * @param {D1Database} db
 * @param {{ id: string, userId: string, email: string, purpose: string, payload?: string | null, ttlMs?: number }} opts
 */
export async function createEmailVerification(
	db,
	{ id, userId, email, purpose = 'register', payload = null, ttlMs = 15 * 60 * 1000 },
) {
	// Opportunistic maintenance runs on every email request, including previews
	// without scheduled triggers. Valid and retryable proofs remain untouched.
	const now = Date.now();
	await db.batch([
		db.prepare('DELETE FROM email_verifications WHERE expires_at < ?').bind(now),
		db.prepare('INSERT INTO email_verifications (id, user_id, email, purpose, payload, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
			.bind(id, userId, normalizeEmail(email), purpose, payload, now + ttlMs),
	]);
}

/**
 * Does not consume the token; GET verification renders a confirmation form so mail scanners cannot burn single-use links.
 * @param {D1Database} db
 * @param {string} id
 * @returns {Promise<EmailVerification | null>}
 */
export function getEmailVerification(db, id) {
	return db
		.prepare(
			'SELECT id, user_id, email, purpose, payload, expires_at, consumed_at FROM email_verifications WHERE id = ?',
		)
		.bind(id)
		.first();
}

/**
 * Intentionally spans identity and messages tables in one atomic D1 batch so
 * email proof, account verification, and held-message approval commit or roll
 * back together (decoupling requires transactional design and replay/error tests).
 * Every write checks the same pending token so competing POSTs become no-ops
 * while failures keep the original link retryable.
 * @param {D1Database} db
 * @param {EmailVerification} verification
 * @param {string | null} content Legacy, pre-migration held message.
 */
export async function completeEmailVerification(db, verification, content = null) {
	const now = Date.now();
	const pending = `EXISTS (SELECT 1 FROM email_verifications v WHERE v.id = ? AND v.consumed_at IS NULL AND v.expires_at >= ?
		AND (v.purpose = 'profile' OR v.email = (SELECT email FROM users WHERE id = v.user_id)))`;
	const statements = [
		db.prepare(`UPDATE users SET email = CASE WHEN ? = 'profile' THEN ? ELSE email END, email_verified = 1 WHERE id = ? AND ${pending}`)
			.bind(verification.purpose, verification.email, verification.user_id, verification.id, now),
		db.prepare(`INSERT INTO conversations (id, visitor_user_id) SELECT ?, id FROM users WHERE id = ? AND (is_owner = 0 OR ? IS NOT NULL) AND ${pending} ON CONFLICT(visitor_user_id) DO NOTHING`)
			.bind(crypto.randomUUID(), verification.user_id, content, verification.id, now),
	];
	let legacyMessageIndex = -1;
	if (content !== null) {
		legacyMessageIndex = statements.length;
		statements.push(db.prepare(`INSERT INTO messages (id, conversation_id, sender_user_id, content, verified_at)
			SELECT ?, id, visitor_user_id, ?, datetime('now') FROM conversations WHERE visitor_user_id = ? AND ${pending} RETURNING conversation_id`)
			.bind(crypto.randomUUID(), content, verification.user_id, verification.id, now));
	}
	const payload = JSON.parse(verification.payload ?? '{}');
	if (verification.purpose === 'passkey-link' && payload?.passkey && typeof payload.passkey === 'object') {
		const { id, publicKey, counter = 0, transports = [], backedUp = false } = payload.passkey;
		statements.push(db.prepare(`INSERT INTO passkeys (id, user_id, public_key, counter, transports, backed_up)
			SELECT ?, ?, ?, ?, ?, ? WHERE ${pending} ON CONFLICT(id) DO NOTHING`)
			.bind(
				String(id),
				verification.user_id,
				String(publicKey),
				Number(counter),
				JSON.stringify(Array.isArray(transports) ? transports : []),
				backedUp ? 1 : 0,
				verification.id,
				now,
			));
	}
	// Only this submission's token can approve it, even when the account was
	// already verified. An unrelated sign-in must never approve spoofed messages.
	const messageIndex = statements.length;
	statements.push(db.prepare(`UPDATE messages SET verified_at = datetime('now')
		WHERE (verification_id = ? OR verification_id IS NULL) AND sender_user_id = ? AND verified_at IS NULL AND ${pending}
		RETURNING conversation_id, content`)
		.bind(verification.id, verification.user_id, verification.id, now));
	statements.push(db.prepare(`UPDATE email_verifications SET consumed_at = ? WHERE id = ? AND ${pending} RETURNING id`)
		.bind(now, verification.id, verification.id, now));
	const results = await db.batch(statements);
	if (!results.at(-1)?.results.length) { return null; }
	const message = /** @type {{conversation_id: string, content?: string} | undefined} */ (results[messageIndex].results[0] ?? (legacyMessageIndex < 0 ? undefined : results[legacyMessageIndex].results[0]));
	return { conversationId: message?.conversation_id ?? null, content: message?.content ?? content };
}

/**
 * Returns whether a passkey credential is still awaiting email confirmation so
 * login can return 422 instead of 404 (avoiding `signalUnknownCredential` pruning).
 * @param {D1Database} db
 * @param {string} credentialId
 * @returns {Promise<boolean>}
 */
export async function hasPendingPasskeyVerification(db, credentialId) {
	if (!credentialId) { return false; }
	const row = await db
		.prepare(
			"SELECT 1 AS found FROM email_verifications WHERE purpose = 'passkey-link' AND consumed_at IS NULL AND expires_at >= ? AND json_extract(payload, '$.passkey.id') = ? LIMIT 1",
		)
		.bind(Date.now(), credentialId)
		.first();
	return Boolean(row);
}

/**
 * @param {D1Database} db
 * @param {string} id
 */
export function deleteEmailVerification(db, id) {
	return db.prepare('DELETE FROM email_verifications WHERE id = ?').bind(id).run();
}
