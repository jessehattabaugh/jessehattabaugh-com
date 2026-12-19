import { SitupDetector, validProfile } from './motion.js';
import { registerAppWorker } from '../../enhance/worker.js';
/** @import { Profile } from './motion.js' */
/** @typedef {{continuous: boolean, interimResults: boolean, lang: string, onresult: ((event: {results: ArrayLike<ArrayLike<{transcript: string}>>}) => void) | null, onerror: (() => void) | null, onend: (() => void) | null, start(): void, abort(): void}} Recognition */
/** @typedef {Window & typeof globalThis & {webkitSpeechRecognition?: new () => Recognition, SpeechRecognition?: new () => Recognition}} SpeechWindow */

const DRAFT = 'crunch-time-draft-v1';

/**
 * Enhances Crunch Time with device-motion situp calibration and counting, spoken cues, speech commands, wake lock, and draft recovery.
 * @markup data-workout - Form owning workout style, id, reps, and submit button.
 * @markup data-motion-controls - Container revealed on upgrade to expose calibration, workout, speech, and voice controls.
 * @markup data-calibration - Status text summarizing calibration readiness.
 * @markup data-motion-status - Status text guiding posture, counting, and fallback instructions.
 * @markup data-storage-status - Warning shown when localStorage is unavailable.
 * @markup data-voice-status - Status text reporting voice recognition availability and state.
 * @markup data-cheer - Encouragement readout updated on completed repetitions.
 */
