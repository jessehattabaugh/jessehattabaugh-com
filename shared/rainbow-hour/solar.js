/**
 * Sun position and "rainbow window" math.
 *
 * Pure functions, no platform APIs — the same module runs in the Worker
 * (cron wake scheduling, server-rendered window times), the page dashboard,
 * and the service worker (push-time checks).
 *
 * Accuracy: low-precision NOAA solar equations (~1° / a few minutes). Rainbows
 * are not a transit-timing application; this is far more precise than needed.
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Minimum sun altitude above the horizon where rainbows are visible without excessive atmospheric extinction. */
export const RAINBOW_SUN_ALT_MIN_DEG = 2;

/** Default maximum sun altitude balancing low-sun rainbow frequency with taller arcs and distinct morning/evening windows. */
export const RAINBOW_SUN_ALT_DEFAULT_MAX_DEG = 20;

/** Minimum selectable maximum sun altitude in the user preference control. */
export const RAINBOW_SUN_ALT_MIN_MAX_DEG = 10;

/** Physical rainbow cone half-angle limit where the top of the primary arc reaches the horizon. */
export const RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG = 42;

/**
 * Sun altitude and azimuth for a moment in time and a place on Earth.
 * Azimuth is measured clockwise from true North (0° = N, 90° = E, 180° = S).
 * @param {number} dateMs  Unix epoch milliseconds
 * @param {number} latitudeDeg
 * @param {number} longitudeDeg  east-positive
 * @returns {{ altitudeDeg: number, azimuthDeg: number }}
 */
export function sunPosition(dateMs, latitudeDeg, longitudeDeg) {
	const jd = dateMs / 86400000 + 2440587.5;
	const n = jd - 2451545.0; // days since J2000.0

	// Ecliptic coordinates of the sun (NOAA low-precision formulas)
	const meanLon = (((280.46 + 0.9856474 * n) % 360) + 360) % 360;
	const meanAnom = ((((357.528 + 0.9856003 * n) % 360) + 360) % 360) * RAD;
	const eclipticLon =
		(meanLon + 1.915 * Math.sin(meanAnom) + 0.02 * Math.sin(2 * meanAnom)) * RAD;
	const obliquity = (23.439 - 0.0000004 * n) * RAD;

	// Equatorial coordinates
	const rightAsc = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLon), Math.cos(eclipticLon));
	const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLon));

	// Sidereal time → hour angle
	const gmstHours = (((18.697374558 + 24.06570982441908 * n) % 24) + 24) % 24;
	const localSidereal = ((gmstHours * 15 + longitudeDeg) % 360) * RAD;
	const hourAngle = localSidereal - rightAsc;

	const lat = latitudeDeg * RAD;
	const sinAlt =
		Math.sin(lat) * Math.sin(declination) +
		Math.cos(lat) * Math.cos(declination) * Math.cos(hourAngle);
	const altitudeDeg = Math.asin(Math.min(1, Math.max(-1, sinAlt))) * DEG;

	const azimuthRad = Math.atan2(
		-Math.cos(declination) * Math.sin(hourAngle),
		Math.sin(declination) * Math.cos(lat) -
			Math.cos(declination) * Math.sin(lat) * Math.cos(hourAngle),
	);
	const azimuthDeg = (azimuthRad * DEG + 360) % 360;

	return { altitudeDeg, azimuthDeg };
}

/**
 * Which band edge (if either) lies strictly between two altitudes.
 * @param {number} altA
 * @param {number} altB
 * @param {number} minAlt
 * @param {number} maxAlt
 * @returns {number | null}
 */
function altBetween(altA, altB, minAlt, maxAlt) {
	const lo = Math.min(altA, altB);
	const hi = Math.max(altA, altB);
	if (lo < minAlt && hi > minAlt) {
		return minAlt;
	}
	if (lo < maxAlt && hi > maxAlt) {
		return maxAlt;
	}
	return null;
}

/**
 * Bisect between two adjacent samples to find where altitude crosses a band
 * edge, to ~1-minute precision. `enter` crossings cross the nearest band edge
 * from outside to inside; `exit` crossings the reverse.
 * @param {{ t: number, alt: number }} a
 * @param {{ t: number, alt: number }} b
 * @param {number} minAlt
 * @param {number} maxAlt
 * @param {number} latitudeDeg
 * @param {number} longitudeDeg
 * @param {'enter' | 'exit'} kind
 * @returns {number}  crossing time in ms
 */
