(() => {
	window.addEventListener('pagereveal', (event) => {
		let launchedAt;
		try {
			launchedAt = sessionStorage.getItem('jessages-launch');
			sessionStorage.removeItem('jessages-launch');
		} catch {
			return;
		}
		const timestamp = launchedAt ? Number(launchedAt) : NaN;
		if (!Number.isFinite(timestamp) || Date.now() - timestamp > 5000) {
			return;
		}
		const reveal = /** @type {Event & { viewTransition?: { types?: { add(type: string): void } } | null }} */ (event);
		const nav = /** @type {{ activation?: { navigationType?: string } } | undefined} */ (
			/** @type {Window & { navigation?: unknown }} */ (window).navigation
		);
		if (!reveal.viewTransition || nav?.activation?.navigationType === 'traverse') {
			return;
		}
		reveal.viewTransition.types?.add('jessages-launch');
	});
})();
