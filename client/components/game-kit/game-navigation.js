import { report } from './world-data.js';

/**
 * A scene contains ordinary light DOM. Within a game, use a document-unique id and tabindex="-1" for focus after navigation. Outside a game it renders normally.
 * @attr {string} id - Fragment identifier for links and the game start and scene attributes.
 * @attr {boolean} data-start - Author this on one direct scene as the stylesheet’s default scene.
 * @attr {boolean} active - Reflected by the owning game after upgrade.
 */
export class GameScene extends HTMLElement {}

/**
 * Owns direct game-scene children. Use a document fragment link to select a scene, including without scripting. Browser history restores the scene. The start or first named scene is used when the fragment is absent or unknown.
 * @attr {string} start - ID of the initial scene. Put data-start on the same scene for the stylesheet fallback.
 * @attr {string} scene - Reflects the selected scene after upgrade. Set to a direct scene ID to navigate. Invalid values are restored to the scene selected by the current fragment or start.
 * @fires {CustomEvent<{ scene: string, previous: string }>} game-scene-change - Bubbles and is composed. Emitted after switching between two named scenes. Initial selection is silent.
 */
export class GameFlow extends HTMLElement {
	/** @internal */
	static observedAttributes = ['scene', 'start'];
	#active = '';
	#reflecting = false;
	/** @type {AbortController | null} */
	#connection = null;
	#children = new MutationObserver((records) => {
		if (records.some(({ target, type }) => {
			return target === this || (type === 'attributes' && target.parentNode === this);
		})) { this.#fromLocation(); }
	});

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		this.#children.observe(this, { childList: true, subtree: true, attributes: true, attributeFilter: ['id'] });
		window.addEventListener('hashchange', this.#fromLocation, { signal });
		this.#fromLocation();
	}

	/** @internal */
	disconnectedCallback() {
		this.#children.disconnect();
		this.#connection?.abort();
		this.#connection = null;
		this.removeAttribute('data-game-ready');
		this.#active = '';
	}

	/** @internal
	 * @param {string} name @param {string | null} _previous @param {string | null} next */
	attributeChangedCallback(name, _previous, next) {
		if (!this.isConnected || this.#reflecting || !this.hasAttribute('data-game-ready')) { return; }
		if (name === 'start') { this.#fromLocation(); return; }
		const target = this.#scenes().find((scene) => { return scene.id === next; });
		if (target) {
			location.hash = encodeURIComponent(target.id);
			this.#select(target, true);
		} else {
			this.#fromLocation();
		}
	}

	#scenes() {
		return Array.from(this.querySelectorAll(':scope > game-scene[id]')).filter((scene) => { return scene.id; });
	}

	#fromLocation = () => {
		const scenes = this.#scenes();
		let id = location.hash.slice(1);
		try { id = decodeURIComponent(id); } catch { /* An invalid escape cannot select a scene. */ }
		const requested = scenes.find((scene) => { return scene.id === id; });
		const initial = scenes.find((scene) => { return scene.id === this.getAttribute('start'); });
		this.#select(requested ?? initial ?? scenes[0], Boolean(requested));
	};

	/** @param {Element | undefined} selected @param {boolean} focus */
	#select(selected, focus) {
		const previous = this.#active;
		this.#active = selected?.id ?? '';
		for (const scene of this.#scenes()) { scene.toggleAttribute('active', scene === selected); }
		this.#reflecting = true;
		if (selected) { this.setAttribute('scene', selected.id); } else { this.removeAttribute('scene'); }
		this.#reflecting = false;
		this.setAttribute('data-game-ready', '');
		if (previous && this.#active && this.#active !== previous) {
			if (focus && selected instanceof HTMLElement) { selected.focus({ preventScroll: true }); }
			report(this, 'game-scene-change', { scene: this.#active, previous });
		}
	}
}

/**
 * Contains native fragment links, typically in a nav. Optional data-key attributes on links map KeyboardEvent.key values to actions while a link in that menu has focus. Modified clicks and nested menus keep their native ownership.
 * @fires {CustomEvent<{ scene: string }>} game-action - Dispatched from the chosen link before fragment navigation. Bubbles, is composed and is cancelable. The detail contains the fragment text without #, including any percent-encoding.
 * @markup data-key - On a descendant fragment link, adds a shortcut while focus is inside the menu. Use the KeyboardEvent.key value.
 */
export class GameMenu extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		this.addEventListener('click', this.#click, { signal });
		this.addEventListener('keydown', this.#key, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}

	/** @param {MouseEvent} event */
	#click = (event) => {
		if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) { return; }
		const link = event.target instanceof Element && event.target.closest('a[href^="#"]');
		if (!(link instanceof HTMLAnchorElement) || link.closest('game-menu') !== this) { return; }
		const scene = link.getAttribute('href')?.slice(1);
		if (scene && !report(link, 'game-action', { scene }, true)) { event.preventDefault(); }
	};

	/** @param {KeyboardEvent} event */
	#key = (event) => {
		if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) { return; }
		if (!(event.target instanceof HTMLAnchorElement) || event.target.closest('game-menu') !== this) { return; }
		const link = Array.from(this.querySelectorAll('a[href^="#"][data-key]')).find((candidate) => {
			return candidate instanceof HTMLAnchorElement && candidate.closest('game-menu') === this && candidate.dataset.key === event.key && candidate.getClientRects().length;
		});
		if (link instanceof HTMLAnchorElement) {
			event.preventDefault();
			link.click();
		}
	};
}

