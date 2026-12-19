import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';

/** @import { Group, Analytics } from '../analytics/data.js' */

const format = new Intl.NumberFormat('en-US');
const regions = new Intl.DisplayNames('en-US', { type: 'region', fallback: 'none' });

/** @param {string} title @param {string} column @param {Group[]} rows */
function breakdown(title, column, rows) {
	const captionId = `analytics-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
	return html`<div data-table-wrap tabindex="0" role="region" aria-labelledby="${captionId}"><table>
		<caption id="${captionId}">${title}</caption>
		<thead><tr><th scope="col">${column}</th><th scope="col">Page views</th></tr></thead>
		<tbody>${rows.map(({ dimensions: { label }, count }) => { return html`
			<tr><th scope="row">${column === 'Country' && /^[A-Z]{2}$/.test(label) ? regions.of(label) ?? label : label || 'Unknown'}</th>
			<td>${format.format(count)}</td></tr>`; })}</tbody>
	</table></div>`;
}

/** @param {{days: number, notice?: string, report?: Analytics, views?: number}} data */
export function analyticsFragment({ days, notice, report, views = 0 }) {
	return html`<article data-analytics>
			<h1>Visitor analytics</h1>
			<search><form action="${paths.analytics}" method="get" data-target="#main" aria-label="Filter analytics">
				<label for="analytics-days">Date range</label>
				<select id="analytics-days" name="days">
					${[7, 30].map((value) => { return html`<option value="${value}" ${value === days && html`selected`}>Last ${value} days</option>`; })}
				</select>
				<button type="submit" class="btn">Apply</button>
			</form></search>
			${notice ? html`<p role="status">${notice}</p>` : html`
				<p>${format.format(views)} page views in the last ${days} days. Cloudflare samples Web Analytics data.</p>
				${views ? html`
					${breakdown('Page views by day', 'Day (UTC)', report?.days ?? [])}
					${breakdown('Top pages by views', 'Page', report?.pages ?? [])}
					${breakdown('Top countries by views', 'Country', report?.countries ?? [])}
				` : html`<p>No page views in this date range.</p>`}
			`}
		</article>`;
}

/** @param {{days: number, notice?: string, report?: Analytics, views?: number}} data */
export function analyticsPage(data) {
	return layout({
		title: 'Visitor analytics', path: paths.analytics,
		body: analyticsFragment(data),
	});
}
