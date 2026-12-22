# CLAUDE.md

Static marketing site for **Beautyofgreyy Photography** (photographer Miranda Grey Yax) at `beautyofgreyy.com`. Eleventy 3 + Nunjucks templates, plain CSS and vanilla JS, no client framework. Photos are managed in a headless WordPress (`docs/cms.md`). The current design was approved on 2026-12-17 as the frontend baseline; work happens on the `redesign` branch, and the focus is now production readiness (`docs/roadmap.md`). Load the `brand` skill before copy, design or pricing work.

## Working principles

- You have broad creative and technical freedom. The existing site isn't something to preserve: redesign, refactor, replace or remove whatever makes the site better, take on closely related improvements, and challenge the plan when you find a better approach. Use skills and agents proactively.
- Don't let missing photos or business info block progress. Build polished slots that real assets fill later, and never invent facts: anything missing is omitted.
- Keep factual business info and working functionality intact, protect sensitive data (no metadata in published images), and avoid unnecessary complexity.
- Ask the user only about brand-taste calls that can't be inferred, missing business info, costs, destructive actions, or outward-facing consequences (merges to `main`, deploys, external accounts). Decide everything else yourself and record it in the matching doc.

## Skill usage

- Before starting a task, identify and use the relevant installed skills.
- For frontend design work, consider `frontend-design`, `impeccable` and `design-taste-frontend`. Pick complementary skills rather than loading every design skill.
- Preserve the existing architecture, accessibility, performance and security requirements.
- Don't introduce external dependencies, telemetry, cloud reporting or persistent hooks without explicit approval.
- Verify design changes with the existing Playwright infrastructure (`npm run check`, and `/verify` for visual changes).
- When done, summarize which skills were used.

## Development workflow (TDD)

Behavior changes (features, fixes, templates, scripts, build config) are test-first; the `tdd` skill and `.claude/rules/testing.md` cover how. In order:

1. State acceptance criteria before coding (in the task or the matching `docs/` entry).
2. Write Playwright tests for the externally observable behavior (rendered output, roles, requests), not implementation details.
3. **Red:** run them and confirm they fail for the expected reason, not a typo or setup error.
4. **Green:** write the minimum implementation that passes.
5. **Refactor** with the tests still green.
6. Run the full `npm run check`.
7. For UI changes, run `/verify`.

Rules:

- Never weaken, delete or skip a legitimate test to get green. Only a test that is wrong may change, and say why. Investigate unexpected failures before moving on.
- Passing tests don't replace visual, accessibility, security or performance verification. Check those separately.
- Exceptions, stated in the report: docs-only changes, exploratory spikes (discard the spike, then redo it test-first), and pure visual styling with no testable behavior (verify with `/verify` instead).
- Completion reports show the cycle: the failing test and why it failed, then the passing run, and the refactor if any. If a step was skipped, say so.

## Commands

- `npm run check`: everything CI runs (lint + tests). Run before saying work is done. For Markdown-only changes, `npm run lint` is enough (Prettier also checks `docs/*.md`).
- `npm run lint`: Prettier check, ESLint, Stylelint, then a build and html-validate on `_site/**/*.html`. `npm run format` fixes formatting.
- `npm test`: Playwright e2e + axe accessibility tests (desktop-chromium, mobile-webkit). Builds, then serves `_site/` on :4173 (or reuses a server already there).
- `npm run serve`: Eleventy dev server with live reload at http://localhost:4173.
- `npm run build`: Eleventy builds `src/` into `_site/`. This is what gets deployed, and only what is in `src/` (plus `CNAME`) ships.
- `/verify`: checks + screenshots at 3 widths. Use it for any visual change.
- Local WordPress (Docker Desktop must be running): `npm run wp:setup` (first time, idempotent), `wp:start`, `wp:stop` (keeps data), `wp:status`, `wp:logs`, `wp:cli -- <args>`. Build from it: `WORDPRESS_URL=http://localhost:8080 npm run build`. Credentials: `wordpress/local.env` (gitignored).
- `npm run test:wp`: real-WordPress integration tests on a separate throwaway stack (port 8089, removed afterwards; `WP_TEST_KEEP=1` keeps it). Not part of `npm run check`; run it after plugin or CMS-client changes.
- Live asset check: `curl -sI https://beautyofgreyy.com/<path>`. Look at `Content-Length` as well as the status code.
- Live smoke check: `node scripts/smoke.mjs https://beautyofgreyy.com/` (the same check `deploy.yml` runs after publishing; read-only).
- Remote state (`gh` is authenticated): `gh run list --limit 10` for workflow runs, and `gh api repos/joshua-algee/beautyofgreyy/pages` for Pages source, domain and HTTPS. Read-only settings audit: `gh api repos/joshua-algee/beautyofgreyy/branches/main/protection`, `.../environments/github-pages`, `.../actions/permissions` and `.../actions/permissions/workflow` (results in `docs/ci-cd.md`).

