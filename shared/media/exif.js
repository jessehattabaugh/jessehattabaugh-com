/** Zero-dependency EXIF GPS & capture-date parser for browser and Worker. */

export const EXIF_HEADER_READ_BYTES = 131_072;

const MAX_IFD_ENTRIES = 256;
const decoder = new TextDecoder('ascii');

/**
 * Validate calendar date components and format as `YYYY-MM-DDTHH:MM` for `<input type="datetime-local">`.
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @param {number} hour
 * @param {number} minute
 * @returns {string | null}
 */
function formatLocalDateTime(year, month, day, hour, minute) {
	if (
		!Number.isInteger(year) || year < 1900 || year > 2200
		|| !Number.isInteger(month) || month < 1 || month > 12
		|| !Number.isInteger(day) || day < 1 || day > 31
		|| !Number.isInteger(hour) || hour < 0 || hour > 23
		|| !Number.isInteger(minute) || minute < 0 || minute > 59
	) {
		return null;
	}
	const candidate = new Date(Date.UTC(year, month - 1, day, hour, minute));
	if (
		candidate.getUTCFullYear() !== year
		|| candidate.getUTCMonth() !== month - 1
		|| candidate.getUTCDate() !== day
	) {
		return null;
	}
	const pad = (/** @type {number} */ n) => { return String(n).padStart(2, '0'); };
	return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

/**
 * Parse an EXIF ASCII date string (`YYYY:MM:DD HH:MM:SS`) into `YYYY-MM-DDTHH:MM`.
 * @param {string} raw
 * @returns {string | null}
 */
function parseExifDate(raw) {
	const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})/.exec(raw.trim());
	if (!match) { return null; }
	return formatLocalDateTime(
		Number(match[1]),
		Number(match[2]),
		Number(match[3]),
		Number(match[4]),
		Number(match[5]),
	);
}

/**
 * Validate an EXIF/ISO timezone offset (`Z` or `±HH:MM` within `-14:00..+14:00`).
 * Returns normalized `'Z'`, `'+HH:MM'`, or `'-HH:MM'`, or `null` when absent/invalid.
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function parseTimezoneOffset(raw) {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) { return null; }
	if (trimmed === 'Z' || trimmed === 'z') { return 'Z'; }
	const match = /^([+-])(\d{2}):(\d{2})$/.exec(trimmed);
	if (!match) { return null; }
	const hours = Number(match[2]);
	const minutes = Number(match[3]);
	if (
		!Number.isInteger(hours) || !Number.isInteger(minutes)
		|| hours < 0 || hours > 14
		|| minutes < 0 || minutes > 59
		|| (hours === 14 && minutes !== 0)
	) {
		return null;
	}
	return `${match[1]}${match[2]}:${match[3]}`;
}

/**
 * Check whether a normalized capture timestamp includes an explicit timezone offset.
 * @param {string | null | undefined} value
 * @returns {boolean}
 */
export function hasTimezoneOffset(value) {
	return typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(value);
}

/**
 * Validate a `datetime-local` form value (`YYYY-MM-DDTHH:MM`, optional seconds, optional offset)
 * and optional separate timezone offset (`offsetRaw`).
 * Returns normalized `YYYY-MM-DDTHH:MM[Z|±HH:MM]`, `null` if blank, or `undefined` if invalid.
 * @param {string | null | undefined} raw
 * @param {string | null | undefined} [offsetRaw]
 * @returns {string | null | undefined}
 */
export function parseTakenAtInput(raw, offsetRaw) {
	const trimmed = (raw ?? '').trim();
	if (!trimmed) { return null; }
	const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/i.exec(trimmed);
	if (!match) { return undefined; }
	const seconds = match[6] === undefined ? 0 : Number(match[6]);
	if (!Number.isInteger(seconds) || seconds < 0 || seconds > 59) { return undefined; }
	const local = formatLocalDateTime(
		Number(match[1]),
		Number(match[2]),
		Number(match[3]),
		Number(match[4]),
		Number(match[5]),
	);
	if (!local) { return undefined; }
	/** @type {string | null} */
	let offset = null;
	if (match[7] !== undefined) {
		offset = parseTimezoneOffset(match[7]);
		if (offset === null) { return undefined; }
	} else if ((offsetRaw ?? '').trim()) {
		offset = parseTimezoneOffset(offsetRaw);
		if (offset === null) { return undefined; }
	}
	return offset ? `${local}${offset}` : local;
}

/**
 * Format a normalized capture timestamp for server-rendered display.
 * Offset-bearing instants render in UTC (and upgrade to local time in the browser).
 * @param {string} value
 * @returns {string}
 */
