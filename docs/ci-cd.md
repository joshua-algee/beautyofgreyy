# CI/CD

How code becomes the live site, what protects it, and what is planned. Reviewed 2026-12-15 (devops review plus a read-only look at the repository settings).

## Pipeline

| Trigger                       | Workflow     | What runs                                                                                                                                                                                                                                       |
| ----------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pull request, push `redesign` | `ci.yml`     | One `check` job: `npm ci`, `npm run lint` (Prettier, ESLint, Stylelint, build, html-validate), Playwright browsers (cached), `npm test`.                                                                                                        |
| Push `main`, content update   | `deploy.yml` | `build` (`npm ci`, `npm run build`, upload `_site`), then `check` (source lint, then html-validate and `npm test` on the downloaded artifact), then `deploy` (needs both; publishes that artifact), then `smoke` (HTTP checks on the live URL). |

Why it is built this way:

- `permissions: contents: read` at the top of `ci.yml`, and per job in `deploy.yml`. Only `deploy` gets `pages: write` and `id-token: write` (the OIDC token Pages uses to verify the deploy), so a compromised test step can't publish.
- `concurrency` cancels superseded CI runs but never cancels a deploy in progress (`cancel-in-progress: false` on group `pages`), so a half-published site is impossible.
- The `github-pages` environment only accepts deployments from `main`.
- `deploy` runs only on a run's first attempt. Re-running an old run would publish its old commit or artifact over a newer deployment, so a re-run stops at `rerun-blocked` with an explanation. Start a new run instead: Actions → Deploy → **Run workflow**.

## Pinned versions (supply chain)

- **Node** is pinned in [`.nvmrc`](../.nvmrc) (`26.15.1`; bumped from `26.13.1` on 2026-12-31 for the security fixes in Node 26.15.0, which `npm audit` does not report). Both workflows use `node-version-file: .nvmrc`, so the version lives in one place. Before this, `lts/*` meant a Node release could change the build (including `sharp`, a native dependency) without any commit. **Bumping Node is a deliberate change:** edit `.nvmrc`, run `npm run check` locally on that version, and commit. Dependabot does not update `.nvmrc`.
- **GitHub Actions** are pinned to full commit SHAs with the version in a trailing comment, e.g. `uses: actions/checkout@3d3c…90b1 # v7.0.1`. A tag such as `@v7` can be moved by whoever controls the repository (or an attacker who compromises it); a SHA can't. Dependabot understands this format and opens PRs that change both the SHA and the comment, so pins stay current (`.github/dependabot.yml` already covers `github-actions`). Resolve a SHA with `gh api repos/<owner>/<repo>/git/ref/tags/<tag>`; if `object.type` is `tag` (annotated), follow it with `git/tags/<sha>` to get the commit.
- `tests/ci-config.spec.js` fails if an action loses its pin or a workflow goes back to a floating Node version.

## Post-deploy smoke test

`scripts/smoke.mjs <url>` runs after `deploy-pages` as the `smoke` job. It checks the fixed pages (200, HTML, a minimum size, the expected `<title>`), `style.css` and `script.js`, one home-page image (proves the image pipeline output shipped), and that `/package.json`, `/CLAUDE.md` and `/README.md` return 404. It retries (default 6 times, 10 s apart) because Pages and its CDN can lag a minute behind a deploy. It needs no `npm ci` (Node built-ins only).

Limits, on purpose: it can't roll back (a failure turns the run red; revert the merge on `main` to recover), and a CDN could in theory answer from the previous deploy. It proves the site is up and complete, not that this exact build is the one serving. Run it by hand any time: `node scripts/smoke.mjs https://beautyofgreyy.com/`.

## Repository settings (read-only audit, 2026-12-15)

Nothing was changed. Findings and suggestions, all for the owner to decide:

| Setting               | Current                                                                                                                                    | Notes / suggestion                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch protection     | `main`: PR required (0 approvals), status check `check` required and up to date, admins enforced, no force-push, no deletion. No rulesets. | Good for a solo project. 0 approvals means you can merge your own PR; the real gate is CI plus your merge click.                                                             |
| Deploy environment    | `github-pages`: only `main` may deploy; no required reviewers; admins can bypass.                                                          | Optionally add yourself as a required reviewer so each deploy needs a click. Cost: Dependabot merges would also wait for you.                                                |
| Actions permissions   | All actions allowed; default `GITHUB_TOKEN` is read-only; Actions can't approve PRs; `sha_pinning_required: false`.                        | Now that every action is pinned, you could turn on "Require actions to be pinned to a full-length commit SHA" so an unpinned action can never be added. Needs your approval. |
| Artifacts and logs    | Repository retention 90 days (the maximum). The Pages artifact expires after 1 day; the failure-only Playwright report is kept 14 days.    | Rollback never depends on an old artifact: revert on `main` and the deploy rebuilds.                                                                                         |
| Secrets and variables | None at repository level.                                                                                                                  | `WORDPRESS_URL` will be the first variable (T29). It is not secret: the REST API is public by design.                                                                        |
| Merge options         | Merge commit, squash and rebase allowed; branches not auto-deleted.                                                                        | `redesign` is long-lived, so auto-delete would be wrong for it; leave as is.                                                                                                 |

