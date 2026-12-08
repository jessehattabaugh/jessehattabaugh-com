/** Progressive PWA installation: native <install> with beforeinstallprompt fallback. */
export {};

/** @typedef {Event & { prompt(): Promise<void>, userChoice: Promise<{ outcome: string }> }} InstallEvent */
/** @typedef {Navigator & { standalone?: boolean }} StandaloneNavigator */

const standaloneQueries = [
	'standalone',
	'minimal-ui',
	'window-controls-overlay',
].map((mode) => { return window.matchMedia(`(display-mode: ${mode})`); });
const hasNativeInstall = 'HTMLInstallElement' in window;

function isStandalone() {
	return Boolean(/** @type {StandaloneNavigator} */ (navigator).standalone) ||
		standaloneQueries.some((query) => { return query.matches; });
}

/** @type {InstallEvent | null} */
let installationRequest = null;
let installed = isStandalone();

function update() {
	const standalone = installed || isStandalone();
	for (const element of document.querySelectorAll('install')) {
		if (!(element instanceof HTMLElement)) { continue; }
		const button = element.querySelector('[data-install]');
		if (hasNativeInstall) {
			element.hidden = standalone;
			if (button instanceof HTMLButtonElement) { button.hidden = true; }
		} else {
			const canInstall = !standalone && Boolean(installationRequest);
			element.hidden = !canInstall;
			if (button instanceof HTMLButtonElement) { button.hidden = !canInstall; }
		}
	}
}

update();
for (const query of standaloneQueries) {
	query.addEventListener('change', update);
}

window.addEventListener('beforeinstallprompt', (event) => {
	if (hasNativeInstall) { return; }
	event.preventDefault();
	installationRequest = /** @type {InstallEvent} */ (event);
	update();
});

window.addEventListener('appinstalled', () => {
	installed = true;
	installationRequest = null;
	update();
});

document.addEventListener('fragment-loaded', update);

document.addEventListener('click', async (event) => {
	const button = event.target instanceof Element ? event.target.closest('[data-install]') : null;
	if (!(button instanceof HTMLButtonElement) || !installationRequest) { return; }
	// Consume this prompt before yielding so a newer prompt cannot be cleared.
	const pending = installationRequest;
	installationRequest = null;
	update();
	try {
		await pending.prompt();
		const { outcome } = await pending.userChoice;
		if (outcome === 'accepted') { installed = true; }
	} catch { /* Ignore canceled or unavailable prompts. */ }
	update();
});
