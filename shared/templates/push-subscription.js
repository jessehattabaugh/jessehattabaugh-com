import { html } from '../html.js';
import { paths } from '../routes.js';

/**
 * Shared server-rendered light DOM for `<push-subscription>` across push-enabled apps.
 * Keeps the form and fallback unavailable notice in one template so apps stay consistent.
 * @param {{ action: string, returnTo: string, vapidPublicKey: string, label: string }} data
 */
export function pushSubscription({ action, returnTo, vapidPublicKey, label }) {
	return html`<push-subscription>
		<form method="post" action="${action}" data-return="${returnTo}" data-push data-key="${vapidPublicKey}" data-no-enhance hidden>
			<button type="submit" class="btn btn--outline" aria-pressed="false">${label}</button>
		</form>
		<div role="status" data-push-unavailable hidden>
			<p>Your browser doesn’t allow push notifications.</p>
			<p><a href="${paths.notifications}" data-push-instructions>How to enable push notifications in your browser</a></p>
		</div>
	</push-subscription>`;
}
