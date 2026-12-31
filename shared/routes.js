/** One URL catalog for Worker dispatch, static rendering, navigation and browser coverage.
 * Template module paths are relative to the repository root. Only the Node build
 * loads them; browsers and Workers never import build-only template modules.
 * A new page needs its template plus one entry here, not a second renderer map.
 * @typedef {'GET' | 'POST'} HttpMethod
 * @typedef {'lightsfinder' | 'crunch' | 'analytics' | 'auth' | 'messages' | 'rainbow' | 'geocode'} HandlerName
 * @typedef {object} RouteDefinition
 * @property {string} path
 * @property {HttpMethod[]} [methods] Defaults to GET (and HEAD).
 * @property {HandlerName} [handler] Server feature handler, bound once in server/index.js.
 * @property {[string, string]} [template] Module and named template export.
 * @property {string} [heading] Public heading used by the deployed browser suite.
 * @property {boolean} [sitemap] Include this canonical page in the sitemap.
 * @property {string} [navigation] Label in the site's primary navigation.
 * @property {number} [navigationOrder] Primary navigation order.
 * @property {string} [redirect] Named destination route for a permanent redirect.
 */

export const gameKitElements = /** @type {const} */ ([
	'game-screen',
	'game-sprite',
	'game-layer',
	'game-tilemap',
	'game-tile',
	'game-tileset',
	'game-palette',
	'game-stage',
	'game-input',
	'game-world',
	'game-scene',
	'game-menu',
	'game-modal',
	'game-flow',
]);

