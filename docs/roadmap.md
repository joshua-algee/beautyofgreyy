# Roadmap

The one plan from today's `redesign` branch to a production site that Miranda runs herself. Reconciled against the code, tests and Git history on 2026-12-17, when the user approved the current visual design as the frontend baseline and chose to self-host WordPress on their Dell OptiPlex 7040 MT. Older plans are summarised under [History](#history); don't revive a retired task just because it was once listed.

How to use it: start a session with "Do T# from docs/roadmap.md". Each task is test-first where it changes behavior (CLAUDE.md) and ends with `npm run check` (plus `/verify` for visual work). Tick it off here in the same change, with the date. **Blocker** = launch can't happen without it; **Should** = do before launch unless time forces otherwise; **Later** = optional or post-launch.

## Checkpoint (2026-12-31): development complete, server setup not started

Everything that can be built without the server is done: the approved design, the client's logo (T34), the motion system and responsive fixes ([design.md](design.md)), the CMS plugin, automatic publishing (T25, switched off), CI/CD and the security fixes. `redesign` is not merged into `main`, so the live site is still the 2026-12-15 build. Blocked on the server: D10, D11 and D13, then T23, T24, T27 to T31 and the T37 leftover. Resume by reading the OptiPlex details first, then record D10, D11 and D13 here. What must be true before production is under [Remaining risks](#remaining-risks-reviewed-2026-12-31).

## Where things stand (verified 2026-12-31)

| Area                             | State                                                                                                                                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design and pages                 | **Approved** 2026-12-17 ([design.md](design.md)). Home, About, Pricing, Portfolio + six gallery pages, Booking, Thank-you. Commercial is built but switched off.                                          |
| Tests                            | `npm run check` green: 680 passed, 132 skipped (mostly mobile copies of Node and build specs), 0 failed. `npm run test:wp`: 75 passed. Both on Node 26.15.1. `npm audit`: 0 vulnerabilities.              |
| CI/CD                            | `ci.yml` on PRs and `redesign`; `deploy.yml` on `main` → GitHub Pages, then a live smoke test. Actions SHA-pinned, Node in `.nvmrc`. `deploy.yml` builds once, tests that artifact and deploys it (T22).  |
| CMS (plugin + build client)      | Done and tested against local Docker WordPress ([cms.md](cms.md)). No production WordPress yet, so every build, including the live site, uses labelled placeholders.                                      |
| Booking                          | Code done. Live delivery confirmed by the user 2026-12-21 (T32).                                                                                                                                          |
| Automatic publishing             | Built and tested against a mocked GitHub (T25). **Off**: the switch defaults to `false`, the local stack has no publisher, a WordPress marked `local` is refused, and GitHub has no variables or secrets. |
| Motion and responsive layout     | Done ([design.md](design.md), "Motion").                                                                                                                                                                  |
| Live site (`beautyofgreyy.com`)  | Still the 2026-12-15 build (older design, placeholders). The approved design is on `redesign` only.                                                                                                       |
| SEO, 404, favicon, security meta | 404, sitemap, robots, canonical, Open Graph and JSON-LD done (T21); meta CSP and referrer policy done (T26). Logo, favicon set and footer mark done (T34, 2026-12-30).                                    |

## Launch definition

`beautyofgreyy.com` is built from the production WordPress with Miranda's real photos; she can change photos herself and see them live within minutes without help; a test inquiry has reached her inbox; the deploy ships the exact artifact it tested; WordPress is backed up off-site with a restore that has been practised; and the launch checks in T33 pass.

## Target architecture (intended; open choices are D10, D11 and D13)

Unchanged: Eleventy builds a static site, GitHub Actions tests and deploys it to GitHub Pages, Formspree handles booking. WordPress stays an editor only and never serves visitors, so **the OptiPlex being off, rebooting or offline never takes the website down**. It only pauses editing and rebuilds. That is what makes home hosting reasonable here.

