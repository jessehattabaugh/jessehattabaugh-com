/** Upgrades a child `<time datetime="...">` into a live, timezone-aware relative date with an absolute tooltip. */

const MINUTE_MS = 60_000;
const MS_PER_DAY = 86_400_000;
const HOUR_MS = 3_600_000;
const VALID_STYLES = new Set(['long', 'short', 'narrow']);

/**
 * @typedef {{ year: number, month: number, day: number }} CalendarDate
 * @typedef {{ Instant?: { fromEpochMilliseconds(ms: number): { toZonedDateTimeISO(tz: string): { toPlainDate(): CalendarDate } } } }} TemporalLike
 */

/** @param {string | null | undefined} candidate @param {string} fallback */
function resolveTimeZone(candidate, fallback) {
	const trimmed = (candidate ?? '').trim();
	if (!trimmed) { return fallback; }
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
		return trimmed;
	} catch {
		return fallback;
	}
}

/** @param {string | null | undefined} candidate */
function resolveStyle(candidate) {
	const trimmed = (candidate ?? '').trim();
	return /** @type {'long' | 'short' | 'narrow'} */ (VALID_STYLES.has(trimmed) ? trimmed : 'long');
}

/** @param {string | null | undefined} locale @param {'long' | 'short' | 'narrow'} style */
function createRelativeFormatter(locale, style) {
	const trimmed = (locale ?? '').trim() || undefined;
	try {
		return new Intl.RelativeTimeFormat(trimmed, { numeric: 'auto', style });
	} catch {
		return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style });
	}
}

/** @param {string | null | undefined} locale @param {string} timeZone */
function createAbsoluteFormatter(locale, timeZone) {
	const options = /** @type {Intl.DateTimeFormatOptions} */ ({
		timeZone,
		year: 'numeric',
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
		timeZoneName: 'short',
	});
	const trimmed = (locale ?? '').trim() || undefined;
	try {
		return new Intl.DateTimeFormat(trimmed, options);
	} catch {
		return new Intl.DateTimeFormat(undefined, options);
	}
}

/** @param {number} ms @param {string} timeZone @returns {CalendarDate} */
function calendarDateInZone(ms, timeZone) {
	const temporal = /** @type {typeof globalThis & { Temporal?: TemporalLike }} */ (globalThis).Temporal;
	if (temporal?.Instant?.fromEpochMilliseconds) {
		const plainDate = temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(timeZone).toPlainDate();
		return { year: plainDate.year, month: plainDate.month, day: plainDate.day };
	}
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: 'numeric',
		day: 'numeric',
	}).formatToParts(new Date(ms));
	let year = 0;
	let month = 0;
	let day = 0;
	for (const part of parts) {
		if (part.type === 'year') { year = Number(part.value); }
		else if (part.type === 'month') { month = Number(part.value); }
		else if (part.type === 'day') { day = Number(part.value); }
	}
	return { year, month, day };
}

/**
 * Compute milliseconds until the formatted relative label can next change.
 * @param {number} diffMs Signed difference `targetMs - nowMs`.
 * @param {number} dayDiff Signed local calendar-day difference.
 * @returns {number}
 */
function nextRefreshDelayMs(diffMs, dayDiff) {
	if (diffMs > 0) {
		if (diffMs < MINUTE_MS) {
			return diffMs + MINUTE_MS;
		}
		if (diffMs < HOUR_MS) {
			return Math.max(1000, (diffMs % MINUTE_MS) + 1);
		}
		if (diffMs < MS_PER_DAY || dayDiff === 0) {
			return Math.max(1000, (diffMs % HOUR_MS) + 1);
		}
		return Math.min(HOUR_MS, Math.max(1000, diffMs - MS_PER_DAY + 1));
	}
	const elapsedMs = -diffMs;
	if (elapsedMs < HOUR_MS) {
		return Math.max(1000, MINUTE_MS - (elapsedMs % MINUTE_MS));
	}
	if (elapsedMs < MS_PER_DAY || dayDiff === 0) {
		return Math.max(1000, HOUR_MS - (elapsedMs % HOUR_MS));
	}
	return HOUR_MS;
}

/**
 * Format an ISO 8601 timestamp relative to `nowMs` using calendar boundaries in `timeZone`.
 * @param {string} iso
 * @param {{ nowMs?: number, timeZone?: string | null, locale?: string | null, formatStyle?: string | null }} [options]
 * @returns {{ relative: string, absolute: string, delayMs: number } | null}
 */