/** @satisfies {Record<string, RouteDefinition>} */
export const routes = {
	// Main site.
	home: {
		path: '/',
		template: ['build/templates/home.js', 'home'],
		heading: 'Stuff I’ve made for the web',
		sitemap: true,
	},
	about: {
		path: '/about',
		template: ['build/templates/about.js', 'about'],
		heading: 'About Me',
		sitemap: true,
		navigation: 'About',
		navigationOrder: 1,
	},
	colophon: {
		path: '/colophon/',
		template: ['build/templates/colophon.js', 'colophon'],
		heading: 'How this site is built',
		sitemap: true,
	},

	// Apps.
	apps: {
		path: '/apps/',
		template: ['build/templates/apps.js', 'apps'],
		heading: 'Apps',
		sitemap: true,
		navigation: 'Apps',
		navigationOrder: 2,
	},
	messages: {
		path: '/apps/messages/',
		handler: 'messages',
		methods: ['GET', 'POST'],
		heading: 'Jessages',
		sitemap: true,
	},
	setup: { path: '/apps/messages/setup', handler: 'auth', methods: ['POST'] },
	messagePush: { path: '/apps/messages/push', handler: 'messages', methods: ['POST'] },
	messagesFeed: { path: '/apps/messages/feed.xml', handler: 'messages', methods: ['GET'] },
	messagesMedia: { path: '/apps/messages/media', handler: 'messages', methods: ['GET'] },
	messagesVisibility: { path: '/apps/messages/visibility', handler: 'messages', methods: ['POST'] },
	messagesLike: { path: '/apps/messages/like', handler: 'messages', methods: ['POST'] },
	messagePost: { path: '/apps/messages/posts/:slug', handler: 'messages', methods: ['GET'] },
	rainbow: {
		path: '/apps/rainbow-hour/',
		handler: 'rainbow',
		methods: ['GET', 'POST'],
		heading: 'Rainbow Hour',
		sitemap: true,
	},
	rainbowMedia: { path: '/apps/rainbow-hour/media', handler: 'rainbow', methods: ['GET'] },
	rainbowLike: { path: '/apps/rainbow-hour/like', handler: 'rainbow', methods: ['POST'] },
	rainbowDelete: { path: '/apps/rainbow-hour/delete', handler: 'rainbow', methods: ['POST'] },
	rainbowPush: { path: '/apps/rainbow-hour/push', handler: 'rainbow', methods: ['POST'] },
	geocode: { path: '/geocode', handler: 'geocode', methods: ['GET'] },
	lightsfinder: {
		path: '/apps/lightsfinder/',
		handler: 'lightsfinder',
		methods: ['GET', 'POST'],
		heading: 'Lightsfinder',
		sitemap: true,
	},
	crunch: {
		path: '/apps/crunch-time/',
		handler: 'crunch',
		methods: ['GET', 'POST'],
		heading: 'Crunch Time',
		sitemap: true,
	},
	crunchDocs: {
		path: '/apps/crunch-time/about/',
		template: ['build/templates/app-docs.js', 'crunchTimeDocs'],
		heading: 'About Crunch Time',
		sitemap: true,
	},
	lightsfinderDocs: {
		path: '/apps/lightsfinder/about/',
		template: ['build/templates/app-docs.js', 'lightsfinderDocs'],
		heading: 'About Lightsfinder',
		sitemap: true,
	},
	messagesDocs: {
		path: '/apps/messages/about/',
		template: ['build/templates/app-docs.js', 'messagesDocs'],
		heading: 'About Jessages',
		sitemap: true,
	},
	rainbowDocs: {
		path: '/apps/rainbow-hour/about/',
		template: ['build/templates/app-docs.js', 'rainbowHourDocs'],
		heading: 'About Rainbow Hour',
		sitemap: true,
	},
	notifications: {
		path: '/apps/notifications/',
		template: ['build/templates/notifications.js', 'notificationsHelp'],
		heading: 'Enable Push Notifications',
		sitemap: true,
	},
	install: {
		path: '/apps/install/',
		template: ['build/templates/install.js', 'installHelp'],
		heading: 'Install Web Apps',
		sitemap: true,
	},

	// Games.
	games: {
		path: '/games/',
		template: ['build/templates/games.js', 'games'],
		heading: 'Games',
	},
	aetherWing: {
		path: '/games/aether-wing/',
		template: ['build/templates/games.js', 'aetherWing'],
		heading: 'Aether Wing',
	},

	// Reusable components.
	components: {
		path: '/components/',
		template: ['build/templates/components.js', 'components'],
		heading: 'Components',
		sitemap: true,
		navigation: 'Components',
		navigationOrder: 3,
	},
	appInstall: {
		path: '/components/app-install/',
		template: ['build/templates/components.js', 'appInstallPage'],
		heading: 'App Install',
		sitemap: true,
	},
	codeBlock: {
		path: '/components/code-block/',
		template: ['build/templates/components.js', 'codeBlockPage'],
		heading: 'Code Block',
		sitemap: true,
	},
	composeDialog: {
		path: '/components/compose-dialog/',
		template: ['build/templates/components.js', 'composeDialogPage'],
		heading: 'Compose Dialog',
		sitemap: true,
	},
	geoLocation: {
		path: '/components/geo-location/',
		template: ['build/templates/components.js', 'geoLocationPage'],
		heading: 'Geo Location',
		sitemap: true,
	},
	gameKit: {
		path: '/components/game-kit/',
		template: ['build/templates/game-kit.js', 'gameKit'],
		heading: 'Game Kit',
	},
	imageCarousel: {
		path: '/components/image-carousel/',
		template: ['build/templates/components.js', 'imageCarouselPage'],
		heading: 'Image Carousel',
		sitemap: true,
	},
	imageLightbox: {
		path: '/components/image-lightbox/',
		redirect: 'imageThumbnail',
	},
	imageThumbnail: {
		path: '/components/image-thumbnail/',
		template: ['build/templates/components.js', 'imageThumbnailPage'],
		heading: 'Image Thumbnail',
		sitemap: true,
	},
	postCard: {
		path: '/components/post-card/',
		template: ['build/templates/components.js', 'postCardPage'],
		heading: 'Post Card',
		sitemap: true,
	},
	postComposer: {
		path: '/components/post-composer/',
		template: ['build/templates/components.js', 'postComposerPage'],
		heading: 'Post Composer',
		sitemap: true,
	},
	postLike: {
		path: '/components/post-like/',
		template: ['build/templates/components.js', 'postLikePage'],
		heading: 'Post Like',
		sitemap: true,
	},
	pushSubscription: {
		path: '/components/push-subscription/',
		template: ['build/templates/components.js', 'pushSubscriptionPage'],
		heading: 'Push Subscription',
		sitemap: true,
	},
	relativeTime: {
		path: '/components/relative-time/',
		template: ['build/templates/components.js', 'relativeTimePage'],
		heading: 'Relative Time',
		sitemap: true,
	},
	siteAccount: {
		path: '/components/site-account/',
		template: ['build/templates/components.js', 'siteAccountPage'],
		heading: 'Site Account',
		sitemap: true,
	},
	webCounter: {
		path: '/components/web-counter/',
		template: ['build/templates/components.js', 'webCounterPage'],
		heading: 'Web Counter',
		sitemap: true,
	},

	// Identity and administration.
	login: { path: '/login', handler: 'auth', methods: ['GET', 'POST'], heading: 'Sign in' },
	verify: { path: '/verify', handler: 'auth', methods: ['GET', 'POST'] },
	logout: { path: '/logout', handler: 'auth', methods: ['POST'] },
	profile: { path: '/account', handler: 'auth', methods: ['GET', 'POST'] },
	registerBegin: { path: '/auth/register/begin', handler: 'auth', methods: ['POST'] },
	registerComplete: { path: '/auth/register/complete', handler: 'auth', methods: ['POST'] },
	loginBegin: { path: '/auth/login/begin', handler: 'auth', methods: ['POST'] },
	loginComplete: { path: '/auth/login/complete', handler: 'auth', methods: ['POST'] },
	analytics: { path: '/admin/analytics/', handler: 'analytics' },

	// Public identity assets.
	avatar: { path: '/branding/avatar-96.png' },
	profileAvatar: { path: '/branding/avatar-256.webp' },
	siteIcon: { path: '/branding/icon.svg' },
	portrait: { path: '/branding/portrait.webp' },
	heroArtLight: { path: '/branding/aero-globe-light.webp' },
	heroArtDark: { path: '/branding/aero-globe.webp' },

	// Public font assets.
	fontDisplay: { path: '/fonts/plus-jakarta-sans-latin.woff2' },
	fontSans: { path: '/fonts/inter-latin.woff2' },
	fontMono: { path: '/fonts/jetbrains-mono-latin.woff2' },

	// Errors and redirects.
	notFound: { path: '/404/', template: ['build/templates/not-found.js', 'notFound'] },
	error: { path: '/500/', template: ['shared/templates/error.js', 'error'] },
	contact: { path: '/contact', redirect: 'messages' },
};

