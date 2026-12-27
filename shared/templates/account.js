import { html } from '../html.js';
import { paths } from '../routes.js';

/** Static pages omit user because they cannot know the visitor's session. Null means signed out.
 * @param {{ user?: { display_name: string, email?: string | null, avatar?: string } | null, returnTo?: string, menuId?: string, navLabel?: string, compact?: boolean }} data
 */
export function siteAccount({ user, returnTo = paths.messages, menuId = 'account-menu', navLabel = 'Site account', compact = false }) {
	const isStatic = user === undefined;
	let displayName = 'Signed out';
	if (user) {
		displayName = user.display_name;
	} else if (isStatic) {
		displayName = 'Your account';
	}
	const handle = user?.email?.split('@')[0];
	const ariaLabel = isStatic ? 'Account menu' : `Account menu for ${user?.display_name ?? 'signed-out visitor'}`;
	const avatar = user?.avatar
		? html`<img src="${user.avatar}" alt="" width="40" height="40" referrerpolicy="no-referrer" />`
		: html`<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><use href="${paths.siteAccount}icons.svg#account" /></svg>`;
	const actions = html`
		${user === null
			? html`<a href="${paths.login}?returnTo=${encodeURIComponent(returnTo)}">Sign in</a>`
			: html`<a href="${paths.profile}?returnTo=${encodeURIComponent(returnTo)}">Your account</a>`}
		${user && html`<form method="post" action="${paths.logout}" aria-label="Sign out" data-no-enhance><input type="hidden" name="returnTo" value="${returnTo}" /><button type="submit">Sign out</button></form>`}`;
	return html`<site-account${compact && html` compact`}><nav aria-label="${navLabel}">
		<button type="button" popovertarget="${menuId}" aria-label="${ariaLabel}">
			<span data-avatar>${avatar}</span>
			<span data-identity>
				<strong>${displayName}</strong>
				${handle && html`<span>@${handle}</span>`}
			</span>
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" data-menu-indicator><use href="${paths.siteAccount}icons.svg#more" /></svg>
		</button>
		<div popover id="${menuId}">
			${actions}
			<a href="${paths.home}">Back to jessehattabaugh.com</a>
		</div>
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