An edit hook (`.claude/hooks/format-and-lint.mjs`) Prettier-formats each edited file and lints it. Fix any errors it reports before moving on.

## Architecture

- `eleventy.config.js`: input `src/`, output `_site/`, passthrough for `style.css`, `script.js`, `src/fonts` (self-hosted WOFF2 plus OFL licences) and the root `CNAME`; registers the `photo` shortcode and the composition filters from `config/gallery.js` (`galleryRows`, `printRow`, `stripPhotos`, `shapeOf`, `photoCount`) and, after each build, copies the images that build used from `.cache/img` into `<output>/img` (removing stale ones). `npm run build` empties `_site/` first; `.cache/` survives.
- Pages: `src/{index,about,pricing,commercial,portfolio,booking,thank-you}.njk`, each with `permalink: /<name>.html`, plus `src/portfolio-gallery.njk`, which paginates into `/portfolio-<key>.html` per non-empty gallery (flat, because all links are relative). Layouts are in `src/_includes/layouts/` (`base.njk`, `page.njk` for inner pages: `heading` and optional `intro`, no eyebrow); nav and footer are partials in `src/_includes/partials/`. `footerInvite: false` drops the footer's booking invitation (booking, pricing). Commercial photography is behind a switch (`site.json` `services.commercial`, `SITE_COMMERCIAL`, `config/services.js`; while off, `commercial.11tydata.js` skips the page). Scoped rules in `.claude/rules/` load automatically when you touch templates, CSS or tests.
- `src/style.css`: the only stylesheet, one paper ground on every page (`docs/design.md`, "Refinement 2026-12-17"). Tokens, including `--ground`/`--fg`/`--muted`/`--rule`/`--field-line` and a restrained type scale, are on `:root`, so components never hard-code a colour. Breakpoints are at 950/800/600px near the end. Photos are `<img class="photo">` (boxed, cropped) or `.photo-natural` (gallery pages, portfolio strips) from `{% photo item, "preset" %}` (`, ""` = decorative); preset `sizes` in `config/photos.js` mirror the layout and `tests/layout.spec.js` checks them at 390-2560px. Items come from `photos` data (`src/_data/photos.js`): WordPress when `WORDPRESS_URL` is set (strict; `SITE_ENV=production` requires it), else labelled placeholders. CMS code: `config/cms.js` (fetch/validate), `config/cms-media.js` (downloads), plugin `wordpress/beautyofgreyy-cms/`. See `docs/cms.md` and `docs/photos.md`.
- Booking links: never hardcode `booking.html`. Use `{{ booking.attrs | safe }}` for general CTAs and `{{ booking.attrsFor({ package: "Mini Session" }) | safe }}` for service-specific ones. Config, Formspree endpoint and live-delivery status: `docs/booking.md` and roadmap T32.
- Security meta: `base.njk` carries a meta CSP (`default-src 'none'`, Formspree only) and a referrer meta, above everything else in `<head>`; `tests/security.spec.js` fails on any inline script, style or handler, so keep the site free of them or change the policy on purpose. Header-only protections Pages can't send: `docs/security.md`.
- SEO: `site.json` `url` is the canonical origin (a test keeps it equal to `CNAME`). Tags live inline in `base.njk` (no include: an async shortcode inside a Nunjucks `include` silently renders nothing). `noindex: true` drops a page's canonical, social tags and sitemap entry. `src/404.njk` sets `baseHref: "/"`, because Pages serves it at any URL depth. `src/sitemap.njk` and `robots.njk` are templates (permalinks `/sitemap.xml`, `/robots.txt`).
- `src/script.js` (`defer`, guarded per feature): the mobile nav toggle and the booking form (query-string prefill, Formspree POST, status in `#form-status`; details in `docs/booking.md`).
- Tests: `tests/*.spec.js`, with the page inventory in `tests/pages.js`. `tests/design.spec.js` holds the design's visitor-facing promises (self-hosted type, one light ground on every page, portfolio counts and frames, next-gallery links, each pricing fact once, no load animation). CMS tests use a mocked WordPress (`tests/helpers/mock-wp.js`) and synthetic images (`tests/fixtures/images.js`); real-WordPress tests are in `tests-wp/`. `tests/ci-config.spec.js` fails if an action loses its SHA pin or Node stops reading `.nvmrc`; `tests/smoke-live.spec.js` tests `scripts/smoke.mjs` against the local build and a fake `http` server (the script has no dependencies, so specs import it directly).
- CI/CD: `.github/workflows/ci.yml` runs on PRs and on pushes to `redesign`. `deploy.yml` runs on pushes to `main`: `build` once, `check` (lint source, html-validate and `npm test` on the downloaded artifact via `SITE_DIR=_site`), `deploy` (needs both, publishes that artifact), then a post-deploy smoke test (`scripts/smoke.mjs`). `npm run lint:src` is lint without the build. Node is pinned in `.nvmrc` and every action is pinned to a commit SHA (Dependabot keeps the SHAs current; bump Node by hand). Never edit `CNAME`. Details, settings audit and future plans: `docs/ci-cd.md`.
  - History: `deploy.yml` has run successfully since 2026-11-26. Pages source is GitHub Actions (`build_type: workflow`, re-verified 2026-12-15), and `redesign` → `main` has merged twice (PR #1 on 2026-11-26, PR #4 on 2026-12-15). The first-merge pre-approval was used up by PR #1, so **every merge to `main` needs fresh approval**.
  - `main` is protected: PR required, status check `check` required, admins enforced, no force-push. The `github-pages` environment only accepts deployments from `main`.

## Gotchas

- Fresh clone, or after any Playwright version bump (Dependabot, pull, rebase): `npm ci && npx playwright install chromium webkit` before `npm test`. Otherwise every test fails with "Executable doesn't exist".
- `package-lock.json` conflict in a rebase or merge: resolve `package.json` by hand, `git checkout --ours package-lock.json` (during a rebase, "ours" is the upstream side), then `npm install --package-lock-only`. Check it with `npm ls`; don't read the lockfile through `node` to get around the deny rule.
- Reads of `node_modules/`, `package-lock.json`, `_site/` and `playwright-report/` are denied (token savings), so `find .` from the root fails. Use Glob/Grep, or `find . -path ./node_modules -prune -o ...`.
- For test failures, read `test-results/**/error-context.md`. The HTML report never auto-opens.
- Comparing against an older commit: `git archive <sha> | tar -x -C <scratch>/old`, then diff HTML after stripping leading whitespace and blank lines (Eleventy collapses multi-line tags and escapes `'` as `&#39;`). For visuals, serve both builds and byte-compare full-page Playwright PNGs; identical bytes mean no visual change.
- Prettier doesn't format `.njk` and the edit hook doesn't lint it; template mistakes surface in `npm run lint:html` (validates the built output).
- Eleventy reports `page.url` as `/` for `permalink: /index.html`. Match pages by `page.filePathStem` (`/index`, `/about`) instead.
- Eleventy docs: the Context7 ID is `/11ty/docs`. Eleventy 4 is being renamed "Build Awesome" and is still alpha, so stay on 3.x (see `docs/architecture.md`).
- `/verify` (playwright-cli) leaves an untracked `.playwright-cli/` folder that makes `prettier --check .` fail. Delete it afterwards.
- Stop the dev server by PID (`netstat -ano | grep :4173`, then `taskkill //F //PID <pid>`). Never `taskkill node.exe`, because that hits unrelated processes and is blocked.
- Stop the dev server before `npm ci` or `npm install`. It keeps sharp's `libvips-42.dll` loaded, so Windows fails the install with EPERM and leaves `node_modules` half-installed (`npm ls` then shows empty or invalid packages).
- There's no Python on this machine. Use a small `node` script (kept in the scratchpad) for bulk edits. In `sed` replacements `\d` gets mangled, so use `[0-9]`. ESLint's `no-control-regex` rejects `\x00` in regexes, so use string `includes`.
- To inspect or test build output without touching `_site/`, run Eleventy directly into a scratch dir: `BOOKING_URL=... node node_modules/@11ty/eleventy/cmd.cjs --output=<dir> --quiet` (see `tests/booking-config.spec.js`; avoid `npx`/`shell: true`, which triggers a Node deprecation warning). Before/after parity check: `git stash -u`, build to `<dir>/old`, `git stash pop`, build to `<dir>/new`, `diff -r`.
- `src/_data/` config follows one pattern: pure resolver in `config/*.js` (throws on invalid values, unit-tested), thin `src/_data/<name>.js` that applies an env override over `site.json`. A `.js` and `.json` data file with the same name collide.
- For manual screenshots, Playwright's server exits after tests: start `npx http-server _site -p 4173 -c-1 --silent` yourself, then stop it by PID (see above). Put the screenshot script in the repo root, because `import "playwright"` fails from the scratchpad, and delete it afterwards. Full-page shots of lazy images come out blank: set `img.loading = "eager"`, scroll the page in ~600px steps, then `await Promise.all([...document.images].map(i => i.decode().catch(() => {})))` before capturing.
- Playwright `mobile-webkit` follows Safari's default of Tab skipping links, so keyboard tests can't rely on Tab reaching a link there. Assert tab order in Chromium and use `.focus()` in WebKit (see `tests/keyboard.spec.js`).
- ESLint treats `tests/*.js` as Node code, so `window` and `getComputedStyle` are undefined inside `page.evaluate` callbacks. Use `el.ownerDocument.defaultView.getComputedStyle(el)`.
- html-validate's `unique-landmark` rule requires every `<nav>` to have an `aria-label`, because the footer nav is a second one. Give any new landmark its own label.
- Check that a new regression test really guards the fix: `git stash push <fixed src file>`, run the spec (it must fail), then `git stash pop`. Stash only the source file, never the test.
- The edit hook runs after each edit, so errors during a multi-edit change can be stale (an import not added yet). Finish the edits, then run `npx eslint <file>` before reacting.

- Docker Desktop's memory use can crash WebKit tests during `npm run check` ("Page crashed", timeouts in a11y specs). `npm run wp:stop` first.
- The Write/Edit tools cannot create `.env*` files here: the WordPress env template is `wordpress/env.example`, and the script writes `wordpress/local.env`.
- WordPress quirks met in `tests-wp/`: `wp post list --name=x` is a singular query that hides drafts from WP-CLI (list, then filter); REST routes match case-insensitively (block lists must too); the Media Library delete link is `<a role="button" aria-label="Delete “x” permanently">`, so locate `.row-actions .delete a`; ImageMagick 7 drops an ICC profile re-added after `stripImage()`; the post-type `template` only applies to new posts. A custom post type whose only menu item is its list makes core drop that submenu, and users without `edit_posts` then get "not allowed to access this page" on it (fixed in `includes/role.php`). Admin-only checks never show this, so test admin screens by clicking the menu as the Photo Manager.
- Plugin PHP is mounted live, but role caps and seeded galleries/slots live in the database and re-sync only when `BOG_CMS_VERSION` changes (`content.php`). Bump it with any `bog_install` or role-cap change, or existing installs keep the old state.
- Each `tests-wp/` test must create the content it needs (at least one gallery photo before any site build). Run alone, a test sees empty galleries; it can't rely on another test having run first.
- The Git Bash `docker run -v` path for PHP lint needs `MSYS_NO_PATHCONV=1` and `$(pwd -W)`.
- Probing live Formspree: an empty POST returns 400 JSON and sends no email. A POST with `_gotcha` filled returns 200 but skips delivery, so it proves nothing about activation. Only a real submission shows delivery. Send one labelled "TEST", from the real origin (`-H "Origin: https://beautyofgreyy.com"`), and log it in `docs/booking.md`.
- The generic "Something went wrong…" form error means a network failure or a response with no JSON `errors` array. Formspree validation errors show as "Please check your details: …". Read the Network tab for the real status.
- Iterate on `tests-wp/` with `WP_TEST_KEEP=1 npx playwright test -c playwright.wp.config.js <spec> -g "<name>"`, which leaves the stack up. Remove it afterwards: `WP_DB_PASSWORD=x WP_DB_ROOT_PASSWORD=x docker compose -p beautyofgreyy-wp-test -f wordpress/compose.yaml --profile tools down -v`. Don't edit plugin PHP during a full `test:wp` run, because it is mounted live.
- Test plugin PHP functions through `wp eval` (see `php()` in `tests-wp/hardening.spec.js`). The WP-CLI container's ImageMagick has no PNG decoder, so test PNG handling with a REST upload instead.
- WordPress serves images over 2560 px as a `-scaled` copy; `source_url` points at it. Strip `-scaled` to get the original that must be clean.
- The anonymous REST API never returns drafts, so a draft gallery and a deleted one look identical to the build. Don't make a missing gallery fatal; only "no galleries at all" is. The mock (`tests/helpers/mock-wp.js`) honours `?status=`, like WordPress.
- Application passwords are off unless `WP_ENVIRONMENT_TYPE` is `local` and `BOG_ALLOW_APP_PASSWORDS` is `true` in `wp-config.php`. `npm run wp:setup` sets the flag, and `tests-wp/helpers.js` authenticates with them.
- Upload limits in `privacy.php` (`BOG_MAX_SIDE`, `BOG_MAX_PIXELS`, `BOG_MAX_BYTES`) must match `config/cms.js` (20,000 px) and `config/cms-media.js` (110 MP, 50 MB). Otherwise an accepted upload fails the site build.
- A build with `WORDPRESS_URL` set omits empty galleries (the local WP only has some populated), so a shell with it exported makes the gallery tests 404. The suite is hermetic now (`playwright.config.js` `webServer.env`, `tests/helpers/build-env.js`, and `tests/global-setup.js`, which fails once with the missing routes), but a stale server already on :4173 is still reused: stop it (see above) if global setup reports missing pages. Tests that build the site themselves use `localBuildEnv()`, never `...process.env`.
- `.agents/` and the vendored `impeccable` and `design-taste-frontend` skills (symlinked from `.claude/skills/`) are gitignored, because they are about 40 MB of third-party files, and `skills-lock.json` pins each source and commit for a reinstall. They are also ignored by Prettier, ESLint and Stylelint. Add any new vendored skill folder to all three configs, or `npm run check` fails on third-party files.
- Upload limits and speed: PHP's defaults (2 MB file, 8 MB post) refuse real photos, so the local/test stack mounts `wordpress/php-uploads.ini`. Test uploads with realistic files, not solid colours (`sharp` `noise` gives detail; sigma 20 is about 16 MB at 60 MP). The plugin makes only thumbnail/medium/large, no `-scaled` copy, and refuses a photo up front if 7x its own cleaning CPU time can't fit `max_execution_time` (rationale and measurements: `docs/cms.md`, "Processing time").
- Profiling WordPress image work: the WP-CLI container can't decode JPEG (or PNG), so `wp eval` fails. Copy a PHP script that requires `/var/www/html/wp-load.php` into the Apache container (`docker cp`, then `docker exec -u www-data <project>-wordpress-1 php /tmp/x.php`). Git Bash needs `MSYS_NO_PATHCONV=1` for these container paths. Keep the stack with `WP_TEST_KEEP=1`.
- `tests-wp/client-workflow.spec.js` is a serial flow: test 3 fails when run alone (`-g`), so run the whole file. A full `test:wp` takes about 4 to 5 min, and one test timing out at 240 s doubles it. Simulate a slow host by appending `php_value max_execution_time N` to the test stack's `.htaccess` through `wp eval` (see "on a host too slow" in `privacy.spec.js`); restore it in `afterEach`.
- `picture { display: contents }` (so the `<img>` is the box) makes each `<source>` a child of the photo's container; `source { display: none }` in `style.css` keeps them from becoming empty flex/grid items that each take a `gap`. Keep it.
- A running `npm run serve` (Eleventy `--serve`) can keep serving stale paginated gallery pages after template edits, and Playwright reuses whatever is on :4173. If gallery pages look or test out of date, restart the dev server (it is the user's if a VS Code terminal started it: ask before stopping it). To test without touching it, build into a scratch folder and serve that on another port.
- `npm run build` and `npm test` empty or rebuild `_site/` under any server already on :4173 (the user's `npm run serve`). To run the suite without touching it, write a temporary root config that does `import base from "./playwright.config.js"` and overrides `use.baseURL` and `webServer` (another port, `reuseExistingServer: false`, build with `--output=<scratch>`, env `blankedBuildEnv()`). Run `npm run lint` first, because `smoke.spec.js` reads `_site/` from disk. Delete the config afterwards, or Prettier fails.
- To tell who owns :4173: `Get-CimInstance Win32_Process -Filter "ProcessId=<pid>"` shows the command line. A bare `http-server _site` is usually left over from an earlier session's screenshots; `eleventy --serve` is usually `npm run serve` (ask before stopping it).
- `npx html-validate` on a build outside the repo (a scratch `--output`) needs `--config .htmlvalidate.json`, or it reports hundreds of `void-style`/`doctype-style` errors the project config allows.
- The vendored taste skill's `scripts/copy-lint.mjs` works standalone on built HTML (`node .agents/skills/design-taste-frontend/scripts/copy-lint.mjs <page.html> --kind service`; local only, no browser). Its `check.mjs`, `consistency.mjs` and `gate.mjs` need the skill's own kit.
- Mutation checks without touching the tree: copy `src`, `config`, `tests` and the root config files into the scratchpad, link `node_modules` with `cmd /c mklink /J`, mutate the copy, run Playwright there. Remove the junction with `cmd /c rmdir <copy>\node_modules` BEFORE deleting the copy (a recursive delete follows the link), then confirm with `npm ls --depth=0`.
- Plugin PHP uses tabs: match single lines with the exact tab depth (function bodies are 1 tab, inside `try`/`if` 2), because multi-line `old_string`s often fail to match here.
- Anonymous REST is an allow-list (`wordpress/beautyofgreyy-cms/includes/hardening.php`): only `/wp/v2/bog-galleries` and `/wp/v2/bog-slots` answer without a login. A new route or field the build reads must be added there (and to `tests-wp/hardening.spec.js`), or it gets 401. Password-protected galleries and slots return empty photo fields (`content.php`), so the build omits them.
- Docker Desktop may be off (`docker info` fails with "pipe ... not found"). Start it with `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"`, then poll `docker info --format '{{.ServerVersion}}'` until it answers before `test:wp` or `wp:start`.
- Production checklist (PHP extensions, ImageMagick allow-list policy, rate limiting, 2FA) is in `docs/cms.md` under "Production requirements".
- New or bumped GitHub Action: pin the commit SHA, not the tag name, and keep the `# vX.Y.Z` comment (`tests/ci-config.spec.js` requires it). For annotated tags, `gh api repos/<o>/<r>/git/ref/tags/<tag>` returns the tag object, so follow `object.sha` through `git/tags/<sha>` to the commit.
- When summarising `npm run check`, use `tail`, not `grep passed|failed`: test names contain those words.
- Paginated templates (the gallery pages) appear once in `collections.all`, so anything listing every page (the sitemap) must also loop `photos.galleries`.
- Mocked-WordPress builds in `tests/cms-build.spec.js` fail with "No published gallery has photos yet" unless the test adds at least one gallery photo, the same rule as `tests-wp/`.
- Regexes written through a shell heredoc or `node -e` lose backslashes (`s` becomes `s`). Use the Edit tool, or `String.raw` in JS, for any regex or `RegExp` string.
- Expected skips (2026-12-21: 114): mobile copies of Node, build, security-source and viewport specs, 2 desktop-only booking keyboard tests and 2 real-photo `fixme`s. Each new Node-only spec adds one skip. If the count changes, group the skips with `--reporter=json` (by project, file and annotation) before trusting a green run.

## Known issues

- No production WordPress exists yet (it will be self-hosted on the user's OptiPlex, roadmap Phase 2), so every build uses labelled placeholders (`test.fixme` in `smoke.spec.js`). `deploy.yml` does not set `SITE_ENV: production` yet (it lands with roadmap T29).
- No favicon until a real logo exists (roadmap T34). `og:image` appears only once a real WordPress hero exists.
- A single deleted gallery is silently left out of the build. Fixing it needs the plugin to expose gallery names publicly.

## Subagents

Project agents live in `.claude/agents/`. They are read-only reviewers: they investigate, run checks and recommend, and never edit source, commit, push or deploy. Production operations (live WordPress, Formspree submissions, workflow re-runs, Pages or secrets changes) need the user's approval. This is what "use agents proactively" (Working principles) means here: delegate only when the task is non-trivial and the agent's independent, focused context helps. Do not delegate trivial edits, single-file questions or work you can do in a couple of tool calls. Whenever you invoke one, say in one line why. Agent teams stay off.

- `frontend-reviewer` (Sonnet): after non-trivial template, CSS or JS changes, or to judge a redesign for responsive layout, accessibility markup and image markup.
- `qa-tester` (Sonnet): after behavior changes, for regression runs, diagnosing failing tests, and coverage gaps in booking, galleries, CMS client and image processing. Use it for `npm run test:wp` after plugin or CMS-client changes.
- `security-reviewer` (Opus): before merges touching the WordPress plugin, CMS client, booking form, dependencies or CI secrets, and before any production WordPress setup.
- `devops-reviewer` (Sonnet): when editing workflows, Docker or env config, when CI or deploy fails, and before the first `redesign` to `main` merge.
- `site-auditor`: Lighthouse performance, accessibility and SEO scores at milestones. Use it instead of `frontend-reviewer` when the question is scores, not code.

Do not run several agents on the same question. Pick the one whose scope fits, and relay only its findings.

## Project docs

- `docs/ci-cd.md` covers the pipeline, pinning policy, repository-settings audit, the WordPress-tests-in-CI decision, the future single-artifact deploy and rebuild triggers.
- `docs/security.md` covers the meta CSP and referrer policy, what Pages cannot send as headers, and the T26 review findings (open ones are roadmap T37).
- `docs/booking.md` covers the booking system: CTA and prefill config, Formspree, how the client receives inquiries, and the manual live-delivery test.
- `docs/cms.md` covers the headless WordPress: local Docker setup, content model, config, security, image privacy, troubleshooting. `docs/client-guide.md` is the nontechnical guide for Miranda; keep it in sync with the plugin's admin labels.
- `docs/design.md` is the current creative direction: tokens, type, layout rules and what to avoid. Read it before visual work.
- `docs/architecture.md` covers technical decisions and their rationale (the Eleventy migration is approved). `docs/roadmap.md` has the phased tasks (`T#`) and the open user decisions (`D#`). `docs/audit.md` is a dated baseline (2026-11-26). Write a new dated audit rather than rewriting it. Design decisions go in `docs/design.md`; there is no separate brief.
- Roadmap IDs (`T#`, `D#`) are referenced from CLAUDE.md, `docs/*.md` and `.claude/skills/brand`. Grep for the old ID whenever a task is renumbered, retired or done.
- When a decision is made, record it with its rationale in the matching doc. Remove it from the roadmap's open decisions, and delete any instruction it makes obsolete, here or in `.claude/`.
- Update docs in the same change as the code they describe. When a task lands, tick it off in the roadmap and update the Architecture and Commands sections above.
- Keep this file to durable instructions. Link to docs; don't copy or `@`-import them.
- Before finishing a task, record any discovery that would save a future session from re-investigating: a gotcha goes here, design detail goes in `docs/`.