/**
 * Coordinates one direct dialog child. Use native show-modal commands or the open attribute after upgrade. Escape and method=dialog preserve native behavior. A missing dialog is inert until inserted.
 * @attr {boolean} open - Presence opens the dialog, removal closes it. Reflected from native toggles. At initialization an already-open native dialog is adopted.
 * @fires {CustomEvent<{ open: boolean }>} game-modal-change - Bubbles and is composed. Emitted for a changed open state after initialization. Native toggle notifications can coalesce.
 */
export class GameModal extends HTMLElement {
	/** @internal */
	static observedAttributes = ['open'];
	/** @type {HTMLDialogElement | null} */
	#dialog = null;
	#open = false;
	#reflecting = false;
	/** @type {AbortController | null} */
	#dialogController = null;
	#children = new MutationObserver(() => { this.#bind(); });

	/** @internal */
	connectedCallback() {
		this.#children.observe(this, { childList: true });
		this.#bind();
	}

	/** @internal */
	disconnectedCallback() {
		this.#children.disconnect();
		this.#dialogController?.abort();
		this.#dialogController = null;
		this.#dialog = null;
	}

	/** @internal */
	attributeChangedCallback() { if (!this.#reflecting) { this.#apply(); } }

	#bind() {
		const dialog = this.querySelector(':scope > dialog');
		if (dialog === this.#dialog) { return; }
		this.#dialogController?.abort();
		this.#dialogController = null;
		this.#dialog = dialog instanceof HTMLDialogElement ? dialog : null;
		if (!this.#dialog) { return; }
		if (this.#dialog.open) { this.setAttribute('open', ''); }
		this.#apply();
		this.#open = this.#dialog.open;
		const { signal } = (this.#dialogController = new AbortController());
		this.#dialog.addEventListener('toggle', this.#toggle, { signal });
		this.#dialog.addEventListener('close', this.#toggle, { signal });
	}

	#apply() {
		const dialog = this.#dialog;
		if (!dialog?.isConnected || dialog.parentElement !== this) { return; }
		if (this.hasAttribute('open') && !dialog.open) { dialog.showModal(); }
		if (!this.hasAttribute('open') && dialog.open) { dialog.close(); }
	}

	#toggle = () => {
		const open = this.#dialog?.open ?? false;
		this.#reflecting = true;
		this.toggleAttribute('open', open);
		this.#reflecting = false;
		if (open === this.#open) { return; }
		this.#open = open;
		report(this, 'game-modal-change', { open });
	};
}
