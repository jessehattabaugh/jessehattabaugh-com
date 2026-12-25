import { html } from '../html.js';
import { paths } from '../routes.js';

/** Static pages omit user because they cannot know the visitor's session. Null means signed out.
 * @param {{ user?: {display_name: string} | null, returnTo?: string, trigger?: import('../html.js').Raw }} data
 */
export function siteAccount({ user, returnTo = paths.messages, trigger }) {
	const actions = html`
		${user === null
			? html`<a href="${paths.login}?returnTo=${encodeURIComponent(returnTo)}">Sign in</a>`
			: html`<a href="${paths.profile}?returnTo=${encodeURIComponent(returnTo)}">Your account</a>`}
		${user && html`<form method="post" action="${paths.logout}" aria-label="Sign out" data-no-enhance><input type="hidden" name="returnTo" value="${returnTo}" /><button type="submit">Sign out</button></form>`}`;
	if (trigger) {
		return html`<site-account><nav aria-label="Site account">
			<button type="button" popovertarget="account-menu" aria-label="Account menu for ${user?.display_name ?? 'signed-out visitor'}">${trigger}</button>
			<div popover id="account-menu">
				${actions}
				<a href="${paths.home}">Back to jessehattabaugh.com</a>
			</div>
		</nav></site-account>`;
	}
	return html`<site-account><nav aria-label="Site account">
		<a href="${paths.home}" aria-label="Jesse Hattabaugh home"><img src="${paths.siteIcon}" alt="" width="36" height="36" /></a>
		${user && html`<p>Signed in as ${user.display_name}.</p>`}
		${user === null && html`<span>Signed out</span>`}
		${actions}
	</nav></site-account>`;
}

/** @param {{ returnTo?: string, label: string, explanation?: string, button?: boolean }} data */
export function signInLink({ returnTo = paths.messages, label, explanation = '', button = false }) {
	return html`<email-sign-in><p><a href="${paths.login}?returnTo=${encodeURIComponent(returnTo)}" ${button && html`data-button`}>${label}</a>${explanation}</p></email-sign-in>`;
}

/** @param {{ user?: {display_name: string} | null, email?: string, canRegister?: boolean, canUpdateEmail?: boolean, canSetup?: boolean, setupToken?: string, returnTo?: string }} data */
export function accountSettings({ user, email = '', canRegister, canUpdateEmail, canSetup, setupToken, returnTo = paths.messages }) {
	return html`<account-settings>
				${canSetup && html`
					<details${setupToken !== undefined && html` open`}><summary>Set up the site owner</summary>
						<form method="post" action="${paths.setup}" aria-label="Set up site owner" data-target="#main">
							<input type="hidden" name="returnTo" value="${returnTo}" />
							<label for="setup-token">Owner setup token</label>
							<input id="setup-token" name="setupToken" type="password" autocomplete="off" enterkeyhint="done" required
								${setupToken !== undefined && html`value="${setupToken}" aria-invalid="true" aria-describedby="auth-error"`} />
							<button type="submit" class="btn">Become site owner</button>
						</form>
					</details>`}
		${user && canRegister && html`<form method="post" action="${paths.registerBegin}" aria-label="Add a passkey" data-passkey="register" data-complete="${paths.registerComplete}" data-no-enhance hidden>
			<input type="hidden" name="returnTo" value="${returnTo}" />
			<button type="submit" class="btn btn--outline">Add a passkey</button>
		</form>`}
		${user && canUpdateEmail && html`<details><summary>Recovery email</summary>
			<p id="recovery-email-hint">Confirm an email address to sign in to all apps on another device.</p>
			<form method="post" action="${paths.profile}" data-no-enhance aria-label="Recovery email">
				<input type="hidden" name="returnTo" value="${returnTo}" />
				<label for="recovery-email">Recovery email</label>
				<input id="recovery-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-describedby="recovery-email-hint" required value="${email}" />
				<button type="submit" class="btn">Confirm recovery email</button>
			</form>
		</details>`}
		<p role="status" aria-label="Account features" data-auth-status></p>
	</account-settings>`;
}