function refineCrossing(a, b, minAlt, maxAlt, latitudeDeg, longitudeDeg, kind) {
	// Pick the band edge actually being crossed: the one whose value lies
	// strictly between the two sample altitudes.
	const edge = altBetween(a.alt, b.alt, minAlt, maxAlt);
	if (edge === null) {
		return b.t; // not a clean crossing (numerical noise) — keep the sample
	}

	let lo = a.t;
	let hi = b.t;
	for (let i = 0; i < 7; i++) { // 7 halvings of 5 min ≈ 2.3 s precision
		const mid = (lo + hi) / 2;
		const midAlt = sunPosition(mid, latitudeDeg, longitudeDeg).altitudeDeg;
		const midInside = midAlt > minAlt && midAlt < maxAlt;
		// Enter: keep the boundary inside [lo, hi] where lo is outside.
		// Exit: keep the boundary where lo is inside.
		if (kind === 'enter') {
			if (midInside) {
				hi = mid;
			} else {
				lo = mid;
			}
		} else {
			if (midInside) {
				lo = mid;
			} else {
				hi = mid;
			}
		}
	}
	return (lo + hi) / 2;
}

/**
 * Inspect a local solar day (anchored on solar midnight approximated from longitude)
 * to compute its Rainbow Hour windows, peak sun altitude, and whether morning and
 * evening windows merge across midday.
 *
 * @param {number} dateMs  any moment inside the day to inspect
 * @param {number} latitudeDeg
 * @param {number} longitudeDeg
 * @param {{ minAltitudeDeg?: number, maxAltitudeDeg?: number }} [opts]  override the rainbow band
 * @returns {{ windows: Array<{ startMs: number, endMs: number }>, peakAltitudeDeg: number, troughAltitudeDeg: number, isMergedAllDay: boolean }}
 */
export function daySolarSummary(dateMs, latitudeDeg, longitudeDeg, opts = {}) {
	const minAlt = opts.minAltitudeDeg ?? RAINBOW_SUN_ALT_MIN_DEG;
	const maxAlt = opts.maxAltitudeDeg ?? RAINBOW_SUN_ALT_DEFAULT_MAX_DEG;

	// Local solar midnight ≈ UTC midnight shifted by longitude (15° per hour).
	// Shift into local solar time before flooring so dayStart <= dateMs < dayEnd
	// across UTC midnight for both western and eastern longitudes.
	const solarOffsetMs = (longitudeDeg / 15) * 3600000;
	const dayStart = Math.floor((dateMs + solarOffsetMs) / 86400000) * 86400000 - solarOffsetMs;
	const dayEnd = dayStart + 86400000;

	const STEP_MS = 5 * 60 * 1000; // coarse 5-minute samples, refined below
	const samples = [];
	let peakAltitudeDeg = -90;
	let troughAltitudeDeg = 90;
	for (let t = dayStart; t <= dayEnd; t += STEP_MS) {
		const alt = sunPosition(t, latitudeDeg, longitudeDeg).altitudeDeg;
		if (alt > peakAltitudeDeg) {
			peakAltitudeDeg = alt;
		}
		if (alt < troughAltitudeDeg) {
			troughAltitudeDeg = alt;
		}
		samples.push({ t, alt });
	}

	/** @type {Array<{ startMs: number, endMs: number }>} */
	const windows = [];
	let open = null;
	for (let i = 0; i < samples.length; i++) {
		const { alt } = samples[i];
		const inBand = alt > minAlt && alt < maxAlt;
		if (inBand && open === null) {
			open =
				i === 0
					? dayStart
					: refineCrossing(samples[i - 1], samples[i], minAlt, maxAlt, latitudeDeg, longitudeDeg, 'enter');
		} else if (!inBand && open !== null) {
			const endMs = refineCrossing(samples[i - 1], samples[i], minAlt, maxAlt, latitudeDeg, longitudeDeg, 'exit');
			windows.push({ startMs: open, endMs });
			open = null;
		}
	}
	if (open !== null) {
		windows.push({ startMs: open, endMs: dayEnd });
	}
	const isMergedAllDay = windows.length === 1 && peakAltitudeDeg > minAlt && peakAltitudeDeg <= maxAlt;
	return { windows, peakAltitudeDeg, troughAltitudeDeg, isMergedAllDay };
}