Re-read on 2026-12-31: branch, environment and Actions settings as above, no repository variables or secrets, Pages enforces HTTPS. The fork pull-request policy, not checked before, is `first_time_contributors`; the recommendation is in [roadmap.md](roadmap.md#remaining-risks-reviewed-2026-12-31). Not verified: certificate renewal beyond its 2027-02-01 expiry (GitHub renews it automatically).

## Should the WordPress integration tests run in CI?

`npm run test:wp` boots real WordPress, MySQL and WP-CLI in Docker, then drives the admin screens and REST API.

**Benefits:** it is the only thing that exercises the plugin's PHP (roles, upload hardening, metadata stripping, the REST contract the build depends on). Those are security properties, and mocked tests can't prove them. GitHub's `ubuntu-latest` runners include Docker, so nothing special is needed.

**Costs:** image pulls and container boot add minutes to every run (not measured here; measure before deciding), a slower and flakier loop than the 2.5-4.5 minute CI today, and a second stack to maintain in Actions (ports, volumes, memory). Almost every commit doesn't touch WordPress code, so most of those runs would verify nothing new.

**Recommendation:** don't add it to `ci.yml` or to the required checks. Add a separate `wp-tests.yml` when production WordPress work starts (roadmap T35), triggered by `workflow_dispatch` and by pull requests that change `wordpress/**`, `config/cms*.js`, `scripts/wp.mjs` or `tests-wp/**`. Keep it **non-required**: a required check skipped by a path filter never reports, which leaves the PR stuck as "pending". Until then, keep running `npm run test:wp` locally after plugin or CMS-client changes, as CLAUDE.md says.

## Testing and deploying the same artifact

Done in roadmap T22 (2026-12-17). `deploy.yml` builds once:

1. `build` runs `npm ci` and `npm run build` (with the repository variables `WORDPRESS_URL` and `SITE_ENV` and the Access secrets, all empty until T29) and uploads `_site` with `upload-pages-artifact`. `.cache/` (WordPress originals and processed photos, named by content hash) is restored before the build and saved after it, also when the build fails, so unchanged photos are not downloaded or encoded again. Only `main` builds.
2. `check` lints the source (`npm run lint:src`), downloads that artifact (`actions/download-artifact`), unpacks it to `_site`, runs html-validate on it and `npm test` with `SITE_DIR=_site`, which makes `playwright.config.js` serve the folder and skip its own build.
3. `deploy` `needs: [build, check]` and runs only `deploy-pages`, which publishes the artifact `build` uploaded. A failed build or check never reaches it, so the live site is untouched.

`ci.yml` stays self-contained (it builds in lint and again in `npm test`) for fast PR feedback. `tests/ci-config.spec.js` asserts the job graph, the single build and the `SITE_DIR` switch.

Limits to remember:

- Specs that build into a scratch folder (`cms-build`, `services`, `seo` commercial, `booking-config`) test the source, not the artifact; they run in `check` too, hermetically.
- The suite fits either kind of artifact (2026-12-31): `tests/helpers/artifact.js` detects a site built from WordPress, and `tests/pages.js` then lists only the gallery pages that exist. Tests that need a particular set of photos (a pair, the "no share image" rule) skip there, and `smoke.spec.js` refuses any placeholder when `SITE_ENV=production`. Checked against three mock sites (one gallery with panoramas and long captions, two galleries, five galleries).
- Until the repository variable `SITE_ENV=production` is set (T29), a push to `main` without `WORDPRESS_URL` ships placeholders, as it does today. Content updates always demand real photos.
- `IMAGE_CACHE_PRUNE=true` (set only in `deploy.yml`) removes from the image cache whatever the site no longer uses, because pull requests can read the cache. Entries expire after 7 days unused.

## Rebuilds when WordPress content changes

A small publisher container next to WordPress starts `deploy.yml` through `workflow_dispatch` after Miranda saves. Built, not yet switched on: [publishing.md](publishing.md).
