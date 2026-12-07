import { html } from '../../shared/html.js';
import { layout } from '../../shared/templates/layout.js';

/**
 * @param {import('../../shared/routes.js').PageContext} [context]
 * @returns {import('../../shared/html.js').Raw}
 */
export const notFound = ({ social } = {}) => {
	return layout({
		title: '404 Not Found',
		social,
		body: html`
			<article>
				<h1>Page not found</h1>
				<p>There's nothing at this URL.</p>
				<p><a href="/">Back to home</a></p>
			</article>
		`,
	});
};
