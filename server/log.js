/** Structured JSON logging helpers for Cloudflare Workers Observability. */

/**
 * Emit a structured JSON error log entry.
 * @param {unknown} error
 * @param {Record<string, unknown>} [fields]
 */
export function logError(error, fields = {}) {
	console.error(JSON.stringify({
		level: 'error',
		message: error instanceof Error ? error.message : String(error),
		name: error instanceof Error ? error.name : undefined,
		...fields,
	}));
}

/**
 * Emit a structured JSON warning log entry.
 * @param {string} message
 * @param {Record<string, unknown>} [fields]
 */
export function logWarn(message, fields = {}) {
	console.warn(JSON.stringify({
		level: 'warn',
		message,
		...fields,
	}));
}
