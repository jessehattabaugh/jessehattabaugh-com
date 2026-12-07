/** Enhance server-rendered Jessages; never remove the baseline. */
import { setupPushForm } from '../../enhance/push.js';

const script = document.querySelector('script[data-service-worker]');
const workerUrl = script?.getAttribute('data-service-worker');
const scope = script?.getAttribute('data-scope');
const registration = workerUrl && scope && 'serviceWorker' in navigator
	? navigator.serviceWorker.register(workerUrl, { scope, type: 'module' }).catch(() => { return null; })
	: Promise.resolve(null);

const POLL_WITHOUT_PUSH_MS = 15000;
const POLL_WITH_PUSH_MS = 60000;

// Refresh only the history; never clobber a message someone is composing.
let polling = false;
let pollTimer = 0;
let pollIntervalMs = 0;
let pushSubscribed = false;

async function refreshMessages() {
	const link = document.querySelector('a[data-poll]');
	if (!(link instanceof HTMLAnchorElement) || document.hidden || polling || !('startViewTransition' in document)) { return; }
	polling = true;
	try {
		const response = await fetch(link.href, { headers: { 'X-Fragment': 'true' } });
		if (!response.ok || response.redirected) { return; }
		const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
		const next = parsed.querySelector('ol[aria-label="Messages"]');
		const current = document.querySelector('ol[aria-label="Messages"]');
		if (!next || !current || next.innerHTML === current.innerHTML || document.querySelector('a[data-poll]')?.getAttribute('href') !== link.getAttribute('href')) { return; }
		await document.startViewTransition(() => { return current.replaceChildren(...next.childNodes); }).finished;
	} catch { /* The refresh link remains usable after a network failure. */ }
	// The polling flag prevents another refresh from acquiring this lock.
	// eslint-disable-next-line require-atomic-updates
	finally { polling = false; }
}

function syncPolling() {
	const hasThread = document.querySelector('a[data-poll]') instanceof HTMLAnchorElement;
	let targetMs = 0;
	if (!document.hidden && hasThread) {
		targetMs = pushSubscribed ? POLL_WITH_PUSH_MS : POLL_WITHOUT_PUSH_MS;
	}
	if (targetMs === pollIntervalMs) { return; }
	if (pollTimer) { clearInterval(pollTimer); pollTimer = 0; }
	pollIntervalMs = targetMs;
	if (targetMs) {
		pollTimer = window.setInterval(() => { void refreshMessages(); }, targetMs);
	}
}

async function checkPushState() {
	try {
		const reg = await registration;
		const sub = await reg?.pushManager?.getSubscription();
		pushSubscribed = Boolean(sub);
	} catch {
		pushSubscribed = false;
	}
	syncPolling();
}

function initialize() {
	for (const form of document.querySelectorAll('form[data-push]')) {
		if (form instanceof HTMLFormElement) { setupPushForm(form, registration); }
	}
	void checkPushState();
}
initialize();
document.addEventListener('fragment-loaded', initialize);
document.addEventListener('visibilitychange', () => {
	syncPolling();
	if (!document.hidden) { void refreshMessages(); }
});
if ('serviceWorker' in navigator) {
	navigator.serviceWorker.addEventListener('message', (event) => {
		if (event.data?.type === 'PUSH_RECEIVED') {
			pushSubscribed = true;
			syncPolling();
			void refreshMessages();
		}
	});
}
