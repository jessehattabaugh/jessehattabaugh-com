/** Progressive PWA installation: native <install> with beforeinstallprompt fallback. */

/** @typedef {Event & { prompt(): Promise<void>, userChoice: Promise<{ outcome: string }> }} InstallEvent */
/** @typedef {Navigator & { standalone?: boolean }} StandaloneNavigator */

const standaloneQueries = [
	'standalone',
	'minimal-ui',
	'window-controls-overlay',
].map((mode) => { return window.matchMedia(`(display-mode: ${mode})`); });
const hasNativeInstall = 'HTMLInstallElement' in window;

export function isStandalone() {
	return Boolean(/** @type {StandaloneNavigator} */ (navigator).standalone) ||
		standaloneQueries.some((query) => { return query.matches; });
}

/** @type {InstallEvent | null} */
let installationRequest = null;
let installed = isStandalone();
/** @type {Set<() => void>} */
const listeners = new Set();

function notify() {
	for (const update of listeners) {
		update();
	}
}

window.addEventListener('beforeinstallprompt', (event) => {
	if (hasNativeInstall || listeners.size === 0) { return; }
	event.preventDefault();
	installationRequest = /** @type {InstallEvent} */ (event);
	notify();
});

window.addEventListener('appinstalled', () => {
	installed = true;
	installationRequest = null;
	notify();
});

/**
 * Reveals and drives an app install control using native `<install>` or `beforeinstallprompt`.
 * @markup data-install - Fallback button activated when `beforeinstallprompt` fires without native `<install>`.
 */
export class AppInstall extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		listeners.add(this.#update);
		for (const query of standaloneQueries) {
			query.addEventListener('change', this.#update, { signal });
		}
		this.addEventListener('click', this.#onClick, { signal });
		this.#update();
	}

	/** @internal */
	disconnectedCallback() {
		listeners.delete(this.#update);
		this.#connection?.abort();
		this.#connection = null;
	}

	#update = () => {
		const standalone = installed || isStandalone();
		const element = this.querySelector('install');
		if (!(element instanceof HTMLElement)) { return; }
		const instructions = element.querySelector('a');
		if (instructions) { instructions.hidden = true; }
		const button = element.querySelector('[data-install]');
		if (hasNativeInstall) {
			element.hidden = standalone;
			if (button instanceof HTMLButtonElement) { button.hidden = true; }
		} else {
			const canInstall = !standalone && Boolean(installationRequest);
			element.hidden = !canInstall;
			if (button instanceof HTMLButtonElement) { button.hidden = !canInstall; }
		}
	};

	/** @param {MouseEvent} event */
	#onClick = async (event) => {
		const button = event.target instanceof Element ? event.target.closest('[data-install]') : null;
		if (!(button instanceof HTMLButtonElement) || !installationRequest) { return; }
		// Consume this prompt before yielding so a newer prompt cannot be cleared.
		const pending = installationRequest;
		installationRequest = null;
		notify();
		try {
			await pending.prompt();
			const { outcome } = await pending.userChoice;
			if (outcome === 'accepted') { installed = true; }
		} catch { /* Ignore canceled or unavailable prompts. */ }
		notify();
	};
}

if (!customElements.get('app-install')) {
	customElements.define('app-install', AppInstall);
}
