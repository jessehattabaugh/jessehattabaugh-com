/** Interactive Rainbow Hour score threshold slider, preset links, reactive sky diagram, and accessibility labels. */
import { describeScoreThreshold } from '../../../shared/rainbow-hour/diagram.js';

/**
 * Apply multiple attributes to an SVG or HTML element if present.
 * @param {Element | null} element
 * @param {Record<string, string | number>} attrs
 */
function setAttrs(element, attrs) {
	if (!element) { return; }
	for (const [name, value] of Object.entries(attrs)) {
		element.setAttribute(name, String(value));
	}
}

/**
 * Manages the Rainbow Score notification threshold slider, quick-select presets, reactive 6-layer sky diagram, factor bars, and accessibility labels.
 * Emits `threshold-change` when the user commits a selection via slider release or preset click; the parent `<rainbow-hour>` owns persistence, URL/form sync, and push updates.
 * @fires {CustomEvent<{ threshold: number }>} threshold-change - Bubbles and is composed. Dispatched when the user commits a threshold selection via slider release or preset click.
 * @markup data-threshold-form - Form wrapping the threshold slider, reactive diagram, and preset links.
 * @markup data-threshold-output - Output element displaying the active threshold percentage.
 * @markup data-threshold-tier - Badge element displaying the active sensitivity tier label.
 * @markup data-threshold-hint - Hint text describing expected notification frequency for the active threshold.
 * @markup data-threshold-diagram - Reactive 6-layer sky cross-section driven by CSS custom properties.
 * @markup data-threshold-presets - Container holding quick-select preset links with `data-preset` values.
 */
export class RainbowThreshold extends HTMLElement {
	/** @type {AbortController | null} */
	#connection = null;

	/** @internal */
	connectedCallback() {
		this.#connection?.abort();
		const slider = this.querySelector('#score-threshold');
		if (!(slider instanceof HTMLInputElement)) { return; }
		const { signal } = (this.#connection = new AbortController());

		this.#apply(Number(slider.value));

		slider.addEventListener('input', () => {
			this.#apply(Number(slider.value));
		}, { signal });
		slider.addEventListener('change', () => {
			this.#commit(Number(slider.value));
		}, { signal });

		for (const preset of this.querySelectorAll('[data-threshold-presets] a[data-preset]')) {
			preset.addEventListener('click', (event) => {
				event.preventDefault();
				const value = Number(preset.getAttribute('data-preset'));
				if (Number.isFinite(value)) {
					this.#commit(value);
				}
			}, { signal });
		}
	}

	/** @internal */
	disconnectedCallback() {
		this.#connection?.abort();
		this.#connection = null;
	}

	/**
	 * Update the slider, readout, reactive sky diagram, factor bars, SVG overlay, and preset aria-current state.
	 * @param {number} rawValue
	 * @returns {number}
	 */
	#apply(rawValue) {
		const desc = describeScoreThreshold(rawValue);
		const slider = this.querySelector('#score-threshold');
		if (slider instanceof HTMLInputElement) {
			slider.value = String(desc.threshold);
			slider.setAttribute('aria-valuetext', `${desc.threshold}% — ${desc.tierLabel}`);
		}

		const output = this.querySelector('[data-threshold-output]');
		if (output) { output.textContent = `${desc.threshold}%+`; }
		const tier = this.querySelector('[data-threshold-tier]');
		if (tier) {
			const tierLabel = tier.querySelector('span') ?? tier;
			tierLabel.textContent = desc.tierLabel;
		}
		const hint = this.querySelector('[data-threshold-hint]');
		if (hint) { hint.textContent = desc.frequencyHint; }

		const d = desc.diagram;
		const diagram = this.querySelector('[data-threshold-diagram]');
		if (diagram instanceof HTMLElement) {
			diagram.style.setProperty('--sim-sun-y', String(d.sunY));
			diagram.style.setProperty('--sim-cloud-x', String(d.cloudX));
			diagram.style.setProperty('--sim-cloud-y', String(d.cloudY));
			diagram.style.setProperty('--sim-cloud-opacity', String(d.cloudOpacity));
			diagram.style.setProperty('--sim-rain-x', String(d.rainX));
			diagram.style.setProperty('--sim-storm-scale', String(d.stormScale));
			diagram.style.setProperty('--sim-rainbow-x', String(d.rainbowX));
			diagram.style.setProperty('--sim-rainbow-y', String(d.rainbowY));
			diagram.style.setProperty('--sim-rainbow-scale', String(d.rainbowScale));
			diagram.style.setProperty('--sim-arc-opacity', String(d.arcOpacity));
		}

		setAttrs(this.querySelector('svg[data-sim-overlay]'), {
			'aria-label': `Preview of minimum conditions for a ${desc.threshold}% notification threshold: sun angle ${desc.maxSunAngleDeg} degrees, ${desc.clearSkyMinPct}% sun-side clear sky, rain within ${desc.rainDistanceMi} miles`,
		});
		setAttrs(this.querySelector('[data-sim-cone]'), { points: d.conePoints });
		setAttrs(this.querySelector('[data-sim-ray]'), {
			x1: d.rayStartX,
			y1: d.rayStartY,
			x2: d.rayEndX,
			y2: d.rayEndY,
		});
		setAttrs(this.querySelector('[data-sim-reflect]'), {
			x1: d.rayEndX,
			y1: d.rayEndY,
			x2: d.reflectEndX,
			y2: d.reflectEndY,
		});
		setAttrs(this.querySelector('[data-sim-ref]'), {
			x1: d.refX1,
			y1: d.refY,
			x2: d.refX2,
			y2: d.refY,
		});
		setAttrs(this.querySelector('[data-sim-angle-arc]'), { d: d.arcPath });
		setAttrs(this.querySelector('[data-sim-viewer]'), {
			cx: d.rayEndX,
			cy: d.rayEndY,
		});
		setAttrs(this.querySelector('[data-sim-rain-hit]'), {
			cx: d.reflectEndX,
			cy: d.reflectEndY,
		});
		const angleText = this.querySelector('[data-sim-angle-text]');
		if (angleText) {
			setAttrs(angleText, { x: d.angleTextX, y: d.angleTextY });
			angleText.textContent = `${desc.maxSunAngleDeg}°`;
		}

		for (const [selector, label, pct] of /** @type {const} */ ([
			['[data-sim-cloud-label]', desc.cloudLabel, desc.cloudBarPct],
			['[data-sim-sun-label]', desc.sunLabel, desc.sunBarPct],
			['[data-sim-rain-label]', desc.rainLabel, desc.rainBarPct],
		])) {
			const el = this.querySelector(selector);
			if (el) {
				el.textContent = label;
				el.parentElement?.style.setProperty('--bar-pct', `${pct}%`);
			}
		}

		for (const preset of this.querySelectorAll('[data-threshold-presets] a[data-preset]')) {
			const matches = Number(preset.getAttribute('data-preset')) === desc.threshold;
			if (matches) { preset.setAttribute('aria-current', 'true'); }
			else { preset.removeAttribute('aria-current'); }
		}

		return desc.threshold;
	}

	/** @param {number} rawValue */
	#commit(rawValue) {
		const threshold = this.#apply(rawValue);
		this.dispatchEvent(new CustomEvent('threshold-change', {
			bubbles: true,
			composed: true,
			detail: { threshold },
		}));
	}
}

if (!customElements.get('rainbow-threshold')) {
	customElements.define('rainbow-threshold', RainbowThreshold);
}
