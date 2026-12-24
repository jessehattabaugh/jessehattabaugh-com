# AGENTS.md

Guidelines for coding agents working in this repository. Keep code minimal, standards-based, accessible, and fast. Follow [docs/apps.md](docs/apps.md) when adding an app and [docs/components.md](docs/components.md) when adding a component or kit.

## Architecture & core principles

- **Web platform first:** No SPA framework, client-side router, bundler, transpiler, or CSS preprocessor. Browser JS and CSS under `client/` are published byte-for-byte; justify any new runtime dependency.
- **No-JS baseline:** Every core flow must work with JavaScript disabled via native `<a href>` navigation and `<form>` submissions. Browser-only capabilities (WebAuthn, Geolocation, Web Push, DeviceMotion, Speech, Install) are optional, feature-detected enhancements with working no-JS alternatives. Protocol JSON is restricted to browser capability ceremonies (WebAuthn and push subscription status).
- **HATEOAS & HTTP semantics:** Links navigate; forms mutate. Authorize in the Worker before rendering and omit disallowed forms. Redirect unauthenticated protected requests to `/login` (`302`), successful mutations with `303` Redirect-after-POST, and validation failures with `422` re-rendering all submitted values and inline errors. Serve full documents or bare fragments from the same URL and template via `X-Fragment: true`.
- **One template source:** Templates are pure `(data) => Raw` functions using `html` from `shared/html.js`. Never concatenate untrusted strings into HTML; pass `new Raw(...)` only for trusted nested template output. Page templates call their fragment template directly.
- **Single route catalog:** Declare URLs, methods, handlers, static template exports, headings, sitemap flags, and navigation metadata once in `shared/routes.js`; import derived `paths` instead of duplicating URLs.

## Directory organization & assets

- **Execution boundaries:** `build/` (Node), `server/` (Cloudflare Worker + `server/db/`), `client/` (browser code mirrored 1:1 to public URLs), `shared/` (only true cross-domain reuse; browser-safe shared modules are published explicitly), and `test/` (deployed-preview E2E suites). Reserve `<domain>/shared/` for multi-consumer reuse within one domain.
- **Static assets:** Store authored artwork and static data in matching file types (`.svg`, `.css`, `.json`), never duplicated in JS strings. Name web app manifests `manifest.webmanifest`.

## Version control & branching

- **Single `main` branch:** `main` must remain deployable at all times. NEVER commit directly to `main`.
- **Feature branches:** Create a new feature branch for each task/conversation. Keep history linear—NEVER merge `main` into a feature branch; always `git rebase main` instead.
- **Atomic commits:** Each commit MUST represent a single, discrete concern (e.g., separate refactoring, bug fixes, and new features into distinct commits) so reviewers can inspect changes one commit at a time.
  - Include the tests (or test updates) required to verify the change in the same commit.
- **Descriptive messages:** Write commit messages and PR descriptions that explain **what** changed and **why**, not **how** the code implements it.
- **Pull requests:** Once you have made changes always commit them. Once all relevant tests pass and the commit history is clean, open a pull request for review.
- **Fix failures in place (no "fixup" noise):** If a test fails, amend the commit that introduced the issue rather than adding a new "fix test" commit:
  - For the latest commit: `git commit --amend --no-edit`
  - For an earlier commit: `git commit --fixup <sha>` followed by `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash main`

## Modern web standards & CSS

- **Native platform features:** Use `@layer`, native CSS nesting, custom properties, `light-dark()`, logical properties (`inline-size`, `block-size`, `margin-block`, `padding-inline`), `:has()`, `<dialog>` with `commandfor`, `<details>`/`<summary>`, Declarative Shadow DOM, native ES modules with import attributes, `URLPattern`, `FormData`, `AbortController`, `document.startViewTransition` (scope cross-document `@view-transition` to `@media (scripting: enabled)`), and Speculation Rules.
- **Custom Elements for DOM enhancement:** Attach all element-scoped client JavaScript through Custom Elements (`connectedCallback` / `disconnectedCallback` with `AbortController` cleanup, explicit CSS `display` rules before upgrade, and JSDoc for `npm run cem:generate`). Never write imperative `enhance-*()`, `initialize()`, or `fragment-loaded` DOM-scanning hooks to wire up page elements; let the browser manage mounting and unmounting natively.
- **Minimal class selectors:** Prefer tag, structural (`nav > a:first-child`), and semantic/state attribute selectors (`[role="alert"]`, `[aria-current="page"]`, `data-*`) over new class names. Reuse existing rulesets before adding selectors.
- **Fragment swap enhancement:** Feature-detect `document.startViewTransition`, `fetch`, and `FormData`; read `action`, `method`, and `data-target` from HTML attributes; wrap in `try/catch` with native submission/navigation fallback; manage focus and history cleanly.

## Accessibility

- **Semantic elements over ARIA roles:** Use `<button>`, `<a href>`, `<nav>`, `<ul>`/`<li>`, `<main>`, `<output>`, `<meter>`, and `<time>` instead of generic elements with ARIA roles. Never apply a conflicting `role` to a native interactive element; reserve ARIA roles (`status`, `alert`, `region`, `log`) for patterns without native equivalents.
- **Structure & interaction:** Provide one `<h1>`, logical heading hierarchy, labelled landmarks, programmatic `<label>` associations, `aria-describedby` for hints/errors, live regions for status/alerts, full keyboard operability, visible `:focus-visible` outlines, >= 44px touch targets, accessible light/dark contrast, and `@media (prefers-reduced-motion: reduce)` fallbacks.

