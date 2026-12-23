# jessehattabaugh.com

Personal website, progressive web app gallery, and portable Web Component collection built directly on web standards and Cloudflare Workers + D1.

## Engineering highlights

- **HATEOAS hypermedia architecture:** Server responses emit semantic `<a href>` navigation and `<form>` mutation affordances from a single shared template source (`shared/html.js`) used by both Node SSG (`build/build.js`) and the Cloudflare Worker (`server/index.js`).
- **Zero-JS baseline with progressive enhancement:** Every core flow works with JavaScript disabled. JavaScript layers on `X-Fragment` view-transition swaps, Speculation Rules, Custom Elements, Declarative Shadow DOM, WebAuthn passkeys, Web Push, Service Workers, Geolocation, and DeviceMotion via feature detection.
- **No bundler or UI framework:** Client JavaScript (native ES modules + import attributes) and CSS (`@layer`, native nesting, custom properties, `light-dark()`) are authored and published byte-for-byte.
- **Type safety without a transpile step:** Plain ES modules are strictly checked across Node, Worker, browser main-thread, service-worker, and test TypeScript projects (`tsc -b`) via JSDoc annotations, alongside generated Custom Elements Manifests (`custom-elements.json`).
- **Real-browser E2E & Lighthouse verification:** Every branch deploys to an isolated Cloudflare Worker version with a disposable per-branch D1 database and runs Playwright tests across Desktop/Mobile Chrome (JS on and JS off) plus Lighthouse >= 90 audits.

## Explore on the live site

- [Apps](/apps/) — **Crunch Time**, **Lightsfinder**, **Jessages**, and **Rainbow Hour**, each with a dedicated `/apps/<slug>/about/` documentation page.
- [Components](/components/) — Standalone Custom Elements (**Code Block**, **Web Counter**) and **Game Kit**, with live examples and CEM-driven API tables.
- [Games](/games/) — **Aether Wing**, a faux-3D arcade shooter authored in HTML/CSS with Game Kit.
- [Colophon](/colophon/) — Architectural notes and live source links.

## Project layout

| Directory | Execution domain |
| --- | --- |
| `build/` | Node.js static site generation, icon rasterization, CEM generation, and deployment tooling |
| `server/` | Cloudflare Worker HTTP/scheduled handlers, auth, D1 data access, migrations, and app templates |
| `client/` | Browser scripts, colocated `sw.js` service workers, CSS, manifests, artwork, and Custom Elements |
| `shared/` | Cross-runtime modules (HTML escaping, route catalog, shared layout, Rainbow Hour solar/weather logic) |
| `test/` | Deployed-preview Playwright functional suites, fixtures, and Lighthouse audits |

## Getting started

**Prerequisites:** Node.js 22+ and, for preview deployments or E2E suites, Cloudflare access (`npx wrangler login` or API tokens).

1. Install dependencies and copy environment defaults:

```sh
npm ci
cp .dev.vars.example .dev.vars
```

   See [.dev.vars.example](.dev.vars.example) for local secrets and optional settings (for example `node build/generate-vapid-keys.js` populates local `SESSION_SECRET`, `VAPID_*`, and `OWNER_SETUP_TOKEN`).

2. Run type checks, CEM validation, linting, and the static build:

```sh
npm run check
npm run lint
npm run build
```

   Use `npm run dev` for local Wrangler inspection.

3. Deploy and test on a non-`main` branch (Chromium installed once via `npx playwright install chromium`):

```sh
npm run deploy:preview
# Select one area or combine related paths.
npm test -- test/apps/crunch-time.test.js
npm test -- test/apps/messages/toolbar test/platform/install
npm test -- test/components/game-kit
npm test -- test/platform/auth
npm test -- test/lighthouse
# Rank individual durations with one worker and no retries.
npm run test:timings -- test/apps/messages/media
# Run the complete suite for broad changes.
npm test
```

   Pass `--list` after a filter to preview the selection without contacting the deployment. Use `npm.cmd` in PowerShell to forward flags. Omit filters from `npm run test:timings` to profile the entire suite. It lists up to ten slow passes and ten slow unsuccessful cases separately. It writes all measured durations and the slowest step in each case to `test-results/timings.json`. Save a copy before the next run clears the output directory.

   `deploy:preview` creates/reuses an isolated `jessehattabaugh-com-preview-<branch>` D1 database (delete it after merging). Stateful E2E suites require `CLOUDFLARE_ACCOUNT_ID` and `E2E_CLOUDFLARE_API_TOKEN` in `.dev.vars`. Real email delivery requires `E2E_EMAIL_FLOW=1` and a controlled `E2E_EMAIL_DOMAIN`. Live push delivery requires `E2E_PUSH_FLOW=1`.

## Documentation

- [AGENTS.md](AGENTS.md) — Coding standards and architectural rules for AI agents and contributors
- [docs/apps.md](docs/apps.md) — Guide to adding a new progressive web app
- [docs/components.md](docs/components.md) — Guide to adding a standalone Custom Element or kit
