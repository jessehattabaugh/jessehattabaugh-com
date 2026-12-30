import { html } from '../../shared/html.js';
import { layout } from '../../shared/templates/layout.js';
import { paths } from '../../shared/routes.js';
import { accountSettings } from '../../shared/templates/account.js';

/**
 * @typedef {'email' | 'email-name' | 'check-email' | 'passkey-email' | 'passkey-register-new' | 'passkey-register-existing'} LoginStep
 * @typedef {object} AuthData
 * @property {'login' | 'verify' | 'profile'} [screen]
 * @property {boolean} [canSetup]
 * @property {LoginStep} [step]
 * @property {{display_name: string} | null} [user]
 * @property {string} [error]
 * @property {string} [notice]
 * @property {string} [token]
 * @property {string} [purpose]
 * @property {string} [returnTo]
 * @property {{name?: string, email?: string, setupToken?: string, codeDigits?: string[]}} [values]
 */

/** @param {AuthData} data */
function heading(data) {
	if (data.screen === 'verify') { return 'Confirm your email'; }
	if (data.screen === 'profile') { return 'Your account'; }
	return 'Sign in';
}

/** @param {AuthData} data */
function content(data) {
	const { screen = 'login', step = 'email', values = {}, returnTo = paths.messages } = data;
	if (step === 'check-email') {
		const digits = Array.from({ length: 6 }, (_, index) => { return values.codeDigits?.[index] ?? ''; });
		const describedBy = data.error ? 'code-hint auth-error' : 'code-hint';
		return html`
			<form method="post" action="${paths.verify}" aria-label="Verify email code" data-no-enhance>
				<input type="hidden" name="returnTo" value="${returnTo}" />
				<email-code-input>
					<fieldset>
						<legend>Email code</legend>
						<p id="code-hint">Enter or paste the 6-digit code from your email. It expires in 15 minutes and works once.</p>
						<div data-code-fields>
							${digits.map((digit, index) => {
								const number = index + 1;
								return html`<input
									id="email-code-${number}"
									name="code"
									type="text"
									inputmode="numeric"
									pattern="[0-9]"
									maxlength="1"
									autocomplete="${index === 0 ? 'one-time-code' : 'off'}"
									autocapitalize="none"
									autocorrect="off"
									spellcheck="false"
									enterkeyhint="${index === 5 ? 'done' : 'next'}"
									aria-label="Digit ${number} of 6"
									aria-describedby="${describedBy}"
									${index === 0 && html`autofocus`}
									${data.error && html`aria-invalid="true"`}
									required
									value="${digit}"
								/>`;
							})}
						</div>
					</fieldset>
				</email-code-input>
				<button type="submit" class="btn">Use code</button>
			</form>
			<p><a href="${paths.login}?returnTo=${encodeURIComponent(returnTo)}">Request a new sign-in code</a></p>
		`;
	}
	if (screen === 'profile') { return accountSettings({ user: data.user, email: values.email, canSetup: data.canSetup, setupToken: values.setupToken, canRegister: true, canUpdateEmail: true, returnTo }); }
	if (screen === 'verify') {
		if (!data.token) { return html`<a href="${paths.login}">Request a new sign-in code</a>`; }
		let instruction = 'Confirm your email address to sign in to my apps in this browser.';
		if (data.purpose === 'passkey-link') {
			instruction = 'Only confirm if you just created this passkey. Confirming lets anyone with that passkey sign in to your account.';
		} else if (data.purpose === 'profile') {
			instruction = 'Confirm this change only if you asked to use this address as your recovery email.';
		}
		return html`<p>${instruction}</p>
		<form method="post" action="${paths.verify}" aria-label="Confirm email" data-no-enhance>
			<input type="hidden" name="token" value="${data.token}" />
			<button type="submit" class="btn">Confirm email</button>
		</form>`;
	}
	if (step === 'email-name') {
		return html`
			<p>I don’t have an account for <strong>${values.email ?? ''}</strong> yet. What name should I put on your messages? Enter it below and I’ll email you a sign-in code.</p>
			<email-sign-in>
				<form method="post" action="${paths.login}" data-target="#main" aria-label="Email sign-in">
					<input type="hidden" name="returnTo" value="${returnTo}" />
					<input type="hidden" name="email" value="${values.email ?? ''}" />
					<label for="login-name">Name</label>
					<input id="login-name" name="name" autocomplete="name" maxlength="100" enterkeyhint="done"${data.error && html` aria-invalid="true" aria-describedby="auth-error"`} required value="${values.name ?? ''}" />
					<button type="submit" class="btn">Email me a sign-in code</button>
				</form>
				<p><a href="${paths.login}?returnTo=${encodeURIComponent(returnTo)}" data-target="#main">Use a different email</a></p>
			</email-sign-in>
		`;
	}
	if (step === 'passkey-email') {
		return html`
			<p>No valid passkey was found. Enter your email address to set up a passkey.</p>
			<email-sign-in>
				<form method="post" action="${paths.login}" data-target="#main" aria-label="Passkey email">
					<input type="hidden" name="returnTo" value="${returnTo}" />
					<input type="hidden" name="mode" value="passkey" />
					<label for="login-email">Email</label>
					<input id="login-email" name="email" type="email" inputmode="email" autocomplete="username webauthn" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next"${data.error && html` aria-invalid="true" aria-describedby="auth-error"`} required value="${values.email ?? ''}" />
					<button type="submit" class="btn">Continue</button>
				</form>
				<p><a href="${paths.login}?returnTo=${encodeURIComponent(returnTo)}" data-target="#main">Use email sign-in instead</a></p>
			</email-sign-in>
		`;
	}
	if (step === 'passkey-register-new') {
		return html`
			<p>I don’t have an account for <strong>${values.email ?? ''}</strong> yet. Enter the name you want on your messages and create a passkey. I’ll email you a code to verify your address before you can send a message.</p>
			<email-sign-in>
				<form method="post" action="${paths.registerBegin}" data-passkey="register" data-complete="${paths.registerComplete}" data-no-enhance hidden aria-label="Create passkey">
					<input type="hidden" name="returnTo" value="${returnTo}" />
					<input type="hidden" name="email" value="${values.email ?? ''}" />
					<label for="login-name">Name</label>
					<input id="login-name" name="name" autocomplete="name" maxlength="100" enterkeyhint="done"${data.error && html` aria-invalid="true" aria-describedby="auth-error"`} required value="${values.name ?? ''}" />
					<button type="submit" class="btn">Create passkey</button>
				</form>
				<p role="status" aria-label="Account features" data-auth-status></p>
				<p><a href="${paths.login}?returnTo=${encodeURIComponent(returnTo)}" data-target="#main">Use email sign-in instead</a></p>
			</email-sign-in>
		`;
	}
	if (step === 'passkey-register-existing') {
		return html`
			<p>Create a passkey for <strong>${values.email ?? ''}</strong>. I’ll email you a code to confirm that you want to add this passkey to your account.</p>
			<email-sign-in>
				<form method="post" action="${paths.registerBegin}" data-passkey="register" data-complete="${paths.registerComplete}" data-no-enhance hidden aria-label="Create passkey">
					<input type="hidden" name="returnTo" value="${returnTo}" />
					<input type="hidden" name="email" value="${values.email ?? ''}" />
					<button type="submit" class="btn">Create passkey</button>
				</form>
				<p role="status" aria-label="Account features" data-auth-status></p>
				<p><a href="${paths.login}?returnTo=${encodeURIComponent(returnTo)}" data-target="#main">Use email sign-in instead</a></p>
			</email-sign-in>
		`;
	}
	return html`
			<p id="signin-instructions">Enter your email address and I’ll send you a sign-in code. If you’ve sent me a message before, use the same address so you can pick up where you left off.</p>
			<email-sign-in>
				<form method="post" action="${paths.login}" data-target="#main" aria-label="Email sign-in">
					<input type="hidden" name="returnTo" value="${returnTo}" />
					<label for="login-email">Email</label>
					<input id="login-email" name="email" type="email" inputmode="email" autocomplete="username webauthn" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" autofocus aria-describedby="${data.error ? 'signin-instructions auth-error' : 'signin-instructions'}"${data.error && html` aria-invalid="true"`} required value="${values.email ?? ''}" />
					<button type="submit" class="btn">Email me a sign-in code</button>
				</form>
				<p><a href="${paths.login}?checkEmail=1&amp;returnTo=${encodeURIComponent(returnTo)}" data-target="#main">I already have a code</a></p>
				<form method="post" action="${paths.loginBegin}" aria-label="Passkey sign-in" data-passkey="login" data-complete="${paths.loginComplete}" data-fallback="${paths.login}?mode=passkey&returnTo=${encodeURIComponent(returnTo)}" data-no-enhance hidden>
					<input type="hidden" name="returnTo" value="${returnTo}" />
					<button type="submit" class="btn btn--outline">Sign in with a passkey</button>
				</form>
				<p role="status" aria-label="Account features" data-auth-status></p>
			</email-sign-in>
	`;
}

/** @param {AuthData} data */
export function authFragment(data = {}) {
	return html`<article data-auth class="card">
		<h1>${heading(data)}</h1>
		${data.error && html`<p id="auth-error" role="alert">${data.error}</p>`}
		${data.notice && html`<p role="status">${data.notice}</p>`}
		${content(data)}
	</article>`;
}

/** @param {AuthData} data */
export function authPage(data = {}) {
	return layout({ title: heading(data),
		path: ({ verify: paths.verify, profile: paths.profile, login: paths.login })[data.screen ?? 'login'],
		// Confirmation URLs carry a one-time token. Subsequent pages can run Web Analytics.
		head: data.screen === 'verify' ? html`<meta name="referrer" content="strict-origin" />` : undefined,
		user: data.user, body: authFragment(data),
	});
}