## Performance

- **Static-first & minimal JS:** Pre-render static routes with Hono SSG; ensure baseline CSS renders without JS; lazy-load custom elements and optional enhancements only when matching markup exists.
- **Layout stability & non-blocking work:** Set explicit `width`/`height` or `aspect-ratio` on media, `loading="lazy"` on below-the-fold images, `font-variant-numeric: tabular-nums` on dynamic counters, and batch DOM reads/writes. Use Speculation Rules, intentional `Cache-Control` headers, and `ctx.waitUntil(...)` for off-critical-path tasks (push delivery, cache writes).

## Security & D1 data layer

- **Parameterized queries:** Keep all SQL inside `server/data/` or `server/apps/<app>/data.js` using `env.DB.prepare(...).bind(...)`. Catch unexpected D1 errors at the Worker boundary, log them server-side, and render the standard error template without leaking raw errors.
- **Additive migrations:** Write additive-only SQL migrations in `server/db/migrations/` and keep `server/db/schema.sql` current. Never drop, rename, or retype columns in one step while other branches are under review.
- **Environment variables:** Document all required and optional variables in `.dev.vars.example`; never hardcode secrets or config.

## Documentation & JSDoc

- Use JSDoc annotations for TypeScript checking (`tsc -b`) and Custom Elements Manifest generation.
- Keep JSDoc prose focused strictly on invariants, boundaries, external constraints, and "why" decisions that cannot be determined by reading the code.
- Document each app on its `/apps/<slug>/about/` page and each component/kit on its `/components/<slug>/` page; do not duplicate that documentation in separate `README.md` files.

## Testing & verification

- **Preview only.** Run `npm run check`, `npm run lint` and `npm run build`, then `npm run deploy:preview` on a non-`main` branch. Never target localhost or production. No unit tests or mocks.
- **Select by source.** Run `npm test -- <path> [more paths]` for the affected areas. Playwright combines file filters. Use `--list` to check the selection first. In PowerShell use `npm.cmd` when forwarding flags.

| Changed files | Example test filters |
| --- | --- |
| `client/apps/<slug>/`, `server/apps/<slug>/`, `shared/<slug>/` | `test/apps/<slug>` or a narrower file such as `test/apps/messages/media.test.js` |
| `client/components/<slug>/`, kit examples | `test/components/<slug>` plus `test/components/catalog` for packaging |
| Game assets and templates | `test/games/<slug>` |
| `server/auth/`, accounts, passkeys, email, `client/enhance/auth.js` | `test/platform/auth` |
| Installation, standalone navigation, push | `test/platform/install`, `test/platform/app-navigation`, `test/platform/push-notifications` respectively |
| Site pages, shared layout, routes, asset publication | Relevant files under `test/site` |
| Core page performance, accessibility, best practices and SEO | `test/lighthouse` (minimum 90 in each category) |

- **Choose coverage deliberately.** Add the affected consumer flow for a changed integration. Run the full `npm test` for cross-cutting changes such as shared routing, global CSS, authentication infrastructure or the test runner, and before a release. Keep live email and push delivery opt-in.
- **One owner per behavior.** Search for an existing scenario before adding one. Extend it when the setup and outcome overlap. Test reusable behavior in its component or platform suite, using a representative page. In each app check only its wiring and unique outcomes. For signed-in fixtures, use `authenticate` before navigating directly to the area under test, or `signIn` to start in Jessages. Keep helpers local until multiple suites use them. Split large files by responsibility.
- **Keep core flows untagged** for desktop and mobile with JS on and off. Use `@js`, `@no-js` or `@touch` for capability-specific flows. Tag viewport-independent flows—server authorization/validation, multi-context privacy/RSS, keyboard-only or desktop clipboard interactions, virtual-authenticator WebAuthn details, external routing/weather validation, and large (`> 5 MiB`) uploads—with `@desktop` (when JS-on/JS-off parity matters) or `@once` (when one Desktop Chrome run suffices) to avoid multiplying runtime and VPN load. Reserve runtime skips for conditions unknown at discovery.
- **Keep runs small.** Use one worker by default and keep `--disable-quic` on Playwright Chromium launches so HTTP/3 stalls do not overload VPNs or trigger duplicate single-use POST retries. Keep Lighthouse coverage in `test/lighthouse/core.test.js` to one representative page per shared template family (e.g. one app About page, one kit element reference page) rather than auditing every generated reference route. Avoid parallel request bursts, fixed sleeps, repeated sign-ins and large uploads for ordinary fixtures. Use `npm run test:timings -- <path>` to compare expensive changes on the same preview. Compare successful runs separately from failures and timeouts. Explain any added slow scenario and the unique regression it catches.
- **Isolation and assertions.** Use `crypto.randomUUID()` fixtures and clean up in fixture teardown or `afterEach`, including on failure. Prefer `getByRole`, `getByLabel` and `getByText`. Assert user-visible outcomes or a specific public HTTP contract.

## Cloudflare docs

Fetch `https://developers.cloudflare.com/llms.txt` (and request doc pages as `.../index.md`) before relying on Wrangler config keys, binding behavior, or quotas.
