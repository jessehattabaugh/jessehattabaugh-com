import { html } from '../../shared/html.js';
import { paths } from '../../shared/routes.js';
import { layout } from '../../shared/templates/layout.js';

/**
 * @returns {import('../../shared/html.js').Raw}
 */
export const notFound = () => {
	return layout({
		title: '404 Not Found',
		body: html`
			<article data-status-page class="card">
				<p data-eyebrow class="chip">Error 404</p>
				<h1>Page not found</h1>
				<p>Nothing lives at this URL. Either I moved it, broke a link, or you’re guessing paths for fun.</p>
				<p><a href="${paths.home}" class="btn">Back to home</a></p>
			</article>
		`,
	});
};