export function formatTakenAtDisplay(value) {
	const normalized = parseTakenAtInput(value);
	if (!normalized) { return value; }
	if (hasTimezoneOffset(normalized)) {
		const date = new Date(normalized);
		if (Number.isNaN(date.getTime())) { return value; }
		return `${new Intl.DateTimeFormat('en-US', {
			dateStyle: 'medium',
			timeStyle: 'short',
			timeZone: 'UTC',
		}).format(date)} UTC`;
	}
	const [datePart, timePart] = normalized.split('T');
	const [year, month, day] = datePart.split('-').map(Number);
	const [hour, minute] = timePart.split(':').map(Number);
	const date = new Date(Date.UTC(year, month - 1, day, hour, minute));
	return new Intl.DateTimeFormat('en-US', {
		dateStyle: 'medium',
		timeStyle: 'short',
		timeZone: 'UTC',
	}).format(date);
}

/**
 * Round coordinates to 6 decimal places (~0.1 m precision) after validating bounds.
 * @param {number} value
 * @param {number} maxAbs
 * @returns {number | null}
 */
function normalizeCoord(value, maxAbs) {
	if (!Number.isFinite(value) || Math.abs(value) > maxAbs) { return null; }
	return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Check whether bytes start with ASCII `"Exif\0\0"`.
 * @param {Uint8Array} bytes
 * @param {number} offset
 */
function hasExifPrefix(bytes, offset) {
	return offset + 6 <= bytes.byteLength
		&& bytes[offset] === 0x45
		&& bytes[offset + 1] === 0x78
		&& bytes[offset + 2] === 0x69
		&& bytes[offset + 3] === 0x66
		&& bytes[offset + 4] === 0x00
		&& bytes[offset + 5] === 0x00;
}

/**
 * Read an ASCII string from TIFF data, stopping at NUL or `count` bytes.
 * @param {Uint8Array} tiff
 * @param {number} valueOffset
 * @param {number} count
 * @returns {string | null}
 */
function readAscii(tiff, valueOffset, count) {
	if (count <= 0 || valueOffset < 0 || valueOffset + count > tiff.byteLength) { return null; }
	const slice = tiff.subarray(valueOffset, valueOffset + count);
	const nul = slice.indexOf(0);
	return decoder.decode(nul === -1 ? slice : slice.subarray(0, nul));
}

/**
 * Read 3 unsigned or signed TIFF RATIONAL values (degrees, minutes, seconds) as decimal degrees.
 * @param {DataView} view
 * @param {number} offset
 * @param {number} type 5 = RATIONAL, 10 = SRATIONAL
 * @param {boolean} littleEndian
 * @returns {number | null}
 */
function readGpsDms(view, offset, type, littleEndian) {
	if ((type !== 5 && type !== 10) || offset < 0 || offset + 24 > view.byteLength) { return null; }
	/** @type {number[]} */
	const parts = [];
	for (let i = 0; i < 3; i += 1) {
		const pos = offset + i * 8;
		const num = type === 10 ? view.getInt32(pos, littleEndian) : view.getUint32(pos, littleEndian);
		const den = type === 10 ? view.getInt32(pos + 4, littleEndian) : view.getUint32(pos + 4, littleEndian);
		if (den === 0) { return null; }
		parts.push(num / den);
	}
	const decimal = parts[0] + parts[1] / 60 + parts[2] / 3600;
	return Number.isFinite(decimal) ? decimal : null;
}

/**
 * Iterate entries in a bounds-checked TIFF IFD.
 * @param {DataView} view
 * @param {number} ifdOffset
 * @param {boolean} littleEndian
 * @param {(tag: number, type: number, count: number, rawOffset: number) => void} visitor
 */
function visitIfd(view, ifdOffset, littleEndian, visitor) {
	if (ifdOffset < 0 || ifdOffset + 2 > view.byteLength) { return; }
	const entryCount = Math.min(view.getUint16(ifdOffset, littleEndian), MAX_IFD_ENTRIES);
	for (let i = 0; i < entryCount; i += 1) {
		const entryOffset = ifdOffset + 2 + i * 12;
		if (entryOffset + 12 > view.byteLength) { break; }
		const tag = view.getUint16(entryOffset, littleEndian);
		const type = view.getUint16(entryOffset + 2, littleEndian);
		const count = view.getUint32(entryOffset + 4, littleEndian);
		visitor(tag, type, count, entryOffset + 8);
	}
}

/**
 * Resolve a TIFF ASCII string field (inline when <= 4 bytes, offset otherwise).
 * @param {Uint8Array} tiff
 * @param {DataView} view
 * @param {number} type
 * @param {number} count
 * @param {number} rawOffset
 * @param {boolean} littleEndian
 * @returns {string | null}
 */
function readAsciiField(tiff, view, type, count, rawOffset, littleEndian) {
	if (type !== 2 || count <= 0 || count > 64) { return null; }
	const dataOffset = count <= 4 ? rawOffset : view.getUint32(rawOffset, littleEndian);
	return readAscii(tiff, dataOffset, count);
}

/**
 * Parse GPS coordinates and capture date/time (with optional EXIF 2.31 timezone offset) from a TIFF payload.
 * @param {Uint8Array} tiff
 * @returns {{ latitude: number | null, longitude: number | null, takenAt: string | null, takenAtLocal: string | null, takenAtOffset: string | null }}
 */
function parseTiffExif(tiff) {
	const empty = { latitude: null, longitude: null, takenAt: null, takenAtLocal: null, takenAtOffset: null };
	if (tiff.byteLength < 8) { return empty; }
	let littleEndian;
	if (tiff[0] === 0x49 && tiff[1] === 0x49) { littleEndian = true; }
	else if (tiff[0] === 0x4d && tiff[1] === 0x4d) { littleEndian = false; }
	else { return empty; }

	const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
	if (view.getUint16(2, littleEndian) !== 0x002a) { return empty; }
	const ifd0Offset = view.getUint32(4, littleEndian);

	/** @type {number | null} */
	let exifIfdOffset = null;
	/** @type {number | null} */
	let gpsIfdOffset = null;
	/** @type {string | null} */
	let dateTime = null;
	/** @type {string | null} */
	let dateTimeOriginal = null;
	/** @type {string | null} */
	let createDate = null;
	/** @type {string | null} */
	let offsetTime = null;
	/** @type {string | null} */
	let offsetTimeOriginal = null;
	/** @type {string | null} */
	let offsetTimeDigitized = null;

	visitIfd(view, ifd0Offset, littleEndian, (tag, type, count, rawOffset) => {
		if (tag === 0x8769 && type === 4 && count === 1) {
			exifIfdOffset = view.getUint32(rawOffset, littleEndian);
		} else if (tag === 0x8825 && type === 4 && count === 1) {
			gpsIfdOffset = view.getUint32(rawOffset, littleEndian);
		} else if (tag === 0x0132) {
			const parsed = readAsciiField(tiff, view, type, count, rawOffset, littleEndian);
			if (parsed) { dateTime = parseExifDate(parsed); }
		}
	});

	if (exifIfdOffset !== null) {
		visitIfd(view, exifIfdOffset, littleEndian, (tag, type, count, rawOffset) => {
			if (tag === 0x9003) {
				const parsed = readAsciiField(tiff, view, type, count, rawOffset, littleEndian);
				if (parsed) { dateTimeOriginal = parseExifDate(parsed); }
			} else if (tag === 0x9004) {
				const parsed = readAsciiField(tiff, view, type, count, rawOffset, littleEndian);
				if (parsed) { createDate = parseExifDate(parsed); }
			} else if (tag === 0x9010) {
				offsetTime = parseTimezoneOffset(readAsciiField(tiff, view, type, count, rawOffset, littleEndian));
			} else if (tag === 0x9011) {
				offsetTimeOriginal = parseTimezoneOffset(readAsciiField(tiff, view, type, count, rawOffset, littleEndian));
			} else if (tag === 0x9012) {
				offsetTimeDigitized = parseTimezoneOffset(readAsciiField(tiff, view, type, count, rawOffset, littleEndian));
			}
		});
	}

	/** @type {string | null} */
	let latRef = null;
	/** @type {string | null} */
	let lonRef = null;
	/** @type {number | null} */
	let latVal = null;
	/** @type {number | null} */
	let lonVal = null;

	if (gpsIfdOffset !== null) {
		visitIfd(view, gpsIfdOffset, littleEndian, (tag, type, count, rawOffset) => {
			if (tag === 0x0001) {
				latRef = readAsciiField(tiff, view, type, count, rawOffset, littleEndian)?.trim().toUpperCase() ?? null;
			} else if (tag === 0x0002 && count === 3) {
				latVal = readGpsDms(view, view.getUint32(rawOffset, littleEndian), type, littleEndian);
			} else if (tag === 0x0003) {
				lonRef = readAsciiField(tiff, view, type, count, rawOffset, littleEndian)?.trim().toUpperCase() ?? null;
			} else if (tag === 0x0004 && count === 3) {
				lonVal = readGpsDms(view, view.getUint32(rawOffset, littleEndian), type, littleEndian);
			}
		});
	}

	let latitude = null;
	let longitude = null;
	if (latVal !== null && lonVal !== null) {
		const signedLat = latRef === 'S' ? -Math.abs(latVal) : latVal;
		const signedLon = lonRef === 'W' ? -Math.abs(lonVal) : lonVal;
		const normLat = normalizeCoord(signedLat, 90);
		const normLon = normalizeCoord(signedLon, 180);
		if (normLat !== null && normLon !== null) {
			latitude = normLat;
			longitude = normLon;
		}
	}

	/** @type {string | null} */
	let takenAtLocal = null;
	/** @type {string | null} */
	let takenAtOffset = null;
	if (dateTimeOriginal) {
		takenAtLocal = dateTimeOriginal;
		takenAtOffset = offsetTimeOriginal ?? offsetTime ?? offsetTimeDigitized;
	} else if (createDate) {
		takenAtLocal = createDate;
		takenAtOffset = offsetTimeDigitized ?? offsetTimeOriginal ?? offsetTime;
	} else if (dateTime) {
		takenAtLocal = dateTime;
		takenAtOffset = offsetTime ?? offsetTimeOriginal ?? offsetTimeDigitized;
	}

	return {
		latitude,
		longitude,
		takenAt: takenAtLocal ? `${takenAtLocal}${takenAtOffset ?? ''}` : null,
		takenAtLocal,
		takenAtOffset,
	};
}

/**
 * Locate the TIFF EXIF payload inside JPEG (`APP1`), PNG (`eXIf`), or WebP (`EXIF`).
 * @param {Uint8Array} bytes
 * @returns {Uint8Array | null}
 */
function findTiffPayload(bytes) {
	if (bytes.byteLength < 12) { return null; }

	// JPEG
	if (bytes[0] === 0xff && bytes[1] === 0xd8) {
		let offset = 2;
		while (offset + 4 <= bytes.byteLength) {
			if (bytes[offset] !== 0xff) { break; }
			while (offset < bytes.byteLength && bytes[offset] === 0xff) { offset += 1; }
			if (offset >= bytes.byteLength) { break; }
			const marker = bytes[offset++];
			if (marker === 0xda || marker === 0xd9) { break; }
			if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { continue; }
			if (offset + 2 > bytes.byteLength) { break; }
			const length = (bytes[offset] << 8) | bytes[offset + 1];
			if (length < 2 || offset + length > bytes.byteLength) { break; }
			if (marker === 0xe1 && length >= 8 && hasExifPrefix(bytes, offset + 2)) {
				return bytes.subarray(offset + 8, offset + length);
			}
			offset += length;
		}
		return null;
	}

	// PNG
	if (
		bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71
		&& bytes[4] === 13 && bytes[5] === 10 && bytes[6] === 26 && bytes[7] === 10
	) {
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		let offset = 8;
		while (offset + 12 <= bytes.byteLength) {
			const length = view.getUint32(offset, false);
			const type = decoder.decode(bytes.subarray(offset + 4, offset + 8));
			const bodyStart = offset + 8;
			const bodyEnd = bodyStart + length;
			if (bodyEnd + 4 > bytes.byteLength) { break; }
			if (type === 'eXIf') {
				const slice = bytes.subarray(bodyStart, bodyEnd);
				return hasExifPrefix(slice, 0) ? slice.subarray(6) : slice;
			}
			if (type === 'IEND') { break; }
			offset = bodyEnd + 4;
		}
		return null;
	}

	// WebP
	if (decoder.decode(bytes.subarray(0, 4)) === 'RIFF' && decoder.decode(bytes.subarray(8, 12)) === 'WEBP') {
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		let offset = 12;
		while (offset + 8 <= bytes.byteLength) {
			const type = decoder.decode(bytes.subarray(offset, offset + 4));
			const size = view.getUint32(offset + 4, true);
			const bodyStart = offset + 8;
			const bodyEnd = bodyStart + size;
			if (bodyEnd > bytes.byteLength) { break; }
			if (type === 'EXIF') {
				const slice = bytes.subarray(bodyStart, bodyEnd);
				return hasExifPrefix(slice, 0) ? slice.subarray(6) : slice;
			}
			offset = bodyEnd + (size % 2);
		}
		return null;
	}

	return null;
}

/**
 * Extract GPS latitude/longitude and capture date/time from JPEG, PNG, or WebP EXIF metadata.
 * Returns nulls for missing, malformed, or unsupported metadata.
 * @param {ArrayBuffer | Uint8Array} input
 * @returns {{ latitude: number | null, longitude: number | null, takenAt: string | null, takenAtLocal: string | null, takenAtOffset: string | null }}
 */
export function extractImageMetadata(input) {
	const empty = { latitude: null, longitude: null, takenAt: null, takenAtLocal: null, takenAtOffset: null };
	try {
		const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
		const tiff = findTiffPayload(bytes);
		if (!tiff) { return empty; }
		return parseTiffExif(tiff);
	} catch {
		return empty;
	}
}
