# Adding an App

Follow this guide to add a new progressive web app under `/apps/<slug>/`.

## 1. Create domain files

Create the server and client directories for `<slug>`:

- `server/apps/<slug>/worker.js` — request handler(s) authorizing, validating, persisting, and returning `htmlResponse()` or `redirect()`.
- `server/apps/<slug>/data.js` — prepared D1 statements (`env.DB.prepare(...).bind(...)`).
- `server/apps/<slug>/templates.js` — pure `(data) => Raw` page and fragment functions using `layout({ ..., app: '<slug>', user })`.
- `client/apps/<slug>/app.js` — optional feature-detected progressive enhancement.
- `client/apps/<slug>/styles.css` — app stylesheet loaded after `/styles/app.css`.
- `client/apps/<slug>/sw.js` — service worker scoped to `/apps/<slug>/` (never cache private/authenticated pages or mutations).
- `client/apps/<slug>/manifest.webmanifest` — PWA manifest referencing relative icons. Set `id` to `/apps/<slug>/` because browsers resolve IDs against the origin. Use `./` for `scope` and `start_url`.
- `client/apps/<slug>/icon.svg` — app icon (`build/prepare-inputs.js` rasterizes `icon-32.png`, `apple-touch-icon.png`, `icon-192.png`, and `icon-512.png` automatically unless authored PNGs are present).
- `client/apps/<slug>/offline.html` (optional) — public offline fallback served by `sw.js`.

If pure logic must run in both the Worker and the browser/service worker, place it in `shared/<slug>/` and explicitly copy those browser-safe modules in `build/build.js`.

## 2. Database schema & environment

- Add an additive SQL migration in `server/db/migrations/` and update `server/db/schema.sql`.
- Document any new environment variables or secrets in `.dev.vars.example`, and allow-list non-secret vars in `build/shared/environment.js` (or secrets in `build/upload-secrets.js`).

## 3. Register routes & Worker bindings

- Register the app's dynamic route(s) and its static documentation route (`/apps/<slug>/about/` with `sitemap: true` and `heading`) in `shared/routes.js`.
- Bind the handler(s) in `routeHandlers` in `server/index.js`.
- If the app uses shared `/login` redirects, add its path to `returnTarget()` in `server/auth/service.js`.
- Exclude non-navigable mutation/media/feed endpoints from Speculation Rules in `shared/templates/layout.js` (and adjust `wrangler.jsonc` `run_worker_first` exclusions if static assets need bypassing).

## 4. Document the app on the site

- Add the app's documentation page in `build/templates/app-docs.js` explaining what it does, its zero-JS baseline vs. progressive enhancements, privacy/storage/offline behavior, and any rate/size limits. Do not duplicate this documentation in a separate `README.md`.
- Add the app card and documentation link to `build/templates/apps.js`, and link to the documentation page from the app's own template (`server/apps/<slug>/templates.js`).

## 5. Verify & test

- Cover the app's unique core flows with JS on and off in `test/apps/<slug>.test.js` or split by responsibility under `test/apps/<slug>/`. Shared behavior belongs in `test/components/` or `test/platform/`.
- Check public routes in `test/site/` and include a representative core page in `test/lighthouse/core.test.js`.
- Run the checks and branch preview deployment in [AGENTS.md](../AGENTS.md#testing--verification), then `npm test -- test/apps/<slug>`. For a new app, include `test/site` and `test/lighthouse`.
