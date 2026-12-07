/** Register the app's module service worker declared on its script element. */

/** @returns {Promise<ServiceWorkerRegistration | null>} */
export function registerAppWorker() {
	const script = document.querySelector('script[data-service-worker]');
	const workerUrl = script?.getAttribute('data-service-worker');
	const scope = script?.getAttribute('data-scope') || './';
	if (!workerUrl || !('serviceWorker' in navigator)) {
		return Promise.resolve(null);
	}
	return navigator.serviceWorker.register(workerUrl, { scope, type: 'module' }).catch(() => {
		return null;
	});
}
