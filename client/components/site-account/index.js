/** Account trigger button with avatar, single-line identity, and a popover account menu. */

let generatedMenuId = 0;

const supportsPositionArea = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('position-area: block-start');

/**
 * Position the popover above (or below when space is tighter) the trigger for browsers without CSS Anchor Positioning.
 * @param {HTMLElement} trigger
 * @param {HTMLElement} menu
 */
function positionMenu(trigger, menu) {
	const triggerRect = trigger.getBoundingClientRect();
	const menuRect = menu.getBoundingClientRect();
	const gap = 8;
	const viewportMargin = 8;
	const spaceAbove = triggerRect.top - viewportMargin;
	const spaceBelow = window.innerHeight - triggerRect.bottom - viewportMargin;
	const openAbove = spaceAbove >= menuRect.height + gap || spaceAbove >= spaceBelow;

	const rawTop = openAbove ? triggerRect.top - menuRect.height - gap : triggerRect.bottom + gap;
	const maxTop = Math.max(viewportMargin, window.innerHeight - menuRect.height - viewportMargin);
	const top = Math.min(Math.max(viewportMargin, rawTop), maxTop);

	const maxLeft = Math.max(viewportMargin, window.innerWidth - menuRect.width - viewportMargin);
	const left = Math.min(Math.max(viewportMargin, triggerRect.left), maxLeft);

	menu.setAttribute('data-positioned', '');
	menu.style.left = `${left}px`;
	menu.style.top = `${top}px`;
}

/**
 * Clear inline fallback coordinates so CSS layout rules remain clean.
 * @param {HTMLElement} menu
 */
function clearMenuPosition(menu) {
	menu.removeAttribute('data-positioned');
	menu.style.removeProperty('left');
	menu.style.removeProperty('top');
}

/**
 * Displays a user avatar and single-line identity button that opens a native popover account menu.
 * Collapses to the avatar on narrow viewports, inside narrow containers, or when `compact` is set.
 * @attr {boolean} compact - Always render as a circular avatar-only trigger regardless of viewport width.
 * @fires {CustomEvent<{ open: boolean }>} site-account-toggle - Dispatched when the account popover opens or closes.
 * @markup data-avatar - Circular avatar container holding a user `<img>` or fallback SVG icon.
 * @markup data-identity - Single-line identity container holding display name and optional handle.
 * @markup data-menu-indicator - Decorative overflow icon hidden when collapsed to avatar-only mode.
 * @cssprop --site-account-surface - Trigger button background color.
 * @cssprop --site-account-surface-hover - Trigger button and menu item hover background color.
 * @cssprop --site-account-text - Primary text color for the trigger and menu items.
 * @cssprop --site-account-text-muted - Secondary text color for the optional handle line.
 * @cssprop --site-account-border - Border color for the trigger button.
 * @cssprop --site-account-radius - Corner radius for the trigger button.
 * @cssprop --site-account-font - Font family for the trigger and menu.
 * @cssprop --site-account-trigger-shadow - Box shadow applied to the trigger button.
 * @cssprop --site-account-max-inline-size - Maximum inline size of the trigger button.
 * @cssprop --site-account-avatar-size - Diameter of the circular avatar container.
 * @cssprop --site-account-avatar-bg - Background color of the avatar fallback circle.
 * @cssprop --site-account-avatar-color - Icon color of the avatar fallback SVG.
 * @cssprop --site-account-menu-surface - Background color of the popover menu panel.
 * @cssprop --site-account-menu-border - Border color of the popover menu panel.
 * @cssprop --site-account-menu-radius - Corner radius of the popover menu panel.
 * @cssprop --site-account-menu-shadow - Box shadow of the popover menu panel.
 * @cssprop --site-account-menu-width - Preferred inline size of the popover menu panel.
 */
export class SiteAccount extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {AbortController | null} */
	#positionListeners = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		this.#positionListeners?.abort();
		const { signal } = (this.#connection = new AbortController());
		const trigger = this.querySelector('button[popovertarget]') ?? this.querySelector('button');
		const menu = this.querySelector('[popover]');
		if (!(trigger instanceof HTMLButtonElement) || !(menu instanceof HTMLElement)) { return; }

		if (!menu.id) {
			generatedMenuId += 1;
			menu.id = `site-account-menu-${generatedMenuId}`;
		}
		if (trigger.getAttribute('popovertarget') !== menu.id) {
			trigger.setAttribute('popovertarget', menu.id);
		}

		const syncState = () => {
			const open = menu.matches(':popover-open');
			trigger.setAttribute('aria-expanded', String(open));
			return open;
		};
		syncState();

		menu.addEventListener('toggle', (event) => {
			const toggleEvent = /** @type {ToggleEvent} */ (event);
			const open = toggleEvent.newState === 'open' || menu.matches(':popover-open');
			trigger.setAttribute('aria-expanded', String(open));

			if (!supportsPositionArea) {
				this.#positionListeners?.abort();
				this.#positionListeners = null;
				if (open) {
					positionMenu(trigger, menu);
					const positionController = new AbortController();
					this.#positionListeners = positionController;
					const reposition = () => {
						if (menu.matches(':popover-open')) {
							positionMenu(trigger, menu);
						}
					};
					window.addEventListener('resize', reposition, { signal: positionController.signal });
					window.addEventListener('scroll', reposition, { capture: true, passive: true, signal: positionController.signal });
				} else {
					clearMenuPosition(menu);
				}
			}

			this.dispatchEvent(new CustomEvent('site-account-toggle', {
				detail: { open },
				bubbles: true,
				composed: true,
			}));
		}, { signal });

		trigger.addEventListener('keydown', (event) => {
			if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') { return; }
			event.preventDefault();
			if (!menu.matches(':popover-open') && typeof menu.showPopover === 'function') {
				menu.showPopover({ source: trigger });
			}
			const items = Array.from(menu.querySelectorAll('a[href], button:not(:disabled)'));
			const target = event.key === 'ArrowUp' ? items.at(-1) : items.at(0);
			if (target instanceof HTMLElement) { target.focus(); }
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#positionListeners?.abort();
		this.#positionListeners = null;
		this.#connection?.abort();
		this.#connection = null;
	}
}

if (!customElements.get('site-account')) {
	customElements.define('site-account', SiteAccount);
}