/**
 * The time ranges in a day when rainbows are within the active sun altitude band.
 * At low solar declinations or high latitudes, the midday sun stays at or below
 * `maxAltitudeDeg` and the morning and evening windows merge into one.
 *
 * The day is anchored on local solar midnight (approximated from longitude),
 * not a timezone — callers without a zone still get the correct window times
 * back as absolute UTC instants.
 *
 * @param {number} dateMs  any moment inside the day to inspect
 * @param {number} latitudeDeg
 * @param {number} longitudeDeg
 * @param {{ minAltitudeDeg?: number, maxAltitudeDeg?: number }} [opts]  override the rainbow band
 * @returns {Array<{ startMs: number, endMs: number }>}  in chronological order, possibly empty or merged
 */
export function rainbowWindows(dateMs, latitudeDeg, longitudeDeg, opts = {}) {
	return daySolarSummary(dateMs, latitudeDeg, longitudeDeg, opts).windows;
}

/**
 * Find the currently active Rainbow Hour window, or the next upcoming one
 * within the next 48 hours, accounting for the current date's solar declination.
 * @param {number} nowMs  Unix epoch milliseconds
 * @param {number} latitudeDeg
 * @param {number} longitudeDeg
 * @param {{ minAltitudeDeg?: number, maxAltitudeDeg?: number }} [opts]
 * @returns {{ isActive: boolean, window: { startMs: number, endMs: number } | null, durationMs: number, sun: { altitudeDeg: number, azimuthDeg: number }, peakAltitudeDeg: number, troughAltitudeDeg: number, isMergedAllDay: boolean, dayWindows: Array<{ startMs: number, endMs: number }> }}
 */
export function findCurrentOrNextRainbowHour(nowMs, latitudeDeg, longitudeDeg, opts = {}) {
	const DAY_MS = 86400000;
	const HORIZON_MS = 48 * 3600000;
	const dayStarts = [0, DAY_MS, 2 * DAY_MS].map((offset) => {
		const solarOffsetMs = (longitudeDeg / 15) * 3600000;
		return Math.floor((nowMs + offset + solarOffsetMs) / DAY_MS) * DAY_MS - solarOffsetMs;
	});
	const summaries = dayStarts.map((start) => {
		return daySolarSummary(start, latitudeDeg, longitudeDeg, opts);
	});
	const raw = summaries
		.flatMap((entry) => { return entry.windows; })
		.sort((a, b) => { return a.startMs - b.startMs; });

	/** @type {Array<{ startMs: number, endMs: number }>} */
	const merged = [];
	for (const entry of raw) {
		const prev = merged.at(-1);
		if (prev && entry.startMs - prev.endMs <= 60_000) {
			prev.endMs = Math.max(prev.endMs, entry.endMs);
		} else {
			merged.push({ startMs: entry.startMs, endMs: entry.endMs });
		}
	}

	const candidate = merged.find((entry) => {
		return entry.endMs > nowMs && entry.startMs < nowMs + HORIZON_MS;
	}) ?? null;

	const targetMs = candidate ? candidate.startMs : nowMs;
	let summaryIndex = 0;
	for (let i = 0; i < dayStarts.length; i++) {
		if (targetMs >= dayStarts[i] && targetMs < dayStarts[i] + DAY_MS) {
			summaryIndex = i;
			break;
		}
	}
	const summary = summaries[summaryIndex];

	if (!candidate) {
		return {
			isActive: false,
			window: null,
			durationMs: 0,
			sun: sunPosition(nowMs, latitudeDeg, longitudeDeg),
			peakAltitudeDeg: summary.peakAltitudeDeg,
			troughAltitudeDeg: summary.troughAltitudeDeg,
			isMergedAllDay: summary.isMergedAllDay,
			dayWindows: summary.windows,
		};
	}

	if (candidate.startMs <= nowMs) {
		return {
			isActive: true,
			window: candidate,
			durationMs: candidate.endMs - nowMs,
			sun: sunPosition(nowMs, latitudeDeg, longitudeDeg),
			peakAltitudeDeg: summary.peakAltitudeDeg,
			troughAltitudeDeg: summary.troughAltitudeDeg,
			isMergedAllDay: summary.isMergedAllDay,
			dayWindows: summary.windows,
		};
	}

	const sampleMs = Math.min(candidate.startMs + 30 * 60000, (candidate.startMs + candidate.endMs) / 2);
	return {
		isActive: false,
		window: candidate,
		durationMs: candidate.startMs - nowMs,
		sun: sunPosition(sampleMs, latitudeDeg, longitudeDeg),
		peakAltitudeDeg: summary.peakAltitudeDeg,
		troughAltitudeDeg: summary.troughAltitudeDeg,
		isMergedAllDay: summary.isMergedAllDay,
		dayWindows: summary.windows,
	};
}
