/** Generate artwork separately from authored assets.
 * `sharp` is a build-only devDependency used to rasterize the avatar and unauthored
 * app PNG icons without shipping an image library to the Worker or browser. */
import { globSync, existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import sharp from 'sharp';
import { workerVariables } from './shared/environment.js';
import { imageVariants } from './shared/public-assets.js';
import { readPortraitSource, avatarSource, portraitPhoto, profileAvatarPhoto, readGlobeSource, siteIconSource, siteIcon } from './branding.js';

/**
 * @param {string} root
 * @param {string} outDir Target public directory (`dist/client`) so images are written once.
 */
export async function prepareInputs(root, outDir) {
	const variables = workerVariables();
	/** @type {Map<string, Promise<unknown>>} */
	const dirs = new Map();
	/** @param {string} dir */
	function ensureDir(dir) {
		let pending = dirs.get(dir);
		if (!pending) {
			pending = mkdir(dir, { recursive: true });
			dirs.set(dir, pending);
		}
		return pending;
	}

	const manifests = globSync('client/apps/*/manifest.webmanifest', { cwd: root });
	const apps = manifests.map((path) => { return basename(dirname(path)); });
	const pendingVariants = imageVariants(apps).filter(({ path }) => {
		// Authored images already have their final bytes and take precedence.
		return !existsSync(join(root, 'client', path));
	});
	/** @type {Map<string, Array<{ path: string, size: number }>>} */
	const variantsBySource = new Map();
	for (const { path, source, size } of pendingVariants) {
		const list = variantsBySource.get(source);
		if (list) { list.push({ path, size }); } else { variantsBySource.set(source, [{ path, size }]); }
	}

	/** @param {import('sharp').Sharp} pipeline @param {Array<{ path: string, size: number }>} variants */
	async function writeVariants(pipeline, variants) {
		await Promise.all(variants.map(async ({ path, size }) => {
			const file = join(outDir, path);
			await ensureDir(dirname(file));
			await pipeline.clone().resize(size, size).png({ palette: true }).toFile(file);
		}));
	}

	// Rasterize only app SVGs that have unauthored PNG variants.
	const appWork = Promise.all(manifests.map(async (manifest, index) => {
		const variants = variantsBySource.get(apps[index]);
		if (!variants?.length) { return; }
		const folder = join(root, dirname(manifest));
		const [svg, metadata] = await Promise.all([readFile(join(folder, 'icon.svg')), readFile(join(root, manifest), 'utf8')]);
		const { background_color: background = '#fff' } = JSON.parse(metadata);
		const pipeline = sharp(svg).resize(512, 512).flatten({ background });
		await Promise.all(variants.map(async ({ path, size }) => {
			const file = join(outDir, path);
			await ensureDir(dirname(file));
			const resized = size === 512 ? pipeline.clone() : pipeline.clone().resize(size, size);
			await resized.png({ palette: true }).toFile(file);
		}));
	}));

	const brandingWork = (async () => {
		const [jpeg, globe] = await Promise.all([readPortraitSource(), readGlobeSource()]);
		const portraitPath = join(outDir, 'branding', 'portrait.webp');
		const avatarPromise = avatarSource(jpeg);
		const photoPromise = ensureDir(dirname(portraitPath))
			.then(() => { return portraitPhoto(jpeg); })
			.then((buffer) => { return writeFile(portraitPath, buffer); });

		const [avatar, site, icon] = await Promise.all([
			avatarPromise,
			siteIconSource(globe),
			siteIcon(globe),
		]);
		const profileAvatarPath = join(outDir, 'branding', 'avatar-256.webp');
		const profileAvatarPromise = ensureDir(dirname(profileAvatarPath))
			.then(() => { return profileAvatarPhoto(avatar); })
			.then((buffer) => { return writeFile(profileAvatarPath, buffer); });
		const avatarVariants = variantsBySource.get('avatar') ?? [];
		const siteVariants = variantsBySource.get('site') ?? [];
		const iconVariants = variantsBySource.get('icon') ?? [];
		await Promise.all([
			photoPromise,
			profileAvatarPromise,
			avatarVariants.length ? writeVariants(sharp(avatar), avatarVariants) : Promise.resolve(),
			siteVariants.length ? writeVariants(sharp(site), siteVariants) : Promise.resolve(),
			iconVariants.length ? writeVariants(sharp(Buffer.from(icon)), iconVariants) : Promise.resolve(),
		]);
		return icon;
	})();

	const [, icon] = await Promise.all([appWork, brandingWork]);
	return { apps, origin: variables.SITE_ORIGIN, icon };
}
