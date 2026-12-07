/** Generate artwork and the public-data snapshot separately from authored assets. */
import { globSync, existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import sharp from 'sharp';
import { loadSocial } from '../shared/data/atproto.js';
import { workerVariables } from './shared/environment.js';
import { imageVariants } from './shared/public-assets.js';
import { avatarSource, portraitIcon, actorCard } from './branding.js';

/** @param {string} root */
export async function prepareInputs(root) {
	const out = join(root, 'dist', 'inputs');
	await rm(out, { recursive: true, force: true });
	await mkdir(out, { recursive: true });
	const variables = workerVariables();
	if (!variables.ATPROTO_HANDLE) { throw new Error('ATPROTO_HANDLE must be configured'); }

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

	/** @param {Buffer} sourceBuffer @param {Array<{ path: string, size: number }>} variants */
	async function writeVariants(sourceBuffer, variants) {
		await Promise.all(variants.map(async ({ path, size }) => {
			const file = join(out, 'images', path);
			await mkdir(dirname(file), { recursive: true });
			await sharp(sourceBuffer).resize(size, size).png({ palette: true }).toFile(file);
		}));
	}

	// Rasterize only app SVGs that have unauthored PNG variants, concurrently with AT Protocol fetches.
	const appWork = Promise.all(manifests.map(async (manifest, index) => {
		const variants = variantsBySource.get(apps[index]);
		if (!variants?.length) { return; }
		const folder = join(root, dirname(manifest));
		const [svg, metadata] = await Promise.all([readFile(join(folder, 'icon.svg')), readFile(join(root, manifest), 'utf8')]);
		const { background_color: background = '#fff' } = JSON.parse(metadata);
		const raster = await sharp(svg).resize(512, 512).flatten({ background }).png().toBuffer();
		await writeVariants(raster, variants);
	}));

	const socialWork = (async () => {
		const social = await loadSocial(variables.ATPROTO_HANDLE);
		const cardPath = join(out, 'images', 'components', 'rpg-actor', 'social.png');
		const [, icon] = await Promise.all([
			mkdir(dirname(cardPath), { recursive: true }).then(async () => {
				await writeFile(cardPath, await actorCard(social));
			}),
			(async () => {
				const avatar = await avatarSource(social);
				const portrait = await portraitIcon(avatar);
				const avatarVariants = variantsBySource.get('avatar') ?? [];
				const iconVariants = variantsBySource.get('icon') ?? [];
				await Promise.all([
					avatarVariants.length ? writeVariants(avatar, avatarVariants) : Promise.resolve(),
					iconVariants.length
						? sharp(Buffer.from(portrait)).png().toBuffer().then((buffer) => { return writeVariants(buffer, iconVariants); })
						: Promise.resolve(),
				]);
				return portrait;
			})(),
		]);
		return { social, icon };
	})();

	const [, { social, icon }] = await Promise.all([appWork, socialWork]);
	return { social, apps, origin: variables.SITE_ORIGIN, icon };
}
