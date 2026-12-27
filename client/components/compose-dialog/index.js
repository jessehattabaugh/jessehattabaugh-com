/** Modal compose dialog with reply-context preview, light-dismiss fallback, and URL history cleanup. */

/**
 * Reuse the server-rendered preview, copying only non-interactive post content.
 * @param {HTMLElement} context
 * @param {Element} [article]
 */
function updateReplyContext(context, article) {
	context.hidden = !article;
	const avatar = article?.querySelector('[data-post-avatar] > :first-child')?.cloneNode(true);
	if (avatar instanceof HTMLImageElement) { avatar.removeAttribute('loading'); }
	context.querySelector('[data-post-avatar]')?.replaceChildren(...(avatar ? [avatar] : []));

	const author = article?.querySelectorAll('header strong, header [data-badge="admin"], header relative-time, header time:not(relative-time time)') ?? [];
	context.querySelector('header')?.replaceChildren(...Array.from(author, (node) => { return node.cloneNode(true); }));
	const name = article?.querySelector('header strong')?.textContent?.trim();
	context.querySelector('[data-replying-to] strong')?.replaceChildren(name || 'this post');
	const body = article?.querySelector('[data-post-body]')?.textContent;
	context.querySelector('[data-reply-context-body]')?.replaceChildren(body ?? '');

	const media = context.querySelector('[data-reply-context-media]');
	const image = article?.querySelector('figure[data-media="image"] img')?.cloneNode(true);
	const video = article?.querySelector('figure[data-media="video"]');
	if (image instanceof HTMLImageElement) {
		image.removeAttribute('loading');
		media?.replaceChildren(image);
	} else if (video) {
		const caption = video.querySelector('figcaption')?.textContent?.trim();
		media?.replaceChildren(caption ? `Video attachment: ${caption}` : 'Video attachment');
	} else {
		media?.replaceChildren();
	}
	return name;
}

/**
 * Clear inline validation errors shown inside the compose modal when switching modes or target posts.
 * @param {HTMLDialogElement} dialog
 */
function clearDialogErrors(dialog) {
	dialog.querySelector('#compose-error, [data-form-error]')?.remove();
	const clientError = dialog.querySelector('[data-client-error]');
	if (clientError instanceof HTMLElement) {
		clientError.textContent = '';
		clientError.hidden = true;
	}
	const textarea = dialog.querySelector('textarea');
	if (textarea instanceof HTMLTextAreaElement) {
		textarea.removeAttribute('aria-invalid');
		const hint = dialog.querySelector('[data-hint][id]');
		if (hint?.id) { textarea.setAttribute('aria-describedby', hint.id); }
		else { textarea.removeAttribute('aria-describedby'); }
	}
}

/**
 * Upgrades a server-rendered compose `<dialog>` to a true modal and intercepts open, reply, and close links.
 * Dispatches `compose-open` before displaying so consumer apps can customize labels, hints, and mode-specific fields.
 * @attr {string} [scope] - Optional CSS selector for the click delegation container. Defaults to the nearest `[data-messages]`, `[data-rainbow]`, or `main` ancestor, falling back to `document`.
 * @attr {string} [compose-title] - Default dialog heading applied when opening in compose mode.
 * @attr {string} [reply-title] - Default dialog heading applied when opening in reply mode.
 * @attr {string} [compose-submit] - Default submit button label applied when opening in compose mode.
 * @attr {string} [reply-submit] - Default submit button label applied when opening in reply mode.
 * @fires {CustomEvent<{ mode: 'compose' | 'reply', postId: string, senderName: string | undefined, trigger: HTMLAnchorElement | null, article: Element | null, dialog: HTMLDialogElement }>} compose-open - Bubbles and is composed. Dispatched right before the modal opens so apps can adjust labels and mode-specific controls.
 * @fires {CustomEvent<{ dialog: HTMLDialogElement }>} compose-close - Bubbles and is composed. Dispatched when the modal closes.
 * @markup data-compose-trigger - Link opening the compose modal for a new post or message.
 * @markup data-reply-trigger - Post action link opening the compose modal prefilled with the target post context.
 * @markup data-reply-context - Container inside the dialog displaying the post being replied to.
 * @markup data-dialog-close - Link inside the dialog closing the modal and clearing `?compose=1` or `?replyTo=` from the URL.
 * @cssprop --compose-dialog-surface - Modal background color.
 * @cssprop --compose-dialog-text - Modal text color.
 * @cssprop --compose-dialog-border - Modal border and header divider color.
 * @cssprop --compose-dialog-muted - Secondary text color for reply previews and tooltips.
 * @cssprop --compose-dialog-accent - Accent color for reply triggers and focus indicators.
 * @cssprop --compose-dialog-accent-subtle - Hover tint behind reply trigger icons.
 */
