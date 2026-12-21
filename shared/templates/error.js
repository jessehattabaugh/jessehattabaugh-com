import { html } from '../html.js';
import { layout } from './layout.js';

/**
 * @param {import('../routes.js').PageContext} [context]
 * @returns {import('../html.js').Raw}
 */
export const error = ({ message } = {}) => {
	return layout({
		title: '500 Server Error',
		body: html`
			<article data-status-page class="card">
				<p data-eyebrow class="chip">Error 500</p>
				<h1>Something went wrong</h1>
				<p>${message ?? 'Something broke on my end. Give it another try in a second.'}</p>
				<p><a href="/" class="btn">Back to home</a></p>
			</article>
		`,
	});
};
