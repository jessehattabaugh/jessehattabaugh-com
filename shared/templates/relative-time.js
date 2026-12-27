import { html } from '../html.js';

const MS_PER_DAY = 86_400_000;
const VALID_STYLES = new Set(['long', 'short', 'narrow']);

/**
 * @typedef {{ year: number, month: number, day: number }} CalendarDate
 * @typedef {{ Instant?: { fromEpochMilliseconds(ms: number): { toZonedDateTimeISO(tz: string): { toPlainDate(): CalendarDate } } } }} TemporalLike
 * @typedef {object} RelativeTimeOptions
 * @property {number} [nowMs]
 * @property {string} [timeZone]
 * @property {string} [locale]
 * @property {'long' | 'short' | 'narrow'} [formatStyle]
 * @property {boolean} [pinTimeZone]
 * @property {boolean} [pinLocale]
 * @property {boolean} [pinFormatStyle]
 */

/** @param {string | undefined} candidate @param {string} fallback */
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

/** @param {string | undefined} candidate @returns {'long' | 'short' | 'narrow'} */
function resolveStyle(candidate) {
	const trimmed = (candidate ?? '').trim();
	return /** @type {'long' | 'short' | 'narrow'} */ (VALID_STYLES.has(trimmed) ? trimmed : 'long');
}

/** @param {string | undefined} locale @param {'long' | 'short' | 'narrow'} style */
function createRelativeFormatter(locale, style) {
	const trimmed = (locale ?? '').trim() || 'en-US';
	try {
		return new Intl.RelativeTimeFormat(trimmed, { numeric: 'auto', style });
	} catch {
		return new Intl.RelativeTimeFormat('en-US', { numeric: 'auto', style });
	}
}

/** @param {string | undefined} locale @param {string} timeZone */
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
	const trimmed = (locale ?? '').trim() || 'en-US';
	try {
		return new Intl.DateTimeFormat(trimmed, options);
	} catch {
		return new Intl.DateTimeFormat('en-US', options);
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
 * Format an ISO 8601 timestamp relative to `nowMs` using calendar boundaries in `timeZone`.
 * @param {string} iso
 * @param {RelativeTimeOptions} [options]
 * @returns {{ relative: string, absolute: string } | null}
 */
export function formatRelativeTimestamp(iso, { nowMs = Date.now(), timeZone, locale, formatStyle } = {}) {
	const targetMs = Date.parse(iso);
	if (Number.isNaN(targetMs)) { return null; }

	const tz = resolveTimeZone(timeZone, 'UTC');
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
	};
}

/**
 * Render a server-side `<relative-time>` wrapping a semantic `<time datetime="...">` fallback.
 * @param {string} timestamp
 * @param {RelativeTimeOptions} [options]
 */
export function relativeTime(timestamp, options = {}) {
	const formatted = formatRelativeTimestamp(timestamp, options);
	if (!formatted) {
		return html`<time datetime="${timestamp}">${timestamp}</time>`;
	}
	const pinnedZone = options.pinTimeZone && options.timeZone ? options.timeZone : null;
	const pinnedLocale = options.pinLocale && options.locale ? options.locale : null;
	const pinnedStyle = options.pinFormatStyle && options.formatStyle ? options.formatStyle : null;
	return html`<relative-time${pinnedZone && html` time-zone="${pinnedZone}"`}${pinnedLocale && html` locale="${pinnedLocale}"`}${pinnedStyle && html` format-style="${pinnedStyle}"`}><time datetime="${timestamp}" title="${formatted.absolute}">${formatted.relative}</time></relative-time>`;
}