/** @typedef {keyof typeof routes} RouteName */
/** @typedef {Omit<RouteDefinition, 'redirect'> & { redirect?: RouteName }} Route */
/**
 * @typedef {object} PageContext
 * @property {URLSearchParams} [query]
 * @property {string} [origin]
 * @property {Route & { name: string }} [route]
 * @property {string} [message]
 */

/** Derived compatibility vocabulary for templates; never maintain URLs twice. */
export const paths = /** @type {{ [K in RouteName]: string }} */ (
	Object.fromEntries(
		Object.entries(routes).map(([name, route]) => {
			return [name, route.path];
		}),
	)
);

/** @param {string} slug */
export function messagePostPath(slug) {
	return `${paths.messages}posts/${encodeURIComponent(slug)}`;
}

/** @param {typeof gameKitElements[number]} tag */
export function gameKitReference(tag) {
	return `${paths.gameKit}${tag}/`;
}

/** @type {Array<Route & { name: string }>} */
export const routeCatalog = [
	...Object.entries(routes).map(([name, route]) => {
		return /** @type {Route & { name: string }} */ ({ name, ...route });
	}),
	...gameKitElements.map((tag) => {
		return {
			name: tag,
			path: gameKitReference(tag),
			heading: tag,
			template: /** @type {[string, string]} */ ([
				'build/game-kit-reference.js',
				'reference',
			]),
		};
	}),
];

export const staticRoutes = routeCatalog.filter(
	/** @returns {route is Route & { name: string, template: [string, string] }} */
	(route) => { return Boolean(route.template); },
);
export const dynamicRoutes = routeCatalog.filter((route) => {
	return route.handler || route.redirect;
});
export const sitemapPaths = routeCatalog
	.filter((route) => {
		return route.sitemap;
	})
	.map((route) => {
		return route.path;
	});
export const navigationRoutes = routeCatalog
	.filter((route) => {
		return route.navigation;
	})
	.sort((a, b) => {
		return (a.navigationOrder ?? 100) - (b.navigationOrder ?? 100);
	});
