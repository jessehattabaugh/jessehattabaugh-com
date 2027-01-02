import { html } from '../html.js';
import { paths } from '../routes.js';

/** @param {{ href?: string, label?: string, native?: boolean, iconSize?: number }} [options] */
export function appInstall({ href = paths.install, label = 'Install app', native = true, iconSize = 18 } = {}) {
	const icon = html`<svg viewBox="0 0 24 24" width="${iconSize}" height="${iconSize}" aria-hidden="true" focusable="false"><use href="${paths.appInstall}icons.svg#install" /></svg>`;
	const instructions = html`<a href="${href}" data-install-instructions>${icon}<span>${label}</span></a>`;
	const button = html`<button type="button" data-install hidden>${icon}<span>${label}</span></button>`;
	return native
		? html`<app-install><install>${instructions}</install>${button}</app-install>`
		: html`<app-install>${button}${instructions}</app-install>`;
}