export class CrunchTime extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;
	/** @type {HTMLFormElement | null} */
	#form = null;
	/** @type {HTMLSelectElement | null} */
	#style = null;
	/** @type {HTMLInputElement | null} */
	#reps = null;
	/** @type {HTMLInputElement | null} */
	#id = null;
	/** @type {HTMLOutputElement | null} */
	#output = null;
	/** @type {HTMLElement | null} */
	#status = null;
	/** @type {HTMLElement | null} */
	#calibration = null;
	/** @type {HTMLInputElement | null} */
	#speaking = null;
	/** @type {HTMLButtonElement | null} */
	#startButton = null;
	/** @type {HTMLButtonElement | null} */
	#teachButton = null;
	/** @type {HTMLButtonElement | null} */
	#pauseButton = null;
	/** @type {HTMLButtonElement | null} */
	#stopButton = null;
	/** @type {HTMLElement | null} */
	#cheer = null;
	/** @type {'idle' | 'requesting' | 'calibrating' | 'working' | 'paused'} */
	#state = 'idle';
	/** @type {'calibrating' | 'working'} */
	#resumeState = 'working';
	/** @type {SitupDetector | null} */
	#detector = null;
	/** @type {Profile | null} */
	#profile = null;
	/** @type {Recognition | null} */
	#recognition = null;
	/** @type {WakeLockSentinel | null} */
	#wake = null;
	/** @type {AbortController | null} */
	#session = null;
	#count = 0;
	#lastSample = 0;
	#lastCue = '';
	#lastSpoken = 0;
	#watchdog = 0;

	/** @internal */
	connectedCallback() {
		const form = this.querySelector('[data-workout]');
		const output = this.querySelector('output');
		const status = this.querySelector('[data-motion-status]');
		const calibration = this.querySelector('[data-calibration]');
		const speaking = this.querySelector('[data-speaking]');
		const startButton = this.querySelector('[data-start]');
		const teachButton = this.querySelector('[data-calibrate]');
		const pauseButton = this.querySelector('[data-pause]');
		const stopButton = this.querySelector('[data-stop]');
		const listenButton = this.querySelector('[data-listen]');
		const voiceStatus = this.querySelector('[data-voice-status]');
		const cheer = this.querySelector('[data-cheer]');
		const motionControls = this.querySelector('[data-motion-controls]');
		if (!(form instanceof HTMLFormElement) || !(output instanceof HTMLOutputElement) || !(status instanceof HTMLElement)
			|| !(calibration instanceof HTMLElement) || !(speaking instanceof HTMLInputElement) || !(startButton instanceof HTMLButtonElement)
			|| !(teachButton instanceof HTMLButtonElement) || !(pauseButton instanceof HTMLButtonElement) || !(stopButton instanceof HTMLButtonElement)
			|| !(listenButton instanceof HTMLButtonElement) || !(voiceStatus instanceof HTMLElement) || !(cheer instanceof HTMLElement)
			|| !(motionControls instanceof HTMLElement)) {
			return;
		}
		const style = form.elements.namedItem('style');
		const reps = form.elements.namedItem('reps');
		const id = form.elements.namedItem('id');
		if (!(style instanceof HTMLSelectElement) || !(reps instanceof HTMLInputElement) || !(id instanceof HTMLInputElement)) {
			return;
		}

		this.#form = form;
		this.#style = style;
		this.#reps = reps;
		this.#id = id;
		this.#output = output;
		this.#status = status;
		this.#calibration = calibration;
		this.#speaking = speaking;
		this.#startButton = startButton;
		this.#teachButton = teachButton;
		this.#pauseButton = pauseButton;
		this.#stopButton = stopButton;
		this.#cheer = cheer;

		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());

		// Restore a retryable, unsaved workout without granting points until the POST.
		const draft = /** @type {{id?: string, style?: string, count?: number} | null} */ (this.#read(DRAFT));
		const saved = new URL(location.href).searchParams.get('saved');
		if (draft?.id && draft.id === saved) {
			try { localStorage.removeItem(DRAFT); } catch { /* No persistent storage. */ }
		} else if (draft && typeof draft.id === 'string' && /^[0-9a-f-]{36}$/i.test(draft.id) && ['standard', 'twist'].includes(draft.style ?? '') && Number.isInteger(draft.count) && Number(draft.count) > 0 && Number(draft.count) <= 1000) {
			id.value = draft.id;
			style.value = draft.style ?? 'standard';
			this.#count = Number(draft.count);
			reps.value = String(this.#count);
			output.value = String(this.#count);
			status.textContent = 'Your unfinished workout was restored. Review and save it before starting another.';
		}
		this.#loadProfile();
		motionControls.hidden = false;
		if (!('speechSynthesis' in window)) { speaking.checked = false; speaking.disabled = true; }
		this.#controls();

		style.addEventListener('change', () => {
			this.#loadProfile();
			if (this.#count > 0) { this.#persist(); }
		}, { signal });
		startButton.addEventListener('click', () => { void this.#begin(false); }, { signal });
		teachButton.addEventListener('click', () => { void this.#begin(true); }, { signal });
		pauseButton.addEventListener('click', () => { this.#pause(); }, { signal });
		stopButton.addEventListener('click', () => { this.#finish(); }, { signal });
		speaking.addEventListener('change', () => {
			if (!speaking.checked && 'speechSynthesis' in window) { speechSynthesis.cancel(); }
		}, { signal });
		reps.addEventListener('input', () => {
			const n = Number(reps.value);
			if (Number.isInteger(n) && n >= 0 && n <= 1000) {
				this.#count = n;
				output.value = String(n);
				this.#persist();
			}
		}, { signal });
		form.addEventListener('submit', (event) => {
			if (this.#state !== 'idle') {
				event.preventDefault();
				this.#cue('Finish your workout before saving.');
			}
		}, { signal });

		const SpeechRecognitionApi = /** @type {SpeechWindow} */ (window).SpeechRecognition ?? /** @type {SpeechWindow} */ (window).webkitSpeechRecognition;
		if (!SpeechRecognitionApi) {
			listenButton.disabled = true;
			voiceStatus.textContent = 'Voice recognition is unavailable in this browser. Use the workout buttons.';
		}
		listenButton.addEventListener('click', () => {
			if (this.#recognition) {
				this.#recognition.abort();
				this.#recognition = null;
				listenButton.textContent = 'Enable voice commands';
				voiceStatus.textContent = 'Microphone off.';
				return;
			}
			if (!SpeechRecognitionApi) { return; }
			try {
				const listener = new SpeechRecognitionApi();
				this.#recognition = listener;
				listener.lang = 'en-US';
				listener.continuous = true;
				listener.interimResults = false;
				listener.onresult = (event) => {
					if (signal.aborted || !this.isConnected) { return; }
					if (('speechSynthesis' in window && speechSynthesis.speaking) || performance.now() - this.#lastSpoken < 1500) { return; }
					const command = event.results[event.results.length - 1][0].transcript.trim().toLowerCase().replace(/[.!?]/g, '');
					if (command === 'pause' && (this.#state === 'working' || this.#state === 'calibrating')) { this.#pause(); }
					if (command === 'resume' && this.#state === 'paused') { this.#pause(); }
					if (command === 'finish' && this.#state !== 'idle') { this.#finish(); }
				};
				listener.onerror = () => {
					if (signal.aborted || !this.isConnected) { return; }
					voiceStatus.textContent = 'Speech recognition failed or microphone permission was denied. Use the buttons; try enabling voice again.';
				};
				listener.onend = () => {
					if (signal.aborted || !this.isConnected) { return; }
					if (this.#recognition === listener) {
						this.#recognition = null;
						listenButton.textContent = 'Enable voice commands';
						voiceStatus.textContent = 'Microphone stopped.';
					}
				};
				listener.start();
				listenButton.textContent = 'Disable voice commands';
				voiceStatus.textContent = 'Listening for “pause”, “resume”, or “finish”.';
			} catch {
				this.#recognition = null;
				voiceStatus.textContent = 'Microphone unavailable. Use the workout buttons.';
			}
		}, { signal });

		document.addEventListener('visibilitychange', () => {
			if (document.hidden) {
				if (this.#state !== 'idle') { this.#finish(); }
				this.#recognition?.abort();
			}
		}, { signal });
		window.addEventListener('pagehide', () => {
			this.#end();
			this.#recognition?.abort();
			if ('speechSynthesis' in window) { speechSynthesis.cancel(); }
		}, { signal });
	}

	/** @internal */
	disconnectedCallback() {
		this.#end();
		this.#recognition?.abort();
		this.#recognition = null;
		if ('speechSynthesis' in window) { speechSynthesis.cancel(); }
		this.#connection?.abort();
		this.#connection = null;
	}

	/** @param {string} key @returns {unknown} */
	#read(key) {
		try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
	}

	/** @param {string} key @param {unknown} value */
	#store(key, value) {
		try { localStorage.setItem(key, JSON.stringify(value)); } catch {
			const warning = this.querySelector('[data-storage-status]');
			if (warning instanceof HTMLElement) {
				warning.hidden = false;
				warning.textContent = 'Device storage is unavailable. Keep this page open and save before leaving; calibration will need repeating next visit.';
			}
		}
	}

	#persist() {
		if (!this.#id || !this.#style) { return; }
		this.#store(DRAFT, { id: this.#id.value, style: this.#style.value, count: this.#count });
	}

	#loadProfile() {
		if (!this.#style || !this.#calibration) { return; }
		const saved = this.#read(`crunch-time-profile-${this.#style.value}`);
		this.#profile = validProfile(saved, this.#style.value) ? saved : null;
		this.#calibration.textContent = this.#profile
			? 'Your 3-example calibration is ready. Retrain whenever your grip or movement changes.'
			: 'Train Mochi with 3 example situps before automatic counting.';
	}

	/** @param {string} text */
	#say(text) {
		if (document.hidden || !this.#speaking?.checked || !('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) { return; }
		try {
			this.#lastSpoken = performance.now();
			speechSynthesis.cancel();
			const utterance = new SpeechSynthesisUtterance(text);
			utterance.lang = 'en-US';
			utterance.rate = 1.05;
			speechSynthesis.speak(utterance);
		} catch { /* Visible cues always remain available. */ }
	}

	/** @param {string} text */
	#cue(text) {
		if (this.#status) { this.#status.textContent = text; }
		if (this.#lastCue !== text) { this.#lastCue = text; this.#say(text); }
	}

	#controls() {
		if (!this.#form || !this.#style || !this.#reps || !this.#startButton || !this.#teachButton || !this.#pauseButton || !this.#stopButton) { return; }
		const running = this.#state !== 'idle';
		this.#style.disabled = running;
		this.#reps.readOnly = running;
		this.#startButton.disabled = running;
		this.#teachButton.disabled = running;
		this.#stopButton.disabled = !running;
		this.#pauseButton.disabled = this.#state === 'idle' || this.#state === 'requesting';
		this.#pauseButton.textContent = this.#state === 'paused' ? 'Resume workout' : 'Pause workout';
		// Avoid saving mid-rep or disabled style controls disappearing from POST.
		const submit = this.#form.querySelector('[type="submit"]');
		if (submit instanceof HTMLButtonElement) { submit.disabled = running; }
	}

	#stopWatchdog() {
		if (this.#watchdog) { window.clearInterval(this.#watchdog); this.#watchdog = 0; }
	}

	#end() {
		this.#session?.abort();
		this.#session = null;
		this.#state = 'idle';
		this.#stopWatchdog();
		this.#detector = null;
		this.#controls();
		if (this.#wake) { void this.#wake.release().catch(() => {}); this.#wake = null; }
	}

	#startWatchdog() {
		if (this.#watchdog) { return; }
		this.#watchdog = window.setInterval(() => {
			if ((this.#state === 'working' || this.#state === 'calibrating') && performance.now() - this.#lastSample > 5000) {
				this.#end();
				this.#cue('No motion data arrived. Sensors may be unavailable or blocked; use manual logging or try again.');
			}
		}, 1000);
	}

	#finish() {
		this.#end();
		this.#cue(this.#count ? `Great work! ${this.#count} situps. Review your count and save your workout.` : 'Workout finished. You can enter a manual count below.');
	}

	#pause() {
		if (this.#state === 'working' || this.#state === 'calibrating') {
			this.#resumeState = this.#state;
			this.#state = 'paused';
			this.#stopWatchdog();
			this.#detector?.reset();
			this.#controls();
			this.#cue('Paused. Recline before you resume.');
		} else if (this.#state === 'paused') {
			this.#state = this.#resumeState;
			this.#lastSample = performance.now();
			this.#startWatchdog();
			this.#detector?.reset();
			this.#controls();
			this.#cue('Recline and hold still for 3 seconds to resume.');
		}
	}

	/** @param {DeviceMotionEvent} event */
	#sample = (event) => {
		const raw = event.accelerationIncludingGravity;
		if (!raw || typeof raw.x !== 'number' || typeof raw.y !== 'number' || typeof raw.z !== 'number'
			|| !Number.isFinite(raw.x) || !Number.isFinite(raw.y) || !Number.isFinite(raw.z)) { return; }
		this.#lastSample = performance.now();
		if (this.#state === 'working' || this.#state === 'calibrating') { this.#detector?.sample(event); }
	};

	/** @param {boolean} calibrating */
	async #begin(calibrating) {
		if (this.#state !== 'idle' || !this.#style || !this.#reps || !this.#output || !this.#status || !this.#calibration || !this.#cheer) { return; }
		if (this.#count > 0) { this.#cue('Save your current workout before starting a new one.'); return; }
		if (!calibrating && !this.#profile) { this.#cue('Teach Mochi 3 example situps first.'); return; }
		if (!('DeviceMotionEvent' in window)) { this.#cue('Motion sensing is unavailable. Use the manual count below.'); return; }
		this.#state = 'requesting';
		this.#controls();
		this.#session?.abort();
		const { signal } = (this.#session = new AbortController());
		const styleValue = this.#style.value;
		try {
			const api = /** @type {typeof DeviceMotionEvent & {requestPermission?: () => Promise<string>}} */ (DeviceMotionEvent);
			if (api.requestPermission && await api.requestPermission() !== 'granted') { throw new Error('Permission denied'); }
			if (signal.aborted || !this.isConnected) { return; }
			// The aborted check above rejects permission results from canceled starts.
			this.#state = calibrating ? 'calibrating' : 'working';
			this.#controls();
			this.#lastCue = '';
			this.#lastSample = performance.now();
			this.#detector = new SitupDetector({
				style: styleValue,
				profile: this.#profile,
				calibrating,
				cue: (text) => { this.#cue(text); },
				rep: () => {
					this.#count += 1;
					if (this.#reps) { this.#reps.value = String(this.#count); }
					if (this.#output) { this.#output.value = String(this.#count); }
					this.#persist();
					const encouragement = this.#count % 5 === 0 ? `${this.#count}! You’re doing amazing!` : String(this.#count);
					if (this.#cheer) { this.#cheer.textContent = encouragement; }
					this.#say(encouragement);
					if (this.#status) { this.#status.textContent = 'Complete repetition counted. Return fully and keep your rhythm.'; }
					if (this.#count >= 1000) { this.#finish(); }
				},
				learned: (learned) => {
					this.#store(`crunch-time-profile-${styleValue}`, learned);
					this.#profile = learned;
					this.#end();
					if (this.#calibration) { this.#calibration.textContent = 'Your 3-example calibration is ready. Start a workout when you’re ready.'; }
					this.#cue('I learned your rhythm! These examples are practice. Start a workout to earn points.');
				},
			});
			window.addEventListener('devicemotion', this.#sample, { signal });
			this.#startWatchdog();
			this.#cue('Recline and hold still for 3 seconds.');
			if ('wakeLock' in navigator) {
				try {
					const lock = await navigator.wakeLock.request('screen');
					if (!signal.aborted && this.isConnected) { this.#wake = lock; } else { await lock.release(); }
				} catch { /* Manual screen settings remain available. */ }
			}
		} catch (error) {
			console.warn('Crunch Time motion startup failed', error);
			if (!signal.aborted && this.isConnected) {
				this.#end();
				this.#cue('Motion access was denied or unavailable. Check your browser settings, or enter a manual count below.');
			}
		}
	}
}

if (!customElements.get('crunch-time')) {
	customElements.define('crunch-time', CrunchTime);
}
void registerAppWorker();
