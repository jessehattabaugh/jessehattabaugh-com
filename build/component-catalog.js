import appInstallManifest from '../client/components/app-install/custom-elements.json' with { type: 'json' };
import codeBlockManifest from '../client/components/code-block/custom-elements.json' with { type: 'json' };
import gameKitPackage from '../client/components/game-kit/package.json' with { type: 'json' };
import pushSubscriptionManifest from '../client/components/push-subscription/custom-elements.json' with { type: 'json' };
import siteAccountManifest from '../client/components/site-account/custom-elements.json' with { type: 'json' };
import webCounterManifest from '../client/components/web-counter/custom-elements.json' with { type: 'json' };
import { paths } from '../shared/routes.js';
import { declarationFor } from './shared/cem-docs.js';

/** @type {Map<string, import('./shared/cem-docs.js').ManifestDeclaration>} */
export const componentDeclarations = new Map([
	['app-install', declarationFor(appInstallManifest, 'app-install')],
	['code-block', declarationFor(codeBlockManifest, 'code-block')],
	['push-subscription', declarationFor(pushSubscriptionManifest, 'push-subscription')],
	['site-account', declarationFor(siteAccountManifest, 'site-account')],
	['web-counter', declarationFor(webCounterManifest, 'web-counter')],
]);

/** Catalog metadata. Add a component here, its page/route, and its browser tests. */
export const componentCatalog = [{
	tag: 'app-install',
	name: 'App Install',
	path: paths.appInstall,
	module: `${paths.appInstall}index.js`,
	stylesheet: `${paths.appInstall}styles.css`,
	manifest: `${paths.appInstall}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/app-install',
	description: 'Progressive web app installation using native <install>, beforeinstallprompt, navigator.install(), and a browser-tailored fallback link.',
}, {
	tag: 'code-block',
	name: 'Code Block',
	path: paths.codeBlock,
	module: `${paths.codeBlock}index.js`,
	stylesheet: `${paths.codeBlock}styles.css`,
	manifest: `${paths.codeBlock}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/code-block',
	description: 'Syntax-highlighted HTML, CSS, JavaScript, and shell blocks that color-render on the server and re-highlight live.',
}, {
	tag: 'push-subscription',
	name: 'Push Subscription',
	path: paths.pushSubscription,
	module: `${paths.pushSubscription}index.js`,
	stylesheet: `${paths.pushSubscription}styles.css`,
	manifest: `${paths.pushSubscription}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/push-subscription',
	description: 'Progressive Web Push opt-in wrapping a server-backed form, PushManager sync, and a browser-tailored fallback link.',
}, {
	tag: 'site-account',
	name: 'Site Account',
	path: paths.siteAccount,
	module: `${paths.siteAccount}index.js`,
	stylesheet: `${paths.siteAccount}styles.css`,
	manifest: `${paths.siteAccount}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/site-account',
	description: 'Avatar trigger button with single-line identity and a native popover account menu that collapses to the avatar on narrow screens.',
}, {
	tag: 'web-counter',
	name: 'Web Counter',
	path: paths.webCounter,
	module: `${paths.webCounter}index.js`,
	stylesheet: `${paths.webCounter}styles.css`,
	manifest: `${paths.webCounter}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/web-counter',
	description: 'A mechanical odometer page-view counter with Declarative Shadow DOM and a plain HTML fallback.',
}];

export const gameKitCatalog = {
	id: 'game-kit',
	name: 'Game Kit',
	path: paths.gameKit,
	module: `${paths.gameKit}index.js`,
	stylesheet: `${paths.gameKit}styles.css`,
	manifest: `${paths.gameKit}custom-elements.json`,
	package: `${paths.gameKit}package.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/game-kit',
	description: 'Custom elements for viewports, parallax layers, sprites, input, and scenes—walk through building Aether Wing piece by piece.',
	dependencies: gameKitPackage.dependencies,
};

export const kitCatalog = [gameKitCatalog];
