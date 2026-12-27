/** Render registered pages; publish browser modules and assets exactly as authored. */
import * as fs from 'node:fs/promises';
import { globSync } from 'node:fs';
import { dirname, join, relative, basename } from 'node:path';
import { Hono } from 'hono';
import { toSSG } from 'hono/ssg';
import { prepareInputs } from './prepare-inputs.js';
import { projectManifest } from './shared/manifest.js';
import { ROOT } from './shared/preview.js';
import { sitemapFiles } from './shared/public-assets.js';
import { staticRoutes } from '../shared/routes.js';
import { render } from '../shared/html.js';
import { loadLanguages } from '../shared/code-highlight.js';
import { SECURITY_HEADERS } from '../shared/security-headers.js';
import { componentCatalog, kitCatalog } from './component-catalog.js';

const out = join(ROOT, 'dist', 'client');
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(out, { recursive: true });

/** @type {Map<string, Promise<unknown>>} */
const createdDirs = new Map();
/** @param {string} dir */
function ensureDir(dir) {
	let pending = createdDirs.get(dir);
	if (!pending) {
		pending = fs.mkdir(dir, { recursive: true });
		createdDirs.set(dir, pending);
	}
	return pending;
}

/** Fail on output collisions rather than silently overwriting an authored file.
 * @param {string} path @param {string | Uint8Array} content */
async function publish(path, content) {
	const target = join(out, path);
	await ensureDir(dirname(target));
	await fs.writeFile(target, content, { flag: 'wx' });
}

/** Copy a static file directly without loading it into heap buffers, failing on collisions.
 * @param {string} source @param {string} path */
async function copyAsset(source, path) {
	const target = join(out, path);
	await ensureDir(dirname(target));
	await fs.copyFile(source, target, fs.constants.COPYFILE_EXCL);
}

// Client paths ARE public paths. No dependency discovery, rewriting, bundling,
// transpilation or minification: imports and URLs are resolved by the browser.
const clientRoot = join(ROOT, 'client');
const inputsPromise = prepareInputs(ROOT, out);
const languagesPromise = loadLanguages(['html', 'css', 'javascript', 'bash']);
const templatesPromise = Promise.all(staticRoutes.map(async (route) => {
	const [module, name] = route.template;
	const template = (await import(new URL(`../${module}`, import.meta.url).href))[name];
	if (typeof template !== 'function') { throw new Error(`Missing template ${module}#${name}`); }
	return { route, template };
}));
const copyPromise = Promise.all([
	...globSync('client/**/*', { cwd: ROOT, exclude: ['**/AGENTS.md', '**/tsconfig*.json'], withFileTypes: true })
		.filter((entry) => { return entry.isFile(); })
		.map((entry) => {
			const source = join(entry.parentPath, entry.name);
			return copyAsset(source, relative(clientRoot, source));
		}),
	// These pure Rainbow Hour modules are shared with the server. Publish only this
	// explicitly public feature, never the root shared directory (templates/data).
	...globSync('shared/rainbow-hour/*.js', { cwd: ROOT, withFileTypes: true })
		.filter((entry) => { return entry.isFile(); })
		.map((entry) => {
			const source = join(entry.parentPath, entry.name);
			return copyAsset(source, relative(ROOT, source));
		}),
	// Self-host only the upstream ES modules the browser renderer imports.
	...[
		'core.min.js', 'languages/xml.min.js', 'languages/css.min.js',
		'languages/javascript.min.js', 'languages/bash.min.js',
	].map((path) => {
		return copyAsset(join(ROOT, 'node_modules/@highlightjs/cdn-assets/es', path), `vendor/highlightjs/${path}`);
	}),
	copyAsset(join(ROOT, 'node_modules/@highlightjs/cdn-assets/LICENSE'), 'vendor/highlightjs/LICENSE'),
	copyAsset(join(ROOT, 'shared/code-highlight.js'), 'shared/code-highlight.js'),
	copyAsset(join(ROOT, 'shared/media/exif.js'), 'shared/media/exif.js'),
	copyAsset(join(ROOT, 'shared/messages/composer.js'), 'shared/messages/composer.js'),
]);

const [{ origin, icon }, , loadedTemplates] = await Promise.all([
	inputsPromise,
	languagesPromise,
	templatesPromise,
	copyPromise,
]);

const site = new Hono();
const seen = new Set();
// Register static routes in deterministic catalog order after concurrent imports settle.
for (const { route, template } of loadedTemplates) {
	if (seen.has(route.path)) { throw new Error(`Duplicate static route: ${route.path}`); }
	seen.add(route.path);
	site.get(route.path, (context) => {
		return context.html(render(template({ query: new URLSearchParams(), origin, route })));
	});
}
const generated = await toSSG(site, fs, { dir: out });
if (!generated.success) { throw generated.error ?? new Error('Static rendering failed'); }
// Move 404 output to the filename the asset binding serves for missing routes.
await fs.rename(join(out, '404/index.html'), join(out, '404.html'));
await fs.rm(join(out, '404'), { recursive: true, force: true });

const sitemap = sitemapFiles(origin);
const staticHeaders = [
	'/*',
	...Object.entries(SECURITY_HEADERS).map(([name, value]) => { return `  ${name}: ${value}`; }),
	'  Cache-Control: public, max-age=300, stale-while-revalidate=86400',
	'',
	'/vendor/highlightjs/*',
	'  ! Cache-Control',
	'  Cache-Control: public, max-age=86400, stale-while-revalidate=604800',
	'',
	'/fonts/*',
	'  ! Cache-Control',
	'  Cache-Control: public, max-age=31536000, immutable',
	'',
	'/apps/*/sw.js',
	'  ! Cache-Control',
	'  Cache-Control: public, max-age=0, must-revalidate',
	'',
].join('\n');
const rootManifest = /** @type {import('custom-elements-manifest/schema').Package} */ (
	JSON.parse(await fs.readFile(join(ROOT, 'custom-elements.json'), 'utf8'))
);
const publicManifest = `${JSON.stringify(projectManifest(rootManifest, 'client'), null, '\t')}\n`;
const publicCatalog = `${JSON.stringify({ components: componentCatalog, kits: kitCatalog }, null, '\t')}\n`;
await Promise.all([
	publish('_headers', staticHeaders),
	publish('custom-elements.json', publicManifest),
	publish('components/catalog.json', publicCatalog),
	publish('sitemap.xml', sitemap.xml), publish('robots.txt', sitemap.robots),
	publish('branding/icon.svg', icon),
]);
console.log(`Published ${generated.files.length} pages and native browser assets to ${basename(out)}.`);
