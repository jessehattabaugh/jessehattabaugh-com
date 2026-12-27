/** Shared limits, accepted MIME types, and solar-angle badge assessment for Rainbow Hour photo posts. */
import {
	RAINBOW_SUN_ALT_MIN_DEG,
	RAINBOW_SUN_ALT_DEFAULT_MAX_DEG,
	RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG,
	sunPosition,
} from './solar.js';
import { hasTimezoneOffset } from '../media/exif.js';

export const RAINBOW_MAX_MESSAGE_LENGTH = 500;
export const RAINBOW_MAX_ALT_LENGTH = 300;
export const RAINBOW_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
export const RAINBOW_MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const RAINBOW_MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;

/**
 * Evaluate the sun's altitude at a photo's capture location and timezone-aware timestamp.
 * Returns a badge descriptor when the sun sat within the physical rainbow band (2°–42°).
 * @param {{ latitude: number | null, longitude: number | null, takenAt: string | null }} photo
 * @returns {{ altitudeDeg: number, isPrime: boolean, label: string, detail: string } | null}
 */
export function assessPhotoSunAngle({ latitude, longitude, takenAt }) {
	if (latitude === null || longitude === null || !takenAt || !hasTimezoneOffset(takenAt)) {
		return null;
	}
	const dateMs = Date.parse(takenAt);
	if (!Number.isFinite(dateMs)) {
		return null;
	}
	const { altitudeDeg } = sunPosition(dateMs, latitude, longitude);
	if (altitudeDeg < RAINBOW_SUN_ALT_MIN_DEG || altitudeDeg > RAINBOW_SUN_ALT_PHYSICAL_MAX_DEG) {
		return null;
	}
	const roundedDeg = Math.round(altitudeDeg);
	const isPrime = altitudeDeg <= RAINBOW_SUN_ALT_DEFAULT_MAX_DEG;
	return {
		altitudeDeg: roundedDeg,
		isPrime,
		label: 'Taken during Rainbow Hour',
		detail: isPrime
			? `Sun ${roundedDeg}° — prime rainbow conditions`
			: `Sun ${roundedDeg}° — rainbow conditions`,
	};
}
