import { html } from '../html.js';
import { paths } from '../routes.js';

/**
 * Shared server-rendered light DOM for `<push-subscription>` across push-enabled apps.
 * Keeps the form and fallback unavailable notice in one template so apps stay consistent.
 * @param {{ action: string, returnTo: string, vapidPublicKey: string, label: string, icon?: import('../html.js').Raw }} data
 */
export function pushSubscription({ action, returnTo, vapidPublicKey, label, icon = html`` }) {
	return html`<push-subscription>
		<form method="post" action="${action}" data-return="${returnTo}" data-push data-key="${vapidPublicKey}" data-no-enhance hidden>
			<button type="submit" class="btn btn--outline" aria-pressed="false">${icon}<span data-label>${label}</span></button>
		</form>
		<div role="status" data-push-unavailable hidden>
			<p>Your browser doesn’t allow push notifications.</p>
			<p><a href="${paths.notifications}" data-push-instructions>${icon}<span data-label>How to enable push notifications in your browser</span></a></p>
		</div>
	</push-subscription>`;
}
