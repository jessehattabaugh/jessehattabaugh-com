import '../index.js';

/**
 * Connects live documentation range controls and event readouts to their sibling Game Kit example elements.
 * @markup data-game-for - Input attribute naming the ID of the target element whose attribute should mirror the input value.
 * @markup data-game-event - Status element attribute naming the CustomEvent type to log inside the demo container.
 */
export class GameDemo extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		// The reference page's controls write public attributes and read public events.
		for (const control of this.querySelectorAll('[data-game-for]')) {
			if (!(control instanceof HTMLInputElement)) { continue; }
			const target = document.getElementById(control.dataset.gameFor ?? '');
			if (!target) { continue; }
			const update = () => { target.setAttribute(control.name, control.value); };
			control.addEventListener('input', update, { signal });
			update();
			control.closest('label')?.removeAttribute('hidden');
		}
		for (const status of this.querySelectorAll('[data-game-event]')) {
			if (!(status instanceof HTMLElement) || !status.dataset.gameEvent) { continue; }
			this.addEventListener(status.dataset.gameEvent, (event) => {
				if (!(event instanceof CustomEvent)) { return; }
				status.textContent = `${event.type} ${JSON.stringify(event.detail)}`;
				status.hidden = false;
			}, { signal });
		}
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

if (!customElements.get('game-demo')) {
	customElements.define('game-demo', GameDemo);
}
