# Adding a Component or Kit

Follow this guide to add a standalone Custom Element under `/components/<tag>/` or a multi-element kit under `/components/<kit>/`.

## 1. Package layout & contract

Create a self-contained directory at `client/components/<name>/`:

- `index.js` — ES module entry registering the element(s) with literal tag names in `customElements.define(...)` (kits export all elements and give each a distinct tag name).
- `styles.css` (optional) — element-scoped styles using documented CSS custom properties.
- `package.json` — package metadata (`"type": "module"`, `"license": "MIT"`, `"customElements": "./custom-elements.json"`, `"exports"`). Kits declare acyclic dependencies on other kits here.
- `LICENSE` — MIT license text.
- `custom-elements.json` — generated Custom Elements Manifest.
- `README.md` — minimal pointer linking to the component's live site documentation page and `./custom-elements.json` (do not duplicate usage guides or API tables here).

Component constraints:

- Never import from site, app, or server modules.
- Pass state down with attributes and report state changes up with composed, bubbling events.
- Provide useful native HTML or Declarative Shadow DOM fallback so pages render sensibly without JavaScript.
- For Game Kit documentation examples, reuse art from `/games/aether-wing/` (or author new art there if an example needs it).

## 2. JSDoc & Custom Elements Manifest

- Document every registered class and all public `@attr`, `@fires`, `@slot`, `@cssprop`, `@csspart`, and public members in JSDoc (`@internal` excludes internal properties/methods; `@markup` and `@listens` capture light-DOM hooks and listened events for site docs).
- Run `npm run cem:generate` to regenerate `custom-elements.json` (both root and package manifests) and commit the updated files. `npm run cem:check` validates schema, registration links, completeness, and freshness.

## 3. Site catalog & documentation page

- Add metadata to `componentCatalog` or `kitCatalog` in `build/component-catalog.js`, and expose the component's `custom-elements.json` declaration for build templates.
- Register the documentation route(s) in `shared/routes.js` (`sitemap: true`, `heading`).
- Add the site documentation page in `build/templates/`:
  - Render live examples alongside syntax-highlighted HTML via `codeExample` (`shared/templates/code-example.js`).
  - Generate API tables directly from the component/kit's `custom-elements.json` so attributes, events, slots, and CSS custom properties stay in sync.
  - For kits, make the kit index a step-by-step tutorial (introducing one element per step) and give each element its own reference page.
- Optionally add package subpath exports in root `package.json` and lazy dynamic imports in `client/enhance/index.js`.

## 4. Verify & test

- Cover live examples with JS on and off in `test/components/<slug>.test.js`. Keep catalog visibility, published package files and manifest definitions in `test/components/catalog.test.js`. Consumer apps cover only the integration.
- Run the checks and branch preview deployment in [AGENTS.md](../AGENTS.md#testing--verification), then `npm test -- test/components/<slug> test/components/catalog`.
