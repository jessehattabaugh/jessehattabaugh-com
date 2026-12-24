/** @type {Promise<{ id: string, name: string } | null> | null} */
let cachedBrowser = null;

/** @returns {Promise<{ id: string, name: string } | null>} */
export function detectBrowser() {
	if (!cachedBrowser) {
		cachedBrowser = (async () => {
			try {
				const nav = /** @type {Navigator & { brave?: { isBrave?: () => Promise<boolean> } }} */ (navigator);
				if (await nav.brave?.isBrave?.()) {
					return { id: 'brave', name: 'Brave' };
				}
			} catch {
				// Ignore non-standard Brave detection failures.
			}
			const { userAgent, maxTouchPoints } = navigator;
			if (/iPad|iPhone|iPod/.test(userAgent) || (maxTouchPoints > 1 && /Macintosh/.test(userAgent))) {
				return { id: 'ios', name: 'Safari on iPhone or iPad' };
			}
			if (/Edg\//.test(userAgent)) {
				return { id: 'edge', name: 'Microsoft Edge' };
			}
			if (/Firefox\//.test(userAgent)) {
				return { id: 'firefox', name: 'Firefox' };
			}
			if (/Chrome\/|CriOS\//.test(userAgent) && !/OPR\/|Vivaldi\/|SamsungBrowser\//.test(userAgent)) {
				return { id: 'chrome', name: 'Chrome' };
			}
			if (/Safari\//.test(userAgent) && !/Chrome\/|Chromium\//.test(userAgent)) {
				return { id: 'safari', name: 'Safari' };
			}
			return null;
		})();
	}
	return cachedBrowser;
}
