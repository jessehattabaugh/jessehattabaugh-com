/**
 * Default Content-Security-Policy directives.
 * @type {Record<string, readonly string[]>}
 */
export const CSP_DIRECTIVES = {
	'default-src': ["'self'"],
	'base-uri': ["'none'"],
	'object-src': ["'none'"],
	'frame-ancestors': ["'none'"],
	// Authorize the static highlight.js importmap, site-nav speculation rules, and Cloudflare Web Analytics.
	'script-src': [
		"'self'",
		"'inline-speculation-rules'",
		"'sha256-JHQ+pdqx4lgcP0eKDNsKvrndjO1USuOfeuFj9UJ+h2U='",
		"'sha256-z7aAs1FQHRXe2D3omTkfgHpbCtnNG9DCLkR714Vk6r4='",
		'https://static.cloudflareinsights.com',
	],
	'style-src': ["'self'", "'unsafe-inline'"],
	'img-src': ["'self'", 'data:', 'blob:', 'https://tile.openstreetmap.org', 'https://www.gravatar.com/avatar/'],
	'media-src': ["'self'", 'blob:'],
	'frame-src': ["'self'", 'https://www.youtube-nocookie.com'],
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
	'Content-Security-Policy-Report-Only': "require-trusted-types-for 'script'",
	'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
	'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
	'Cross-Origin-Resource-Policy': 'same-origin',
	'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(self)',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'X-Content-Type-Options': 'nosniff',
	'X-Frame-Options': 'DENY',
};
