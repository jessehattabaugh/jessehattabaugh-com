/** Cache only public assets and a fixed offline page, never device history. */
import { registerPrecacheLifecycle, staleWhileRevalidate, offlineNavigate } from '../../enhance/sw.js';

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const CACHE_PREFIX = 'crunch-time-public-';
const CACHE = `${CACHE_PREFIX}v15`;
const OFFLINE = new URL('./offline.html', sw.registration.scope).href;
const ASSETS = [
	OFFLINE,
	'/styles/app.css',
	'/styles/base.css',
	'/components/app-install/styles.css',
	'/components/app-install/icons.svg',
	'/components/push-subscription/styles.css',
	'/components/site-account/styles.css',
	'/components/site-account/icons.svg',
	'/components/web-counter/styles.css',
	'./styles.css',
	'./mochi.svg',
	'./icon.svg',
	'./apple-touch-icon.png',
].map((asset) => { return new URL(asset, sw.registration.scope).href; });

registerPrecacheLifecycle(sw, { cacheName: CACHE, cachePrefix: CACHE_PREFIX, assets: ASSETS });

sw.addEventListener('fetch', /** @param {FetchEvent} event */ (event) => {
	if (event.request.method !== 'GET') { return; }
	const url = new URL(event.request.url);
	if (url.origin !== sw.location.origin) { return; }
	if (event.request.mode === 'navigate' && url.href.startsWith(sw.registration.scope)) {
		offlineNavigate(event, CACHE, OFFLINE);
	} else if (ASSETS.includes(url.href)) {
		staleWhileRevalidate(event, CACHE);
	}
});
