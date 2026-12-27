/** Shared endian-aware JPEG/TIFF EXIF fixture builder for Playwright E2E suites. */
import sharp from 'sharp';

/**
 * @typedef {[num: number, den: number]} RationalPair
 */

/**
 * @typedef {object} TiffExifOptions
 * @property {'LE' | 'BE'} [byteOrder]
 * @property {string} [make]
 * @property {string} [model]
 * @property {string} [dateTime]
 * @property {string} [dateTimeOriginal]
 * @property {string} [createDate]
 * @property {string} [offsetTime]
 * @property {string} [offsetTimeOriginal]
 * @property {string} [offsetTimeDigitized]
 * @property {string} [lens]
 * @property {RationalPair} [focalLength]
 * @property {number} [focalLength35mm]
 * @property {RationalPair} [fNumber]
 * @property {RationalPair} [exposureTime]
 * @property {number} [iso]
 * @property {RationalPair} [exposureBias]
 * @property {number} [latitude]
 * @property {number} [longitude]
 */

/**
 * @typedef {TiffExifOptions & { baseJpeg?: Buffer, rawTiff?: Buffer }} ExifJpegOptions
 */

/**
 * @typedef {object} IfdEntrySpec
 * @property {number} tag
 * @property {number} type
 * @property {number} count
 * @property {number} [inlineU16]
 * @property {number} [inlineU32]
 * @property {Buffer} [inlineBytes]
 * @property {Buffer} [data]
 */

/**
 * Create a real valid baseline JPEG buffer for magic-byte and EOI checks.
 * @param {{ width?: number, height?: number, background?: string }} [options]
 * @returns {Promise<Buffer>}
 */
export function createBaseJpeg({ width = 1, height = 1, background = '#38bdf8' } = {}) {
	return sharp({
		create: { width, height, channels: 3, background },
	}).jpeg().toBuffer();
}

const DEFAULT_BASE_JPEG = await createBaseJpeg();

/**
 * Convert decimal degrees into unsigned integer `[deg, min, sec]` rationals (×1000 precision on seconds).
 * @param {number} degrees
 * @returns {RationalPair[]}
 */
function toDmsRationals(degrees) {
	const abs = Math.abs(degrees);
	let d = Math.floor(abs);
	const minFull = (abs - d) * 60;
	let m = Math.floor(minFull);
	let s = Math.round((minFull - m) * 60 * 1000);
	if (s === 60_000) {
		s = 0;
		m += 1;
	}
	if (m === 60) {
		m = 0;
		d += 1;
	}
	return [
		[d, 1],
		[m, 1],
		[s, 1000],
	];
}

/**
 * Encode a NUL-terminated ASCII TIFF field entry (inline when <= 4 bytes).
 * @param {number} tag
 * @param {string} value
 * @returns {IfdEntrySpec}
 */
function asciiEntry(tag, value) {
	const bytes = Buffer.from(`${value}\0`, 'ascii');
	if (bytes.length <= 4) {
		return { tag, type: 2, count: bytes.length, inlineBytes: bytes };
	}
	return { tag, type: 2, count: bytes.length, data: bytes };
}

/**
 * Encode a single unsigned SHORT (type 3) TIFF field entry.
 * @param {number} tag
 * @param {number} value
 * @returns {IfdEntrySpec}
 */
function shortEntry(tag, value) {
	return { tag, type: 3, count: 1, inlineU16: value };
}

/**
 * Encode a single unsigned LONG (type 4) TIFF field entry.
 * @param {number} tag
 * @param {number} value
 * @returns {IfdEntrySpec}
 */
function longEntry(tag, value) {
	return { tag, type: 4, count: 1, inlineU32: value };
}

/**
 * Encode one or more unsigned RATIONAL (type 5) pairs.
 * @param {number} tag
 * @param {RationalPair[]} pairs
 * @param {boolean} littleEndian
 * @returns {IfdEntrySpec}
 */
function rationalEntry(tag, pairs, littleEndian) {
	const data = Buffer.alloc(pairs.length * 8);
	for (let i = 0; i < pairs.length; i += 1) {
		const [num, den] = pairs[i];
		if (littleEndian) {
			data.writeUInt32LE(num, i * 8);
			data.writeUInt32LE(den, i * 8 + 4);
		} else {
			data.writeUInt32BE(num, i * 8);
			data.writeUInt32BE(den, i * 8 + 4);
		}
	}
	return { tag, type: 5, count: pairs.length, data };
}

/**
 * Encode one or more signed SRATIONAL (type 10) pairs.
 * @param {number} tag
 * @param {RationalPair[]} pairs
 * @param {boolean} littleEndian
 * @returns {IfdEntrySpec}
 */