function formatRelative(iso, { nowMs = Date.now(), timeZone, locale, formatStyle } = {}) {
	const targetMs = Date.parse(iso);
	if (Number.isNaN(targetMs)) { return null; }

	const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
	const tz = resolveTimeZone(timeZone, localZone);
	const style = resolveStyle(formatStyle);
	const rtf = createRelativeFormatter(locale, style);
	const dtf = createAbsoluteFormatter(locale, tz);

	const targetDate = calendarDateInZone(targetMs, tz);
	const nowDate = calendarDateInZone(nowMs, tz);
	const dayDiff = Math.round(
		(Date.UTC(targetDate.year, targetDate.month - 1, targetDate.day)
			- Date.UTC(nowDate.year, nowDate.month - 1, nowDate.day))
		/ MS_PER_DAY,
	);

	const diffMs = targetMs - nowMs;
	const sign = diffMs < 0 ? -1 : 1;
	const absSec = Math.abs(diffMs) / 1000;

	let relative;
	if (absSec < 60) {
		relative = rtf.format(0, 'second');
	} else if (absSec < 3600) {
		relative = rtf.format(sign * Math.floor(absSec / 60), 'minute');
	} else if (absSec < 86_400 || dayDiff === 0) {
		relative = rtf.format(sign * Math.floor(absSec / 3600), 'hour');
	} else {
		const absDays = Math.abs(dayDiff);
		let months;
		if (diffMs < 0) {
			months = (nowDate.year - targetDate.year) * 12 + (nowDate.month - targetDate.month);
			if (nowDate.day < targetDate.day) { months -= 1; }
		} else {
			months = (targetDate.year - nowDate.year) * 12 + (targetDate.month - nowDate.month);
			if (targetDate.day < nowDate.day) { months -= 1; }
		}
		months = Math.max(0, months);
		const years = Math.floor(months / 12);
		if (years >= 1) {
			relative = rtf.format(sign * years, 'year');
		} else if (months >= 1) {
			relative = rtf.format(sign * months, 'month');
		} else if (absDays >= 7) {
			relative = rtf.format(sign * Math.floor(absDays / 7), 'week');
		} else {
			relative = rtf.format(dayDiff, 'day');
		}
	}

	return {
		relative,
		absolute: dtf.format(new Date(targetMs)),
		delayMs: nextRefreshDelayMs(diffMs, dayDiff),
	};
}

/**
 * Upgrades a child `<time datetime="...">` element into a live, timezone-aware relative date with a localized absolute `title` tooltip.
 * @attr {string} [datetime] - Optional ISO 8601 timestamp overriding or supplying the child `<time datetime>` value.
 * @attr {string} [time-zone] - Optional IANA time zone identifier (for example `America/Los_Angeles`). Defaults to the browser's local time zone.
 * @attr {string} [locale] - Optional BCP 47 locale tag (for example `en-US`). Defaults to the browser's locale.
 * @attr {string} [format-style=long] - `Intl.RelativeTimeFormat` unit style: `long`, `short`, or `narrow`.
 * @markup time - Child `<time datetime="...">` element whose visible text and `title` tooltip are updated in place.
 */
export class RelativeTime extends HTMLElement {
	/** @internal */
	static observedAttributes = ['datetime', 'time-zone', 'locale', 'format-style'];

	/** @type {AbortController | null} */
	#connection = null;
	#timer = 0;

	/** @internal */
	connectedCallback() {
		this.#clearTimer();
		this.#connection?.abort();
		const { signal } = (this.#connection = new AbortController());
		document.addEventListener('visibilitychange', () => {
			if (document.hidden) {
				this.#clearTimer();
			} else {
				this.#update();
			}
		}, { signal });
		this.#update();
	}

	/** @internal */
	disconnectedCallback() {
		this.#clearTimer();
		this.#connection?.abort();
		this.#connection = null;
	}

	/**
	 * @internal
	 * @param {string} _name
	 * @param {string | null} oldValue
	 * @param {string | null} newValue
	 */
	attributeChangedCallback(_name, oldValue, newValue) {
		if (oldValue !== newValue && this.isConnected) {
			this.#update();
		}
	}

	#clearTimer() {
		if (this.#timer) {
			clearTimeout(this.#timer);
			this.#timer = 0;
		}
	}

	#update() {
		this.#clearTimer();
		const hostDatetime = this.getAttribute('datetime');
		let time = this.querySelector('time');
		if (!time) {
			if (!hostDatetime?.trim()) { return; }
			time = document.createElement('time');
			this.append(time);
		}
		if (hostDatetime !== null && time.getAttribute('datetime') !== hostDatetime) {
			time.setAttribute('datetime', hostDatetime);
		}
		const iso = (hostDatetime ?? time.getAttribute('datetime') ?? '').trim();
		if (!iso) { return; }
		const formatted = formatRelative(iso, {
			timeZone: this.getAttribute('time-zone'),
			locale: this.getAttribute('locale'),
			formatStyle: this.getAttribute('format-style'),
		});
		if (!formatted) { return; }
		if (time.textContent !== formatted.relative) {
			time.textContent = formatted.relative;
		}
		if (time.title !== formatted.absolute) {
			time.title = formatted.absolute;
		}
		if (!document.hidden && this.isConnected) {
			this.#timer = window.setTimeout(() => { this.#update(); }, formatted.delayMs);
		}
	}
}

if (!customElements.get('relative-time')) {
	customElements.define('relative-time', RelativeTime);
}
