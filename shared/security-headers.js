/**
 * Default Content-Security-Policy directives.
 * @type {Record<string, readonly string[]>}
 */
export const CSP_DIRECTIVES = {
	'default-src': ["'self'"],
	'base-uri': ["'self'"],
	'object-src': ["'none'"],
	'frame-ancestors': ["'none'"],
	// Cloudflare injects the Web Analytics script and reports to the same origin.
	'script-src': ["'self'", "'unsafe-inline'", 'https://static.cloudflareinsights.com'],
	'style-src': ["'self'", "'unsafe-inline'"],
	'img-src': ["'self'", 'data:', 'https://tile.openstreetmap.org'],
	'connect-src': ["'self'", 'https://api.open-meteo.com'],
	'form-action': ["'self'"],
};

/**
 * Build a Content-Security-Policy header value by extending the base directives.
 * @param {Record<string, readonly string[]>} [overrides] Extra sources appended to each directive.
 * @returns {string}
 */
export function buildCsp(overrides = {}) {
	return Object.entries(CSP_DIRECTIVES)
		.map(([directive, sources]) => {
			const extra = overrides[directive] ?? [];
			return `${directive} ${[...sources, ...extra].join(' ')}`;
		})
		.join('; ');
}

export const SECURITY_HEADERS = {
	'Content-Security-Policy': buildCsp(),
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'X-Content-Type-Options': 'nosniff',
	'X-Frame-Options': 'DENY',
};
