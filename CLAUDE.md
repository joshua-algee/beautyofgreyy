# CLAUDE.md

Static marketing site for **Beautyofgreyy Photography** (photographer Miranda Grey Yax) at `beautyofgreyy.com`. Eleventy 3 + Nunjucks templates, plain CSS and vanilla JS, no client framework. Photos are managed in a headless WordPress (`docs/cms.md`). The current design is a starting point; the redesign happens on the `redesign` branch. Load the `brand` skill before copy, design or pricing work.

## Working principles

- You have broad creative and technical freedom. The existing site isn't something to preserve: redesign, refactor, replace or remove whatever makes the site better, take on closely related improvements, and challenge the plan when you find a better approach. Use skills and agents proactively.
- Don't let missing photos or business info block progress. Build polished slots that real assets fill later, and never invent facts: anything missing is omitted.
- Keep factual business info and working functionality intact, protect sensitive data (no metadata in published images), and avoid unnecessary complexity.
- Ask the user only about brand-taste calls that can't be inferred, missing business info, costs, destructive actions, or outward-facing consequences (merges to `main`, deploys, external accounts). Decide everything else yourself and record it in the matching doc.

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
- Remote state (`gh` is authenticated): `gh run list --limit 10` for workflow runs, and `gh api repos/joshua-algee/beautyofgreyy/pages` for Pages source, domain and HTTPS.

An edit hook (`.claude/hooks/format-and-lint.mjs`) Prettier-formats each edited file and lints it. Fix any errors it reports before moving on.

## Architecture

- `eleventy.config.js`: input `src/`, output `_site/`, passthrough for `style.css`, `script.js` and the root `CNAME`; registers the `photo` shortcode and, after each build, copies the images that build used from `.cache/img` into `<output>/img` (removing stale ones). `npm run build` empties `_site/` first; `.cache/` survives.
- Pages: `src/{index,about,pricing,commercial,portfolio,booking,thank-you}.njk`, each with `permalink: /<name>.html`, plus `src/portfolio-gallery.njk`, which paginates into `/portfolio-<key>.html` per non-empty gallery (flat, because all links are relative). Layouts are in `src/_includes/layouts/` (`base.njk`, `page.njk` for inner pages with a typographic header); nav and footer are partials in `src/_includes/partials/`. Scoped rules in `.claude/rules/` load automatically when you touch templates, CSS or tests.
- `src/style.css`: the only stylesheet. Tokens are on `:root`. Breakpoints are at 950/800/600px near the end. Photos are `<img class="photo">` (boxed, cropped) or `.photo-natural` (gallery pages) from `{% photo item, "preset" %}` (`, ""` = decorative). Items come from `photos` data (`src/_data/photos.js`): WordPress when `WORDPRESS_URL` is set (strict; `SITE_ENV=production` requires it), else labelled placeholders. CMS code: `config/cms.js` (fetch/validate), `config/cms-media.js` (downloads), plugin `wordpress/beautyofgreyy-cms/`. See `docs/cms.md` and `docs/photos.md`.
- Booking links: never hardcode `booking.html`. Use `{{ booking.attrs | safe }}` for general CTAs and `{{ booking.attrsFor({ type: "Commercial" }) | safe }}` for service-specific ones. Config, Formspree endpoint and live-delivery status: `docs/booking.md` and roadmap T14.
- `src/script.js` (`defer`, guarded per feature): the mobile nav toggle and the booking form (query-string prefill, Formspree POST, status in `#form-status`; details in `docs/booking.md`).
- Tests: `tests/*.spec.js`, with the page inventory in `tests/pages.js`. CMS tests use a mocked WordPress (`tests/helpers/mock-wp.js`) and synthetic images (`tests/fixtures/images.js`); real-WordPress tests are in `tests-wp/`.
- CI/CD: `.github/workflows/ci.yml` runs on PRs and on pushes to `redesign`. `deploy.yml` runs on pushes to `main`: CI, then build, then GitHub Pages. Never edit `CNAME`.
  - Pages source was verified as GitHub Actions (`build_type: workflow`) on 2026-11-26, but `deploy.yml` has never run. Re-check with `gh api` right before the first merge of `redesign` → `main`. A legacy branch deploy would publish every repo file. That first merge, right after Phase 1 (roadmap T2b), is pre-approved; every later merge needs fresh approval.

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
- For manual screenshots, Playwright's server exits after tests: start `npx http-server _site -p 4173 -c-1 --silent` yourself, then stop it by PID (see above). Put the screenshot script in the repo root, because `import "playwright"` fails from the scratchpad, and delete it afterwards. Full-page shots of lazy images come out blank, so set `img.loading = "eager"` first.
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