New: production WordPress runs in Docker Compose on the OptiPlex. Without opening a port on the home router, it has to be reachable by Miranda's browser (to edit) and by GitHub's runners (to build). The recommended way is an outbound-only Cloudflare Tunnel (the domain's DNS is already on Cloudflare) with Cloudflare Access in front of the whole WordPress hostname (D11). A saved change triggers a `deploy.yml` run ([publishing.md](publishing.md)).

---

## Remaining risks (reviewed 2026-12-31)

The limitations accepted in the security and DevOps reviews ([security.md](security.md), [publishing.md](publishing.md), [ci-cd.md](ci-cd.md), [cms.md](cms.md)). GitHub settings were re-read that day.

**Must resolve before production**

| Risk                                                                                                                 | Resolved by |
| -------------------------------------------------------------------------------------------------------------------- | ----------- |
| A hijacked Photo Manager account changes the live site within minutes: two-factor and login rate limiting are needed | T28, T29    |
| The host needs the ImageMagick allow-list and limits, the PHP upload limits, HTTPS and environment type `production` | T23         |
| Scheduled galleries publish only with real cron                                                                      | T23         |
| nginx only (D10 recommends Apache, which is covered): `.php` in uploads must answer 403                              | T23, T37    |
| No backup of WordPress exists, and no restore has been practised                                                     | T24, T29    |
| The publishing chain has never run against GitHub or Cloudflare Access; GitHub refuses it until `redesign` is merged | T29         |

**Recommended before production** (the GitHub settings need your approval)

| Risk                                                                                                                                                                                       | Action                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| The repository is public and the image cache will hold full-size originals; only first-time contributors need approval to run a workflow, and a pull request's workflow can read the cache | Settings → Actions → General: require approval for all outside contributors, before T29 |
| GitHub does not require actions to be pinned to a SHA (every action is, and a test checks)                                                                                                 | Turn the setting on                                                                     |
| A silent failure (server off, publisher stopped, backup not run) goes unnoticed                                                                                                            | T30                                                                                     |
| The upload processing-time factor was measured on the development machine                                                                                                                  | Re-measure on the OptiPlex (T28)                                                        |
| The booking form without JavaScript (native POST and redirect) is untested live                                                                                                            | T33                                                                                     |

**Safe to defer**

| Risk                                                                               | Why it can wait                                                                                                  |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Pages sends no HSTS, `frame-ancestors`, `nosniff` or other security headers        | No accounts, cookies or payment data on the site, and HTTPS is enforced. Needs a CDN in front of the public site |
| No CSP violation reports, no Trusted Types                                         | The policy is tested in the browser and `script.js` has no HTML sinks                                            |
| `main` needs 0 approvals and deploys need no reviewer                              | One owner: the pull request, the required check and the merge click are the gate                                 |
| The publisher uses WordPress's database password                                   | It is the more trusted of the two processes                                                                      |
| A gallery missing from the public API is left out silently (T36)                   | Galleries cannot be created or deleted in WordPress, so this takes a deliberate unpublish                        |
| The smoke test cannot roll back or prove which build is serving                    | A failed deploy leaves the old site live, and a revert on `main` restores                                        |
| Uploaded originals are public at their WordPress URL, published or not             | They are stripped of metadata, and D11, as recommended, puts a login in front of them                            |
| A CI run once hit its 15-minute limit because the runner's `apt` hung (2026-12-22) | The next run passed in 7 minutes. A content update is retried once; if it recurs, add a step timeout             |

## Phase 1: Finish the codebase (no server needed)

Everything here can be built and tested on the dev machine against local Docker WordPress. T21 and T22 need no decisions; T23 and T24 need D10, D11 and D13 first.

- [x] **T21 Error page and search basics.** Done 2026-12-17: `src/404.njk` (uses `<base href="/">` because Pages serves it at any depth, so it has no skip link and no booking invitation), `src/robots.njk`, `src/sitemap.njk` (gallery pages come from `photos.galleries`, because a paginated template appears once in `collections.all`), SEO tags inline in `base.njk` (canonical from `site.url`, kept equal to `CNAME` by a test), `og:image` only from a real WordPress hero as a 1200x630 JPEG (`shareImage` in `config/photos.js`; placeholders get none), JSON-LD on the home page only. Tests: `tests/seo.spec.js`, plus one in `cms-build.spec.js`. Original spec: Blocker. A `404.html` in the site's design (GitHub Pages serves it for every unknown URL, including the retired `/commercial.html`), `robots.txt`, `sitemap.xml` listing exactly the indexable pages, a canonical URL per page, Open Graph/Twitter tags (image from the hero photo), and `ProfessionalService` JSON-LD built only from facts the site already states (no invented address, hours or area). Acceptance: tests prove the sitemap equals the indexable pages in `tests/pages.js` (gallery pages included, thank-you and 404 excluded), every page has a unique title, a description and an absolute canonical, the JSON-LD parses, and an unknown URL renders the 404 page with a link home. No favicon until a real logo exists (T34).
- [x] **T22 Build once, test that artifact, deploy it.** Done 2026-12-17 in code and tests; the manual `workflow_dispatch` run on `main` is still to do after the merge (needs approval). Details in [ci-cd.md](ci-cd.md). Original spec: Blocker (must land before T29). Today the deploy rebuilds after testing ([ci-cd.md](ci-cd.md), "Testing and deploying the same artifact"); once WordPress feeds the build, a photo published in between would ship untested. `deploy.yml`: one `build` job (production env, `actions/cache` for `.cache/`) uploads `_site`; `check` serves and tests that artifact (a `SITE_DIR` switch in `playwright.config.js`; lint and html-validate read it too); `deploy` `needs: [build, check]` and publishes the same bytes. `ci.yml` stays as it is for fast PR feedback. Acceptance: `tests/ci-config.spec.js` asserts the job graph and that the deployed artifact is the tested one; one manual `workflow_dispatch` run on `main` after the merge (needs approval).
- [ ] **T23 Production WordPress stack, tested locally.** Blocker. Needs D10 and D11. A production Compose file (not `compose.yaml`, which carries local-only settings) with: pinned images and `restart: unless-stopped`; no host ports (only the tunnel container reaches WordPress); secrets from a root-only env file; `WP_ENVIRONMENT_TYPE=production` and no `BOG_ALLOW_APP_PASSWORDS`; the public `https` URL as `WP_HOME`/`WP_SITEURL` with the proxy's `X-Forwarded-Proto` trusted (the build rejects photos whose URL isn't on `WORDPRESS_URL`'s origin); the PHP limits and ImageMagick allow-list policy from [cms.md](cms.md) "Production requirements"; real cron instead of WP-Cron; the Two Factor plugin pinned. Acceptance: it boots locally with a dummy tunnel token, `npm run test:wp` stays green, a scripted check proves app passwords are off and `policy.xml` is the allow-list, and the server setup is written as a short runbook in cms.md. The publisher overlay (`wordpress/compose.publish.yaml`) must work on top of it: database service `db`, database and user `wordpress`.
- [ ] **T24 Backup and restore.** Blocker. Needs D13 for the off-site target (the scripts can be built first). One script that dumps the database (consistent `mysqldump --single-transaction`) and archives the uploads volume into an encrypted, versioned repository on a local disk and off-site, with retention; one that restores both into an empty stack. Acceptance: a test backs up a populated local stack, destroys it, restores it, and the site build from the restored stack matches the original (same photo hashes).
- [x] **T25 Rebuild when Miranda saves.** Done 2026-12-31 in code, off by default ([publishing.md](publishing.md)): the plugin notices changes, a separate publisher container starts `deploy.yml` with `workflow_dispatch` and reports the result in the dashboard, and the test suite accepts a site built from real photos. Switching it on is part of T29.
- [x] **T26 Security meta and pre-production review.** Done 2026-12-19: strict meta CSP (`default-src 'none'`, Formspree only in `connect-src` and `form-action`) and a `strict-origin-when-cross-origin` referrer meta on every page, tested in `tests/security.spec.js` (policy text, enforcement in the browser, and that pages, images, fonts, the menu and the booking POST still work); what a meta tag cannot do is in [security.md](security.md). The `security-reviewer` pass found nothing critical or high; its other findings are T37. Still open from the spec: GitHub's "require actions pinned to a full SHA" (needs approval). Original spec: Should. Meta CSP (`default-src 'self'`; Formspree in `connect-src` and `form-action`), `<meta name="referrer" content="strict-origin-when-cross-origin">`, tests that every page carries them and still works (booking POST included). Then the `security-reviewer` agent on the plugin, CMS client, production stack and workflows before T28. Optionally turn on GitHub's "require actions pinned to a full SHA" (needs approval).

## Phase 2: Stand up the server (needs the OptiPlex)

Do these in order. Nothing here is started until the user says so: each step exposes a service or creates an account.

- [ ] **T27 Host.** Blocker. Needs D10. Latest Dell BIOS, "AC power recovery: on", SSD for the system and data; install the chosen OS; SSH keys only, no password login; unattended security updates; host firewall denying all inbound; SMART disk monitoring; Docker Engine from the official repository. Acceptance: a port scan from the LAN shows only SSH; a reboot brings the stack back unattended.
- [ ] **T28 Production WordPress online.** Blocker. Deploy the T23 stack, run `wp bog install`, create the administrator and Miranda's Photo Manager account with two-factor, delete sample content, then connect the tunnel and Access (D11). Acceptance: from outside the home network, the hostname asks for Access login first; after it, the Photo Manager can log in, upload a 60 MP photo and save a gallery; anonymous requests get nothing from WordPress.
- [ ] **T29 Connect the build to production.** Blocker. Needs T22, T28. Follow [publishing.md](publishing.md), "Activation": the `WORDPRESS_URL` and `SITE_ENV=production` variables (this retires old D9: a missing or broken WordPress then fails the deploy instead of shipping placeholders), the Access service-token secrets if D11 goes that way (the build client already sends them), and the publisher; schedule T24 backups. Acceptance: Miranda saves a gallery → `deploy.yml` runs → the live gallery shows it, end to end; a deliberately broken alt text fails the run and leaves the old site live; the first scheduled backup completes and a restore drill on the real data succeeds.
- [ ] **T30 Monitoring.** Should. Failed deploys already email the owner. Add: the backup job and the rebuild sender report failure (a dead-man check, so silence is noticed, not just errors), and a weekly reminder to look at host updates. Keep it to what the user will actually read.

## Phase 3: Content and launch (needs Miranda)

- [ ] **T31 Miranda's photos.** Blocker. Needs T29. Walk Miranda through [client-guide.md](client-guide.md) on the real system; she uploads the first batch with her own alt text. Then confirm the suite passes against the production build (with `SITE_ENV=production` it refuses any placeholder), and settle the design questions only real photos can answer ([design.md](design.md), "Waiting on real photography"). Update the client guide wherever the real setup differs.
- [x] **T32 Booking delivery.** Done 2026-12-21 (user confirmed the TEST submission arrived). One labelled TEST submission on the live site, confirmed in Miranda's inbox ([booking.md](booking.md), "Manual acceptance test").
- [ ] **T33 Launch checks and release.** Blocker. `site-auditor` on the production build (budgets: LCP < 2.5 s, CLS < 0.1, home transfer < 1.5 MB, Performance ≥ 90, Accessibility/SEO/Best Practices 100); a manual keyboard and screen-reader pass; `code-review` of `redesign` vs `main`; the user's cross-device check; the user approves and merges; watch the deploy and the live smoke test; submit the sitemap in Search Console (user).

## Later (optional and post-launch)

- **T34 Logo, favicon and contact links.** Logo and favicon done 2026-12-30 (see `docs/design.md`, "Logo and favicon"). Still open: email, social links and service area, as soon as Miranda supplies them (only real values).
- **T35 `wp-tests.yml`**: the real-WordPress suite in CI on PRs that touch `wordpress/**`, `config/cms*.js` or `tests-wp/**`, never a required check ([ci-cd.md](ci-cd.md)).
- [ ] **T37 Pre-production review follow-ups.** Items 2 to 6 of the [security.md](security.md) list done 2026-12-21 (password-protected galleries, anonymous REST allow-list, no PHP in uploads, workflow hardening, build log sanitising and response cap). Item 1 (token scope) done 2026-12-31 with T25. Remaining: add the nginx uploads rule to the T23 production stack (acceptance there: a `.php` file in uploads answers 403).
- **T36 Report a missing gallery**: the build can't tell a deleted gallery from a draft (needs the plugin to expose gallery names publicly).
- Small cleanups: move the remaining raw px spacing in `style.css` into tokens; visual snapshot tests once real photos settle (Linux baselines).
- Turning commercial photography back on (`services.commercial`, one switch, [architecture.md](architecture.md)), and analytics (deferred; a cookieless option plus a CSP update) only on the user's request.

**Maintenance after launch:** bump WordPress, PHP and MySQL image tags deliberately (Dependabot can watch the production Compose file), then run `npm run test:wp`; back up before each upgrade; rotate the rebuild token before it expires; a restore drill every quarter; bump Node by hand in `.nvmrc`, checking its security releases monthly (`npm audit` does not report them); keep `npm audit` clean.

---

## Decisions needed from the user

| #   | Decision                                    | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                 | Needed by |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| D10 | Server OS and virtualization                | A current Debian stable or Ubuntu LTS installed directly on the OptiPlex, running Docker Compose: it reuses the stack the tests already exercise and has the fewest moving parts. Proxmox only if the machine will host other services too. Keep the tested Apache WordPress image in production: the plugin's uploads `.htaccess` already blocks PHP, whereas nginx needs the documented uploads rule added and tested (T37). | T23, T27  |
| D11 | How WordPress is reached from outside       | Cloudflare Tunnel (outbound only: no router ports, home IP hidden, free) with Cloudflare Access on the whole WordPress hostname, e.g. `cms.beautyofgreyy.com`. GitHub's build authenticates with an Access service token, the first secret in CI, replacing today's "public read API". Alternative: Tailscale, which means an app on Miranda's devices.                                                                        | T23, T28  |
| D13 | Off-site backup destination (possible cost) | Encrypted, versioned backups to a local USB disk plus one off-site copy (low-cost object storage or a cloud drive you already pay for).                                                                                                                                                                                                                                                                                        | T24, T29  |
| D14 | Merge the approved design to `main` early   | Yes, once T21 lands (so retired URLs get a proper 404): the live site shows the older design with the same placeholders, so the merge is a pure improvement and makes later reviews smaller. Needs your approval at the time.                                                                                                                                                                                                  | after T21 |

---

## History

The plan approved on 2026-11-26 ran Phases 0-9 (T1-T20, D1-D9). Its outcome:

- **Done:** T1 Eleventy migration (2026-11-26), T2b first deploy (PR #1), T6 image pipeline, T14a booking destination, T19 headless WordPress CMS (all 2026-12-15); T5 tokens and self-hosted fonts, T8 nav/footer, T9 Home, T10 Portfolio and gallery pages, T11 pricing CTAs, T12 About and Thank-you (the approved redesign, 2026-12-17). Booking code (T14) is done; its live check passed 2026-12-21 (T32).
- **Superseded:** T3 brief and T4 creative directions (the approved design and [design.md](design.md) replace them, so there will be no `brief.md`); T7 component macros (the approved pages are built from shared layouts and partials, with no duplication worth abstracting); T2 and its `pricing.json` (each price appears once on the site, guarded by `design.spec.js`, so moving them into data adds indirection without removing duplication).
- **Folded into new tasks:** T12's 404 page and T15 SEO → T21; T13 photo intake → T31; T16 accessibility/performance pass and T18 release → T33; T17 hardening → T26; T20 production WordPress → T22-T25 and T27-T29; the logo from T8 → T34.
- **Decisions:** D1 `.html` URLs and D7 early deploy ([architecture.md](architecture.md)), D4 optional email, D5 analytics deferred (2026-11-26). D2 kept the nav label "Pricing" and D6 chose no photo viewer (gallery pages already show every photo whole, up to 88vh), both delegated to Claude and settled by the approved design. D3 creative direction approved by the user 2026-12-17. D8 (hosting) resolved by the user 2026-12-17: self-hosted on the OptiPlex, with the open details now D10-D13. D9 (`SITE_ENV: production`) is no longer a separate decision: it ships with T29, when there is a WordPress to point at. D12 (what sends the rebuild signal) settled 2026-12-31: the plugin records the change, a separate container holding the token sends it ([publishing.md](publishing.md)).