export class ComposeDialog extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		const dialog = this.querySelector('dialog');
		if (!(dialog instanceof HTMLDialogElement)) { return; }
		const openedOnLoad = dialog.open;
		const initialReplyTo = new URL(location.href).searchParams.get('replyTo');
		if (dialog.open && !dialog.matches(':modal')) {
			dialog.close();
			dialog.showModal();
		}
		if (dialog.open) { dialog.querySelector('textarea')?.focus(); }
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		const scopeSelector = (this.getAttribute('scope') ?? '').trim();
		const scope = (scopeSelector ? this.closest(scopeSelector) ?? document.querySelector(scopeSelector) : null)
			?? this.closest('[data-messages], [data-rainbow], main')
			?? document;

		/** @param {{ trigger: HTMLAnchorElement, article: Element, postId: string }} [reply] */
		const openComposer = (reply) => {
			const context = dialog.querySelector('[data-reply-context]');
			const senderName = context instanceof HTMLElement ? updateReplyContext(context, reply?.article) : undefined;
			const mode = reply ? 'reply' : 'compose';
			clearDialogErrors(dialog);
			const title = dialog.querySelector('[data-dialog-title], #compose-dialog-title');
			const defaultTitle = this.getAttribute(reply ? 'reply-title' : 'compose-title');
			if (title && defaultTitle) { title.textContent = defaultTitle; }
			const form = dialog.querySelector('form[data-composer]');
			if (form instanceof HTMLFormElement) {
				const fields = {
					replyTo: reply?.postId ?? '',
					returnTo: reply?.trigger.dataset.replyReturn ?? 'feed',
					returnPostId: reply?.trigger.dataset.replyReturnPost ?? '',
				};
				for (const [name, value] of Object.entries(fields)) {
					const input = form.elements.namedItem(name);
					if (input instanceof HTMLInputElement) { input.value = value; }
				}
				const submit = form.querySelector('[data-composer-submit]');
				const defaultSubmit = this.getAttribute(reply ? 'reply-submit' : 'compose-submit');
				if (submit && defaultSubmit) { submit.textContent = defaultSubmit; }
			}
			this.dispatchEvent(new CustomEvent('compose-open', {
				detail: {
					mode,
					postId: reply?.postId ?? '',
					senderName,
					trigger: reply?.trigger ?? null,
					article: reply?.article ?? null,
					dialog,
				},
				bubbles: true,
				composed: true,
			}));
			if (!dialog.open) { dialog.showModal(); }
			const focusTarget = dialog.querySelector('textarea, input:not([type="hidden"]):not([disabled])');
			if (focusTarget instanceof HTMLElement) { focusTarget.focus(); }
		};

		scope.addEventListener('click', (event) => {
			if (!(event instanceof MouseEvent) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) { return; }
			if (!(event.target instanceof Element)) { return; }
			const replyTrigger = event.target.closest('a[data-reply-trigger]');
			if (replyTrigger instanceof HTMLAnchorElement) {
				const article = replyTrigger.closest('article[data-post]');
				const postId = replyTrigger.dataset.replyTrigger;
				if (!article || !postId) { return; }
				event.preventDefault();
				openComposer({ trigger: replyTrigger, article, postId });
				return;
			}
			const opener = event.target.closest('a[data-compose-trigger]');
			if (opener instanceof HTMLAnchorElement) {
				event.preventDefault();
				openComposer();
				return;
			}
			const closer = event.target.closest('a[data-dialog-close]');
			if (closer instanceof HTMLAnchorElement && this.contains(closer)) {
				event.preventDefault();
				if (closer.getAttribute('aria-disabled') !== 'true') { dialog.close(); }
			}
		}, { signal });

		if (!('closedBy' in HTMLDialogElement.prototype)) {
			/** @param {PointerEvent} e */
			const outside = (e) => {
				const r = dialog.getBoundingClientRect();
				return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
			};
			let pressedOutside = false;
			dialog.addEventListener('pointerdown', (e) => {
				pressedOutside = e.target === dialog && outside(e);
			}, { signal });
			dialog.addEventListener('pointerup', (e) => {
				const closer = dialog.querySelector('a[data-dialog-close]');
				if (pressedOutside && outside(e) && closer?.getAttribute('aria-disabled') !== 'true') {
					dialog.close();
				}
				pressedOutside = false;
			}, { signal });
		}

		dialog.addEventListener('close', () => {
			if (dialog.open) { return; }
			this.dispatchEvent(new CustomEvent('compose-close', {
				detail: { dialog },
				bubbles: true,
				composed: true,
			}));
			if (openedOnLoad) {
				const matchingReply = initialReplyTo
					? scope.querySelector(`a[data-reply-trigger="${CSS.escape(initialReplyTo)}"]`)
					: null;
				const trigger = matchingReply ?? scope.querySelector('a[data-compose-trigger]');
				if (trigger instanceof HTMLElement) { trigger.focus(); }
			}
			const { searchParams } = new URL(location.href);
			if (searchParams.get('compose') !== '1' && !searchParams.has('replyTo')) { return; }
			const closer = this.querySelector('a[data-dialog-close]');
			if (closer instanceof HTMLAnchorElement) {
				history.replaceState(null, '', closer.href);
			}
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}
}

if (!customElements.get('compose-dialog')) {
	customElements.define('compose-dialog', ComposeDialog);
}