## Known issues

- No production WordPress exists yet (roadmap T20, D8), so every build uses labelled placeholders (`test.fixme` in `smoke.spec.js`). `deploy.yml` does not set `SITE_ENV: production` yet (D9).
- There's no favicon, `robots.txt`, `sitemap.xml`, Open Graph tags, structured data or 404 page yet.

## Subagents

Project agents live in `.claude/agents/`. They are read-only reviewers: they investigate, run checks and recommend, and never edit source, commit, push or deploy. Production operations (live WordPress, Formspree submissions, workflow re-runs, Pages or secrets changes) need the user's approval. This is what "use agents proactively" (Working principles) means here: delegate only when the task is non-trivial and the agent's independent, focused context helps. Do not delegate trivial edits, single-file questions or work you can do in a couple of tool calls. Whenever you invoke one, say in one line why. Agent teams stay off.

- `frontend-reviewer` (Sonnet): after non-trivial template, CSS or JS changes, or to judge a redesign for responsive layout, accessibility markup and image markup.
- `qa-tester` (Sonnet): after behavior changes, for regression runs, diagnosing failing tests, and coverage gaps in booking, galleries, CMS client and image processing. Use it for `npm run test:wp` after plugin or CMS-client changes.
- `security-reviewer` (Opus): before merges touching the WordPress plugin, CMS client, booking form, dependencies or CI secrets, and before any production WordPress setup.
- `devops-reviewer` (Sonnet): when editing workflows, Docker or env config, when CI or deploy fails, and before the first `redesign` to `main` merge.
- `site-auditor`: Lighthouse performance, accessibility and SEO scores at milestones. Use it instead of `frontend-reviewer` when the question is scores, not code.

Do not run several agents on the same question. Pick the one whose scope fits, and relay only its findings.

## Project docs

- `docs/booking.md` covers the booking system: CTA and prefill config, Formspree, how the client receives inquiries, and the manual live-delivery test.
- `docs/cms.md` covers the headless WordPress: local Docker setup, content model, config, security, image privacy, troubleshooting. `docs/client-guide.md` is the nontechnical guide for Miranda; keep it in sync with the plugin's admin labels.
- `docs/design.md` is the current creative direction: tokens, type, layout rules and what to avoid. Read it before visual work.
- `docs/architecture.md` covers technical decisions and their rationale (the Eleventy migration is approved). `docs/roadmap.md` has the phased tasks (`T#`) and the open user decisions (`D#`). `docs/audit.md` is a dated baseline (2026-11-26). Write a new dated audit rather than rewriting it. Product and design decisions go in `docs/brief.md` once T3 creates it.
- When a decision is made, record it with its rationale in the matching doc. Remove it from the roadmap's open decisions, and delete any instruction it makes obsolete, here or in `.claude/`.
- Update docs in the same change as the code they describe. When a task lands, tick it off in the roadmap and update the Architecture and Commands sections above.
- Keep this file to durable instructions. Link to docs; don't copy or `@`-import them.
- Before finishing a task, record any discovery that would save a future session from re-investigating: a gotcha goes here, design detail goes in `docs/`.
