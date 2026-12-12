/** @type {Promise<ServiceWorkerRegistration | null> | null} */
let registration = null;

/** Register the app's module service worker declared on its script element.
 * @returns {Promise<ServiceWorkerRegistration | null>} */
export function registerAppWorker() {
	if (registration) {
		return registration;
	}
	const script = document.querySelector('script[data-service-worker]');
	const workerUrl = script?.getAttribute('data-service-worker');
	const scope = script?.getAttribute('data-scope') || './';
	if (!workerUrl || !('serviceWorker' in navigator)) {
		registration = Promise.resolve(null);
		return registration;
	}
	registration = navigator.serviceWorker.register(workerUrl, { scope, type: 'module' }).catch(() => {
		registration = null;
		return null;
	});
	return registration;
}
