import { html } from '../../shared/html.js';

/**
 * Render an accessible breadcrumb trail using an ordered list with `aria-current="page"`.
 * @param {Array<{ label: string, href: string }>} items
 */
export function breadcrumb(items) {
	return html`<nav data-breadcrumb class="meta" aria-label="Breadcrumb"><ol class="list-plain">${items.map((item, index) => {
		const isCurrent = index === items.length - 1;
		return html`<li><a href="${item.href}"${isCurrent && html` aria-current="page"`}>${item.label}</a></li>`;
	})}</ol></nav>`;
}
