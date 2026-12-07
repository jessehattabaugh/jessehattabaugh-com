import { html } from '../html.js';
import { layout } from './layout.js';

/**
 * @param {import('../routes.js').PageContext} [context]
 * @returns {import('../html.js').Raw}
 */
export const error = ({ message, social } = {}) => {
	return layout({
		title: '500 Server Error',
		social,
		body: html`
			<article>
				<h1>Something went wrong</h1>
				<p>${message ?? 'An unexpected error occurred. Please try again.'}</p>
				<p><a href="/">Back to home</a></p>
			</article>
		`,
	});
};
