/** Progressive PWA installation: native <install> with beforeinstallprompt fallback. */

/** @typedef {Event & { prompt(): Promise<void>, userChoice: Promise<{ outcome: string }> }} InstallEvent */
/** @typedef {Navigator & { standalone?: boolean }} StandaloneNavigator */

const standaloneQueries = [
	'standalone',
	'minimal-ui',
	'window-controls-overlay',
].map((mode) => { return window.matchMedia(`(display-mode: ${mode})`); });
const hasNativeInstall = 'HTMLInstallElement' in window;
const hasWebInstall = typeof /** @type {Navigator & { install?: () => Promise<void> }} */ (navigator).install === 'function';

export function isStandalone() {
	return Boolean(/** @type {StandaloneNavigator} */ (navigator).standalone) ||
		standaloneQueries.some((query) => { return query.matches; });
}

/** @type {InstallEvent | null} */
let installationRequest = null;
let installed = isStandalone();
/** @type {Map<() => void, AppInstall>} */
const listeners = new Map();

function notify() {
	for (const update of listeners.keys()) {
		update();
	}
}

window.addEventListener('beforeinstallprompt', (event) => {
	const needsPrompt = Array.from(listeners.values()).some((instance) => {
		return !hasNativeInstall || !instance.querySelector('install');
	});
	if (!needsPrompt) { return; }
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
 * Reveals and drives an app install control using native `<install>`, `beforeinstallprompt`, or `navigator.install()`.
 * @markup data-install - Button activated when `beforeinstallprompt` or `navigator.install()` is available.
 * @markup data-install-instructions - Fallback link to `#install` shown when no programmatic install trigger is available.
 */
export class AppInstall extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		listeners.set(this.#update, this);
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
		if (element instanceof HTMLElement) {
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
			return;
		}
		const button = this.querySelector('[data-install]');
		const instructions = this.querySelector('[data-install-instructions]');
		const canInstall = !standalone && (hasWebInstall || Boolean(installationRequest));
		if (button instanceof HTMLButtonElement) { button.hidden = !canInstall; }
		if (instructions instanceof HTMLElement) { instructions.hidden = standalone || canInstall; }
	};

	/** @param {MouseEvent} event */
	#onClick = async (event) => {
		const button = event.target instanceof Element ? event.target.closest('[data-install]') : null;
		if (!(button instanceof HTMLButtonElement)) { return; }
		if (installationRequest) {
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
			return;
		}
		if (hasWebInstall) {
			try {
				await /** @type {Navigator & { install: () => Promise<void> }} */ (navigator).install();
				installed = true;
				notify();
			} catch { /* Ignore canceled or unavailable prompts. */ }
		}
	};
}

if (!customElements.get('app-install')) {
	customElements.define('app-install', AppInstall);
}