function srationalEntry(tag, pairs, littleEndian) {
	const data = Buffer.alloc(pairs.length * 8);
	for (let i = 0; i < pairs.length; i += 1) {
		const [num, den] = pairs[i];
		if (littleEndian) {
			data.writeInt32LE(num, i * 8);
			data.writeInt32LE(den, i * 8 + 4);
		} else {
			data.writeInt32BE(num, i * 8);
			data.writeInt32BE(den, i * 8 + 4);
		}
	}
	return { tag, type: 10, count: pairs.length, data };
}

/**
 * Write a 16-bit unsigned integer with the chosen TIFF byte order.
 * @param {Buffer} buf
 * @param {number} value
 * @param {number} offset
 * @param {boolean} littleEndian
 */
function writeU16(buf, value, offset, littleEndian) {
	if (littleEndian) {
		buf.writeUInt16LE(value, offset);
	} else {
		buf.writeUInt16BE(value, offset);
	}
}

/**
 * Write a 32-bit unsigned integer with the chosen TIFF byte order.
 * @param {Buffer} buf
 * @param {number} value
 * @param {number} offset
 * @param {boolean} littleEndian
 */
function writeU32(buf, value, offset, littleEndian) {
	if (littleEndian) {
		buf.writeUInt32LE(value, offset);
	} else {
		buf.writeUInt32BE(value, offset);
	}
}

/**
 * Serialize an IFD table and append out-of-line entry payloads starting at `dataCursor`.
 * @param {Buffer} tiff
 * @param {number} ifdOffset
 * @param {IfdEntrySpec[]} entries
 * @param {number} dataCursor
 * @param {boolean} littleEndian
 * @returns {number}
 */
function writeIfd(tiff, ifdOffset, entries, dataCursor, littleEndian) {
	let cursor = dataCursor;
	writeU16(tiff, entries.length, ifdOffset, littleEndian);
	for (let i = 0; i < entries.length; i += 1) {
		const entry = entries[i];
		const entryOffset = ifdOffset + 2 + i * 12;
		writeU16(tiff, entry.tag, entryOffset, littleEndian);
		writeU16(tiff, entry.type, entryOffset + 2, littleEndian);
		writeU32(tiff, entry.count, entryOffset + 4, littleEndian);
		if (entry.data) {
			entry.data.copy(tiff, cursor);
			writeU32(tiff, cursor, entryOffset + 8, littleEndian);
			cursor += entry.data.length;
		} else if (entry.inlineBytes) {
			entry.inlineBytes.copy(tiff, entryOffset + 8);
		} else if (entry.inlineU16 !== undefined) {
			// TIFF 6.0 left-justifies inline SHORT values at bytes 8..9 in both LE and BE.
			writeU16(tiff, entry.inlineU16, entryOffset + 8, littleEndian);
		} else if (entry.inlineU32 !== undefined) {
			writeU32(tiff, entry.inlineU32, entryOffset + 8, littleEndian);
		}
	}
	writeU32(tiff, 0, ifdOffset + 2 + entries.length * 12, littleEndian);
	return cursor;
}

/**
 * Compute byte length required by an IFD table and all of its out-of-line entry payloads.
 * @param {IfdEntrySpec[]} entries
 * @returns {{ tableSize: number, dataSize: number }}
 */
function measureIfd(entries) {
	let dataSize = 0;
	for (const entry of entries) {
		if (entry.data) { dataSize += entry.data.length; }
	}
	return { tableSize: 2 + entries.length * 12 + 4, dataSize };
}

/**
 * Build a TIFF EXIF payload supporting little-endian (`II`) and big-endian (`MM`) byte order.
 * @param {TiffExifOptions} [options]
 * @returns {Buffer}
 */
