import { html, Raw } from '../html.js';
import { siteAccount } from './account.js';
import { paths, navigationRoutes } from '../routes.js';
import { webCounter } from './web-counter.js';

const speculationRules = new Raw(
	JSON.stringify({
		tag: 'site-nav',
		prerender: [
			{
				where: {
					and: [
						{ 'href_matches': '/*' },
						{
							not: {
								'href_matches': [
									paths.login,
									paths.verify,
									`${paths.verify}/*`,
									paths.logout,
									`${paths.logout}/*`,
									paths.profile,
									'/auth/*',
									'/admin',
									'/admin/*',
									paths.contact,
									'/apps/*/push',
									'/apps/*/setup',
									'/apps/*/visibility',
									'/apps/*/media',
									'/apps/*/feed.xml',
									'/*\\?(.+)',
									'/*.js',
									'/*.css',
									'/*.json',
									'/*.md',
									'/*.svg',
									'/*.png',
									'/*.webmanifest',
									'/*/LICENSE',
								],
							},
						},
						{ not: { 'selector_matches': '[download], [data-target]' } },
					],
				},
				eagerness: 'moderate',
			},
		],
	}),
);

export function appInstall() {
	return html`<app-install><install><noscript><a href="#install">Install app</a></noscript><button type="button" class="btn btn--outline" data-install hidden>Install app</button></install></app-install>`;
}

function installInstructions() {
	return html`<p id="install" tabindex="-1">
		Use the Install app button if available, or look for Install in your browser’s menu.
		On iPhone or iPad, open this page in Safari and choose Share, then Add to Home Screen.
		<a href="#main">Continue to app</a>
	</p>`;
}

/**
 * @param {object} opts
 * @param {string} opts.title
 * @param {Raw | string} opts.body
 * @param {string} [opts.description]
 * @param {string} [opts.path]
 * @param {boolean} [opts.viewTransitions]
 * @param {Raw} [opts.head]
 * @param {Raw} [opts.scripts]
 * @param {string} [opts.app] App identity; omitting it selects the site layout.
 * @param {string} [opts.appScope] Canonical app root when rendering a nested app page.
 * @param {boolean} [opts.sidebarControls] The app renders account and install controls in its own sidebar.
 * @param {{ display_name: string } | null} [opts.user]
 * @returns {Raw}
 */
export const layout = ({
	title,
	body,
	description = 'Jesse Hattabaugh — web apps, browser games, and framework-free HTML components.',
	path = '',
	viewTransitions = true,
	head = html``,
	scripts = html``,
	app,
	appScope = app ? path : '',
	sidebarControls = false,
	user,
}) => {
	const normalizedPath = path !== '/' && path.endsWith('/') ? path.slice(0, -1) : path;
	const iconRoot = app ? appScope : '/branding/';
	const activeNavRoute = navigationRoutes
		.filter((route) => {
			return normalizedPath === route.path.replace(/\/$/, '') || (route.path.endsWith('/') && path.startsWith(route.path));
		})
		.sort((a, b) => { return b.path.length - a.path.length; })[0] ?? null;

	return html`<!doctype html>
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="color-scheme" content="light dark" />
				${!app && html`<meta name="theme-color" media="(prefers-color-scheme: light)" content="#1e52ab" />
				<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#030c18" />`}
				<meta name="text-scale" content="scale" />
				<title>${app ? title : `${title} — Jesse Hattabaugh`}</title>
				<meta name="description" content="${description}" />
				<link rel="stylesheet" href="/styles/base.css" />
				<link rel="stylesheet" href="${paths.webCounter}styles.css" />
				<link rel="stylesheet" href="${app ? '/styles/app.css' : '/styles/main.css'}" />
				${!app && html`<link rel="preload" as="font" type="font/woff2" href="${paths.fontDisplay}" crossorigin />
				<link rel="preload" as="font" type="font/woff2" href="${paths.fontSans}" crossorigin />`}
				${app && html`<link rel="stylesheet" href="${appScope}styles.css" />`}
				<link rel="icon" href="${iconRoot}icon-32.png" type="image/png" sizes="32x32" />
				<link rel="icon" href="${iconRoot}icon.svg" type="image/svg+xml" sizes="any" />
				<link rel="apple-touch-icon" href="${iconRoot}apple-touch-icon.png" sizes="180x180" />
				${path && html`<link rel="manifest" href="${appScope || paths.home}manifest.webmanifest" />`}
				${viewTransitions ? html`<link rel="expect" href="#main" blocking="render" />` : html``}
				${head}
				<style>
					/* Chromium can leave transition snapshots intercepting native controls
					   when scripting is disabled. Keep the no-JS baseline interactive. */
					@media (scripting: enabled) and (prefers-reduced-motion: no-preference) {
						@view-transition {
							navigation: ${viewTransitions ? 'auto' : 'none'};
						}
					}
				</style>
				<script type="speculationrules">${speculationRules}</script>
			</head>
			<body data-app="${app ?? ''}"${appScope && html` data-app-scope="${appScope}"`}>
				<a class="skip-link" href="#main">Skip to content</a>
				${sidebarControls && installInstructions()}
				${app && !sidebarControls && html`<header>
					${siteAccount({ user, returnTo: appScope })}
					${appInstall()}
					${installInstructions()}
				</header>`}
				${!app && html`<header>
					<nav aria-label="Main">
						<a href="/"${normalizedPath === '/' && html` aria-current="page"`}
							><img src="${paths.avatar}" alt="" width="36" height="36" />Jesse Hattabaugh</a
						>
						<ul class="list-plain">
							${navigationRoutes.map((route) => {
								const current = route === activeNavRoute;
								return html`<li><a href="${route.path}"${current && html` aria-current="page"`}>${route.navigation ?? ''}</a></li>`;
							})}
						</ul>
					</nav>
				</header>`}
				<main id="main">${body}</main>
				<footer>
					${app ? html`${webCounter()}` : html`<div>
						<p>
							&copy; Jesse Hattabaugh &middot;
							<a href="${paths.colophon}">How this site is built</a>
						</p>
						${webCounter()}
					</div>`}
				</footer>
				<script type="module" src="/enhance/index.js"></script>
				${scripts}
			</body>
		</html>`;
};
