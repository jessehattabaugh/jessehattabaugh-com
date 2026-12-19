/** Offline shell only: never cache private pages, mutations, photos, or map tiles. */
import { registerPrecacheLifecycle, offlineNavigate } from '../../enhance/sw.js';

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const CACHE_PREFIX = 'lightsfinder-shell-';
const CACHE = `${CACHE_PREFIX}v5`;
const OFFLINE = new URL('./offline.html', sw.registration.scope).href;
const ASSETS = [
	OFFLINE,
	new URL('./icon.svg', sw.registration.scope).href,
	new URL('./apple-touch-icon.png', sw.registration.scope).href,
];

registerPrecacheLifecycle(sw, { cacheName: CACHE, cachePrefix: CACHE_PREFIX, assets: ASSETS });

sw.addEventListener('fetch', /** @param {FetchEvent} event */ (event) => {
	if (event.request.method !== 'GET' || event.request.mode !== 'navigate') { return; }
	offlineNavigate(event, CACHE, OFFLINE);
});
