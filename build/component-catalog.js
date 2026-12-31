import appInstallManifest from '../client/components/app-install/custom-elements.json' with { type: 'json' };
import codeBlockManifest from '../client/components/code-block/custom-elements.json' with { type: 'json' };
import composeDialogManifest from '../client/components/compose-dialog/custom-elements.json' with { type: 'json' };
import geoLocationManifest from '../client/components/geo-location/custom-elements.json' with { type: 'json' };
import imageCarouselManifest from '../client/components/image-carousel/custom-elements.json' with { type: 'json' };
import imageThumbnailManifest from '../client/components/image-thumbnail/custom-elements.json' with { type: 'json' };
import postCardManifest from '../client/components/post-card/custom-elements.json' with { type: 'json' };
import gameKitPackage from '../client/components/game-kit/package.json' with { type: 'json' };
import postComposerManifest from '../client/components/post-composer/custom-elements.json' with { type: 'json' };
import postLikeManifest from '../client/components/post-like/custom-elements.json' with { type: 'json' };
import pushSubscriptionManifest from '../client/components/push-subscription/custom-elements.json' with { type: 'json' };
import relativeTimeManifest from '../client/components/relative-time/custom-elements.json' with { type: 'json' };
import siteAccountManifest from '../client/components/site-account/custom-elements.json' with { type: 'json' };
import webCounterManifest from '../client/components/web-counter/custom-elements.json' with { type: 'json' };
import { paths } from '../shared/routes.js';
import { declarationFor } from './shared/cem-docs.js';

/** @type {Map<string, import('./shared/cem-docs.js').ManifestDeclaration>} */
export const componentDeclarations = new Map([
	['app-install', declarationFor(appInstallManifest, 'app-install')],
	['code-block', declarationFor(codeBlockManifest, 'code-block')],
	['compose-dialog', declarationFor(composeDialogManifest, 'compose-dialog')],
	['geo-location', declarationFor(geoLocationManifest, 'geo-location')],
	['image-carousel', declarationFor(imageCarouselManifest, 'image-carousel')],
	['image-thumbnail', declarationFor(imageThumbnailManifest, 'image-thumbnail')],
	['post-card', declarationFor(postCardManifest, 'post-card')],
	['post-composer', declarationFor(postComposerManifest, 'post-composer')],
	['post-like', declarationFor(postLikeManifest, 'post-like')],
	['push-subscription', declarationFor(pushSubscriptionManifest, 'push-subscription')],
	['relative-time', declarationFor(relativeTimeManifest, 'relative-time')],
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
	tag: 'compose-dialog',
	name: 'Compose Dialog',
	path: paths.composeDialog,
	module: `${paths.composeDialog}index.js`,
	stylesheet: `${paths.composeDialog}styles.css`,
	manifest: `${paths.composeDialog}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/compose-dialog',
	description: 'Modal compose dialog with reply-context previews, light-dismiss fallback, and URL history cleanup.',
}, {
	tag: 'geo-location',
	name: 'Geo Location',
	path: paths.geoLocation,
	module: `${paths.geoLocation}index.js`,
	stylesheet: `${paths.geoLocation}styles.css`,
	manifest: `${paths.geoLocation}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/geo-location',
	description: 'Reverse-geocoded place name display for latitude/longitude coordinates with a zero-JS <data> fallback and live client-side updates.',
}, {
	tag: 'image-carousel',
	name: 'Image Carousel',
	path: paths.imageCarousel,
	module: `${paths.imageCarousel}index.js`,
	stylesheet: `${paths.imageCarousel}styles.css`,
	manifest: `${paths.imageCarousel}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/image-carousel',
	description: 'Horizontal scroll-snapping image peek carousel (25% of the next image visible on the right) with accessible controls, markers, and live slide announcements.',
}, {
	tag: 'image-thumbnail',
	name: 'Image Thumbnail',
	path: paths.imageThumbnail,
	module: `${paths.imageThumbnail}index.js`,
	stylesheet: `${paths.imageThumbnail}styles.css`,
	manifest: `${paths.imageThumbnail}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/image-thumbnail',
	description: 'Rounded image thumbnail with a toggleable lightbox modal, EXIF captions, carousel navigation, Back/Forward history, View Transition zoom, and a zero-JS :target fallback.',
}, {
	tag: 'post-card',
	name: 'Post Card',
	path: paths.postCard,
	module: `${paths.postCard}index.js`,
	stylesheet: `${paths.postCard}styles.css`,
	manifest: `${paths.postCard}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/post-card',
	description: 'Responsive post and photo card with custom badge popovers, integrated <image-thumbnail> and <image-carousel> photos, and collapsible <details> photo metadata.',
}, {
	tag: 'post-composer',
	name: 'Post Composer',
	path: paths.postComposer,
	module: `${paths.postComposer}index.js`,
	stylesheet: `${paths.postComposer}styles.css`,
	manifest: `${paths.postComposer}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/post-composer',
	description: 'Progressive post and reply composer with local media previews, clipboard image paste, validation, and XHR upload progress.',
}, {
	tag: 'post-like',
	name: 'Post Like',
	path: paths.postLike,
	module: `${paths.postLike}index.js`,
	stylesheet: `${paths.postLike}styles.css`,
	manifest: `${paths.postLike}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/post-like',
	description: 'Optimistic inline like toggle button wrapping a server-backed form with serialized requests and a sparkle animation.',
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
	tag: 'relative-time',
	name: 'Relative Time',
	path: paths.relativeTime,
	module: `${paths.relativeTime}index.js`,
	stylesheet: `${paths.relativeTime}styles.css`,
	manifest: `${paths.relativeTime}custom-elements.json`,
	source: 'https://github.com/jessehattabaugh/jessehattabaugh-com/tree/main/client/components/relative-time',
	description: 'Live, timezone-aware relative date wrapper that upgrades a semantic <time> element with a localized absolute tooltip.',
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
