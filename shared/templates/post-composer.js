import { html } from '../html.js';
import { paths } from '../routes.js';

/**
 * Shared file input picker markup used inside `<post-composer>`.
 * @param {object} opts
 * @param {string} opts.prefix Unique ID prefix for the input and hint.
 * @param {string} opts.label Accessible label for the file input.
 * @param {string} opts.accept Comma-separated MIME types for the `accept` attribute.
 * @param {string} opts.hint Helper text linked via `aria-describedby`.
 * @param {boolean} [opts.compact] Render an icon-only trigger button with sr-only label and hint.
 * @param {boolean} [opts.required] Mark the file input as required.
 */
export function mediaPicker({ prefix, label, accept, hint, compact = false, required = false }) {
	const icon = html`<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><use href="${paths.postComposer}icons.svg#media" /></svg>`;
	return html`<div ${compact ? html`data-composer-tools` : html`data-composer-fields`}>
		<label for="${prefix}-media"${compact && html` data-media-trigger title="${label}"`}>${compact ? html`${icon}<span class="sr-only">${label}</span>` : label}</label>
		<input id="${prefix}-media" name="media" type="file" accept="${accept}" aria-describedby="${prefix}-media-hint" data-media-input${required && html` required`} />
		<p id="${prefix}-media-hint" ${compact ? html`class="sr-only"` : html`data-hint`}>${hint}</p>
	</div>`;
}

/**
 * Shared attachment preview, remove button, upload progress bar, and inline error region for `<post-composer>`.
 * @param {string} prefix Unique ID prefix for the progress bar and client error region.
 * @param {boolean} canAttachMedia Whether media preview and remove controls should be rendered.
 */
export function uploadFeedback(prefix, canAttachMedia) {
	return html`${canAttachMedia && html`<div data-media-preview hidden></div>
		<button type="button" class="btn btn--outline" data-remove-media hidden>Remove attachment</button>`}
		<div data-upload-progress hidden>
			<label for="${prefix}-upload-progress" data-upload-label>Uploading…</label>
			<progress id="${prefix}-upload-progress" max="100"></progress>
			<p role="status" data-upload-status></p>
		</div>
		<p id="${prefix}-client-error" role="alert" data-client-error hidden></p>`;
}
