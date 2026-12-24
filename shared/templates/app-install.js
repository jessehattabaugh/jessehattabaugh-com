import { html } from '../html.js';
import { paths } from '../routes.js';

/** @param {{ href?: string, label?: string }} [options] */
export function appInstall({ href = paths.install, label = 'Install app' } = {}) {
	return html`<app-install><install><a href="${href}" data-install-instructions>${label}</a></install><button type="button" data-install hidden>${label}</button></app-install>`;
}
