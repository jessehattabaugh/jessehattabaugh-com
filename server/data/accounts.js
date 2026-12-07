/** @import { D1Database } from '@cloudflare/workers-types' */

/** @typedef {{ id: string, display_name: string, is_owner: number, email: string | null, email_verified: number, created_at: string }} User */

/**
 * @param {D1Database} db
 * @param {{ id: string, displayName: string, isOwner?: boolean, email?: string | null }} opts
 */
export async function createUser(db, { id, displayName, isOwner = false, email = null }) {
	await db
		.prepare('INSERT INTO users (id, display_name, is_owner, email) VALUES (?, ?, ?, ?)')
		.bind(id, displayName, isOwner ? 1 : 0, email)
		.run();
}

/**
 * @param {D1Database} db
 * @param {string} id
 * @returns {Promise<User | null>}
 */
export function getUserById(db, id) {
	return db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
}

/**
 * Normalize an email address (trim + lowercase) for storage and comparison.
 * @param {string} email
 * @returns {string}
 */
export function normalizeEmail(email) {
	return email.trim().toLowerCase();
}

/**
 * Look up any user with this email, including unverified rows.
 * @param {D1Database} db
 * @param {string} email
 * @returns {Promise<User | null>}
 */
export function getUserByEmailAny(db, email) {
	return db
		.prepare('SELECT * FROM users WHERE email = ? LIMIT 1')
		.bind(normalizeEmail(email))
		.first();
}

/**
 * Atomically return the existing user for this email or create an unverified account.
 * Matches the partial unique index idx_users_email(email) WHERE email IS NOT NULL.
 * @param {D1Database} db
 * @param {{ displayName: string, email: string }} opts
 * @returns {Promise<User>}
 */
export async function getOrCreateUserByEmail(db, { displayName, email }) {
	const normalized = normalizeEmail(email);
	const row = await db
		.prepare(
			`INSERT INTO users (id, display_name, is_owner, email) VALUES (?, ?, 0, ?)
			 ON CONFLICT(email) WHERE email IS NOT NULL DO UPDATE SET email = excluded.email
			 RETURNING id, display_name, is_owner, email, email_verified, created_at`,
		)
		.bind(crypto.randomUUID(), displayName, normalized)
		.first();
	if (!row) {
		throw new Error('Failed to get or create account');
	}
	return /** @type {User} */ (row);
}

/**
 * Mark a user's email as verified.
 * @param {D1Database} db
 * @param {string} id
 */
export function markEmailVerified(db, id) {
	return db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').bind(id).run();
}

/** @param {D1Database} db @returns {Promise<{ id: string, display_name: string } | null>} */
export function getOwner(db) {
	return db.prepare('SELECT id, display_name FROM users WHERE is_owner = 1 LIMIT 1').first();
}

/** Claim once, atomically; parallel setup requests cannot create two owners. */
/** @param {D1Database} db @param {string} id */
export async function claimOwner(db, id) {
	const result = await db.prepare('UPDATE users SET is_owner = 1 WHERE id = ? AND email_verified = 1 AND NOT EXISTS (SELECT 1 FROM users WHERE is_owner = 1)')
		.bind(id).run();
	return result.meta.changes === 1;
}
