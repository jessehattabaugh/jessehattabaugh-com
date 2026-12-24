/** Progressive PWA installation: native `<install>`, `beforeinstallprompt`, `navigator.install()`, and fallback link. */

/** @typedef {Event & { prompt(): Promise<void>, userChoice: Promise<{ outcome: string }> }} InstallEvent */
/** @typedef {Navigator & { standalone?: boolean }} StandaloneNavigator */

const standaloneQueries = [
	'standalone',
	'minimal-ui',
	'window-controls-overlay',
].map((mode) => { return window.matchMedia(`(display-mode: ${mode})`); });
const hasNativeInstall = 'HTMLInstallElement' in window;
const hasWebInstall = typeof /** @type {Navigator & { install?: () => Promise<void> }} */ (navigator).install === 'function';

/** @type {Promise<string | null> | null} */
let cachedBrowserId = null;

/** Detect the current browser anchor for tailoring setup instruction links.
 * @returns {Promise<string | null>} */
function detectBrowserId() {
	if (!cachedBrowserId) {
		cachedBrowserId = (async () => {
			try {
				const nav = /** @type {Navigator & { brave?: { isBrave?: () => Promise<boolean> } }} */ (navigator);
				if (await nav.brave?.isBrave?.()) {
					return 'brave';
				}
			} catch {
				// Ignore non-standard Brave detection failures.
			}
			const { userAgent, maxTouchPoints } = navigator;
			if (/iPad|iPhone|iPod/.test(userAgent) || (maxTouchPoints > 1 && /Macintosh/.test(userAgent))) {
				return 'ios';
			}
			if (/Edg\//.test(userAgent)) {
				return 'edge';
			}
			if (/Firefox\//.test(userAgent)) {
				return 'firefox';
			}
			if (/Chrome\/|CriOS\//.test(userAgent) && !/OPR\/|Vivaldi\/|SamsungBrowser\//.test(userAgent)) {
				return 'chrome';
			}
			if (/Safari\//.test(userAgent) && !/Chrome\/|Chromium\//.test(userAgent)) {
				return 'safari';
			}
			return null;
		})();
	}
	return cachedBrowserId;
}

/** Return true when the page is already running as an installed standalone app. */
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
 * Reveals and drives an app install control using native `<install>`, `beforeinstallprompt`, `navigator.install()`, or a fallback instructions link.
 * @markup data-install - Button activated when `beforeinstallprompt` or `navigator.install()` is available.
 * @markup data-install-instructions - Fallback link to installation instructions whose fragment is tailored to the detected browser when no programmatic install trigger is available.
 * @cssprop --app-install-surface - Background color for the install control before hover.
 * @cssprop --app-install-accent - Border, text, and hover background accent color for the install control.
 * @cssprop --app-install-on-accent - Text color on hover when the accent background is applied.
 * @cssprop --app-install-radius - Corner radius for the install control.
 * @cssprop --app-install-font - Font family for the install control.
 */
export class AppInstall extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {string | null} */
	#instructionsHref = null;

	/** @internal */
	connectedCallback() {
		this.#instructionsHref ??= this.querySelector('[data-install-instructions]')?.getAttribute('href') ?? null;
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		listeners.set(this.#update, this);
		for (const query of standaloneQueries) {
			query.addEventListener('change', this.#update, { signal });
		}
		this.addEventListener('click', this.#onClick, { signal });
		void this.#tailorInstructions(signal);
		this.#update();
	}

	/** @internal */
	disconnectedCallback() {
		listeners.delete(this.#update);
		this.#connection?.abort();
		this.#connection = null;
	}

	/** @param {AbortSignal} signal */
	async #tailorInstructions(signal) {
		const link = this.querySelector('[data-install-instructions]');
		if (!(link instanceof HTMLAnchorElement) || !this.#instructionsHref) { return; }
		const browserId = await detectBrowserId();
		if (signal.aborted || !this.isConnected) { return; }
		link.href = browserId ? `${this.#instructionsHref}#${browserId}` : this.#instructionsHref;
	}

	#update = () => {
		const standalone = installed || isStandalone();
		const element = this.querySelector('install');
		const button = this.querySelector('[data-install]');
		const instructions = this.querySelector('[data-install-instructions]');
		const canInstall = !standalone && (hasWebInstall || Boolean(installationRequest));
		if (element instanceof HTMLElement) {
			if (hasNativeInstall) {
				element.hidden = standalone;
				if (button instanceof HTMLButtonElement) { button.hidden = true; }
				return;
			}
			// Without native <install>, <install> renders its light-DOM instructions link until a prompt is ready.
			element.hidden = standalone || canInstall;
			if (button instanceof HTMLButtonElement) { button.hidden = !canInstall; }
			return;
		}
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