export function buildTiffExif(options = {}) {
	const {
		byteOrder = 'LE',
		make,
		model,
		dateTime,
		dateTimeOriginal,
		createDate,
		offsetTime,
		offsetTimeOriginal,
		offsetTimeDigitized,
		lens,
		focalLength,
		focalLength35mm,
		fNumber,
		exposureTime,
		iso,
		exposureBias,
		latitude,
		longitude,
	} = options;
	const littleEndian = byteOrder !== 'BE';

	/** @type {IfdEntrySpec[]} */
	const ifd0Entries = [];
	if (make !== undefined) { ifd0Entries.push(asciiEntry(0x010f, make)); }
	if (model !== undefined) { ifd0Entries.push(asciiEntry(0x0110, model)); }
	if (dateTime !== undefined) { ifd0Entries.push(asciiEntry(0x0132, dateTime)); }

	/** @type {IfdEntrySpec[]} */
	const exifEntries = [];
	if (dateTimeOriginal !== undefined) { exifEntries.push(asciiEntry(0x9003, dateTimeOriginal)); }
	if (createDate !== undefined) { exifEntries.push(asciiEntry(0x9004, createDate)); }
	if (offsetTime !== undefined) { exifEntries.push(asciiEntry(0x9010, offsetTime)); }
	if (offsetTimeOriginal !== undefined) { exifEntries.push(asciiEntry(0x9011, offsetTimeOriginal)); }
	if (offsetTimeDigitized !== undefined) { exifEntries.push(asciiEntry(0x9012, offsetTimeDigitized)); }
	if (lens !== undefined) { exifEntries.push(asciiEntry(0xa434, lens)); }
	if (focalLength !== undefined) { exifEntries.push(rationalEntry(0x920a, [focalLength], littleEndian)); }
	if (focalLength35mm !== undefined) { exifEntries.push(shortEntry(0xa405, focalLength35mm)); }
	if (fNumber !== undefined) { exifEntries.push(rationalEntry(0x829d, [fNumber], littleEndian)); }
	if (exposureTime !== undefined) { exifEntries.push(rationalEntry(0x829a, [exposureTime], littleEndian)); }
	if (iso !== undefined) {
		exifEntries.push(iso <= 0xffff ? shortEntry(0x8827, iso) : longEntry(0x8827, iso));
	}
	if (exposureBias !== undefined) { exifEntries.push(srationalEntry(0x9204, [exposureBias], littleEndian)); }

	/** @type {IfdEntrySpec[]} */
	const gpsEntries = [];
	if (latitude !== undefined) {
		gpsEntries.push(asciiEntry(0x0001, latitude >= 0 ? 'N' : 'S'));
		gpsEntries.push(rationalEntry(0x0002, toDmsRationals(latitude), littleEndian));
	}
	if (longitude !== undefined) {
		gpsEntries.push(asciiEntry(0x0003, longitude >= 0 ? 'E' : 'W'));
		gpsEntries.push(rationalEntry(0x0004, toDmsRationals(longitude), littleEndian));
	}

	// Reserve IFD0 pointer slots before measuring offsets.
	const exifPointerIndex = exifEntries.length > 0 ? ifd0Entries.length : -1;
	if (exifPointerIndex !== -1) { ifd0Entries.push(longEntry(0x8769, 0)); }
	const gpsPointerIndex = gpsEntries.length > 0 ? ifd0Entries.length : -1;
	if (gpsPointerIndex !== -1) { ifd0Entries.push(longEntry(0x8825, 0)); }

	const ifd0Offset = 8;
	const ifd0Size = measureIfd(ifd0Entries);
	const exifIfdOffset = ifd0Offset + ifd0Size.tableSize;
	const exifSize = exifEntries.length > 0 ? measureIfd(exifEntries) : { tableSize: 0, dataSize: 0 };
	const gpsIfdOffset = exifIfdOffset + exifSize.tableSize;
	const gpsSize = gpsEntries.length > 0 ? measureIfd(gpsEntries) : { tableSize: 0, dataSize: 0 };

	if (exifPointerIndex !== -1) { ifd0Entries[exifPointerIndex] = longEntry(0x8769, exifIfdOffset); }
	if (gpsPointerIndex !== -1) { ifd0Entries[gpsPointerIndex] = longEntry(0x8825, gpsIfdOffset); }

	let dataCursor = gpsIfdOffset + gpsSize.tableSize;
	const totalLength = dataCursor + ifd0Size.dataSize + exifSize.dataSize + gpsSize.dataSize;
	const tiff = Buffer.alloc(totalLength);

	tiff.write(littleEndian ? 'II' : 'MM', 0, 'ascii');
	writeU16(tiff, 42, 2, littleEndian);
	writeU32(tiff, ifd0Offset, 4, littleEndian);

	dataCursor = writeIfd(tiff, ifd0Offset, ifd0Entries, dataCursor, littleEndian);
	if (exifEntries.length > 0) {
		dataCursor = writeIfd(tiff, exifIfdOffset, exifEntries, dataCursor, littleEndian);
	}
	if (gpsEntries.length > 0) {
		writeIfd(tiff, gpsIfdOffset, gpsEntries, dataCursor, littleEndian);
	}

	return tiff;
}

/**
 * Wrap a TIFF EXIF payload in a JPEG APP1 segment inserted immediately after SOI (`0xFF 0xD8`).
 * @param {Buffer} baseJpeg
 * @param {Buffer} tiffPayload
 * @returns {Buffer}
 */
export function embedExifPayload(baseJpeg, tiffPayload) {
	const payload = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiffPayload]);
	const app1 = Buffer.alloc(4 + payload.length);
	app1[0] = 0xff;
	app1[1] = 0xe1;
	app1.writeUInt16BE(payload.length + 2, 2);
	payload.copy(app1, 4);
	return Buffer.concat([baseJpeg.subarray(0, 2), app1, baseJpeg.subarray(2)]);
}

/**
 * Build a minimal valid JPEG containing either structured EXIF tags or a raw TIFF payload.
 * @param {ExifJpegOptions} [options]
 * @returns {Buffer}
 */
export function buildExifJpeg({ baseJpeg = DEFAULT_BASE_JPEG, rawTiff, ...tiffOptions } = {}) {
	const tiff = rawTiff ?? buildTiffExif(tiffOptions);
	return embedExifPayload(baseJpeg, tiff);
}
