/** Enhance server-rendered Jessages; never remove the baseline. */
import { parseHTML } from '../../enhance/fragments.js';
import { setupPushForm } from '../../enhance/push.js';
import { registerAppWorker } from '../../enhance/worker.js';

const registration = registerAppWorker();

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
		const parsed = parseHTML(await response.text());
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

/** Progressively enhance Share disclosures with the Web Share API and copy-link fallback. */
function enhanceShareMenus() {
	for (const details of document.querySelectorAll('details[data-share]')) {
		if (!(details instanceof HTMLDetailsElement) || details.dataset.shareReady) { continue; }
		details.dataset.shareReady = 'true';
		const summary = details.querySelector('summary');
		const copyButton = details.querySelector('button[data-copy-link]');
		if (copyButton instanceof HTMLButtonElement && navigator.clipboard?.writeText) {
			copyButton.hidden = false;
			copyButton.addEventListener('click', async () => {
				const url = copyButton.dataset.copyLink ?? '';
				const status = document.querySelector('[data-browser-status]');
				try {
					await navigator.clipboard.writeText(url);
					copyButton.setAttribute('aria-label', 'Link copied');
					if (status) { status.textContent = 'Post link copied to clipboard.'; }
				} catch {
					if (status) { status.textContent = 'Could not copy link.'; }
				}
			});
		}
		if (summary && typeof navigator.share === 'function') {
			summary.addEventListener('click', async (event) => {
				if (details.open) { return; }
				event.preventDefault();
				const title = details.dataset.shareTitle ?? 'Jessages';
				const text = details.dataset.shareText ?? '';
				const url = details.dataset.shareUrl ?? location.href;
				try {
					await navigator.share({ title, text, url });
				} catch (error) {
					// If the user dismissed the share sheet, leave closed; otherwise fall back to links.
					if (!(error instanceof DOMException && error.name === 'AbortError')) {
						details.setAttribute('open', '');
					}
				}
			});
		}
	}
}

/** Show a local preview thumbnail before uploading a photo or video. */
function enhanceComposerPreviews() {
	for (const form of document.querySelectorAll('form[data-composer]')) {
		if (!(form instanceof HTMLFormElement) || form.dataset.previewReady) { continue; }
		form.dataset.previewReady = 'true';
		const input = form.querySelector('input[type="file"][name="media"]');
		const container = form.querySelector('[data-media-preview]');
		if (!(input instanceof HTMLInputElement) || !(container instanceof HTMLElement)) { continue; }
		let objectUrl = '';
		input.addEventListener('change', () => {
			if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = ''; }
			container.replaceChildren();
			const file = input.files?.[0];
			if (!file) { container.hidden = true; return; }
			objectUrl = URL.createObjectURL(file);
			if (file.type.startsWith('video/')) {
				const video = document.createElement('video');
				video.src = objectUrl;
				video.controls = true;
				video.muted = true;
				video.playsInline = true;
				container.append(video);
				container.hidden = false;
			} else if (file.type.startsWith('image/')) {
				const img = document.createElement('img');
				img.src = objectUrl;
				img.alt = 'Selected media preview';
				container.append(img);
				container.hidden = false;
			} else {
				container.hidden = true;
			}
		});
	}
}

/** Upgrade the compose dialog to a true modal and keep invoker buttons working without native `commandfor`. */
function enhanceComposeDialog() {
	const dialog = document.querySelector('dialog#compose-dialog');
	if (!(dialog instanceof HTMLDialogElement)) { return; }
	if (dialog.open && !dialog.matches(':modal')) {
		dialog.close();
		dialog.showModal();
	}
	if (dialog.open) { dialog.querySelector('textarea')?.focus(); }
	if ('commandForElement' in HTMLButtonElement.prototype || dialog.dataset.commandsReady) { return; }
	dialog.dataset.commandsReady = 'true';
	document.addEventListener('click', (event) => {
		const button = event.target instanceof Element ? event.target.closest('button[commandfor="compose-dialog"]') : null;
		if (!button) { return; }
		if (button.getAttribute('command') === 'close') { dialog.close(); }
		else if (!dialog.open) { dialog.showModal(); }
	});
}

function initialize() {
	for (const form of document.querySelectorAll('form[data-push]')) {
		if (form instanceof HTMLFormElement) { setupPushForm(form, registration); }
	}
	enhanceShareMenus();
	enhanceComposerPreviews();
	enhanceComposeDialog();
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
