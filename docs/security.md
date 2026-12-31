# Security meta and browser protections

Roadmap T26. GitHub Pages cannot send custom response headers (checked live 2026-12-19: `curl -sI https://beautyofgreyy.com/` shows no `Strict-Transport-Security`, `X-Content-Type-Options`, CSP or any other security header). Whatever can be said in HTML is said there; the rest is listed below as a limitation.

## What ships (every page, including 404 and thank-you)

`src/_includes/layouts/base.njk`, first thing after `<meta charset>`. A meta CSP only governs what follows it, so it must stay above `<base>`, `<link>` and `<script>`.

| Protection                       | Value                                                                                                                                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Content-Security-Policy` (meta) | `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src https://formspree.io; form-action https://formspree.io; base-uri 'self'; object-src 'none'` |
| `referrer` (meta)                | `strict-origin-when-cross-origin`                                                                                                                                                                  |

Why it fits the site: no inline script, style or event handler exists (a test fails if one appears, so `'unsafe-inline'` is never needed); fonts are self-hosted; the build re-encodes every photo and serves it from `/img/`, so WordPress origins never appear in a page (`tests/cms-build.spec.js` asserts every image URL is relative); everything not listed falls back to `'none'` (frames, workers, media, manifests); the only outside party is Formspree, for the booking `fetch` (`connect-src`) and the form's no-JavaScript fallback (`form-action`). JSON-LD is data, not script, so `script-src` does not govern it.

Adding anything external (analytics, a map, an embed, a webfont CDN) means editing this policy and `tests/security.spec.js` on purpose; the strictness test will fail until you do.

Links to other sites (a configured `bookingUrl`, the Formspree privacy policy) are navigations, which CSP does not restrict. Those links already carry `rel="noopener noreferrer"`.

## Tests

`tests/security.spec.js`, on desktop Chromium and mobile WebKit:

- every page has exactly one CSP and the referrer meta, ahead of `<base>`, `<link>`, `<script>` and `<title>`;
- the policy is strict (no `unsafe-*`, wildcard, `data:`, `blob:`, `http:`), names only Formspree, is identical on every page, and does not list directives a meta tag ignores;
- no page has an inline script (other than JSON-LD), `<style>`, `style=` attribute, `on*=` handler or `javascript:` link;
- every page loads with no violation or console error, all images decode, no font fails, the mobile menu works, and the booking POST reaches Formspree (intercepted) and redirects;
- the browser really enforces it: an injected inline script, inline style attribute, request to another origin, image from another origin and form to another action are all blocked and reported.

`eval()` is not probed in a browser test, because `page.evaluate` runs through the DevTools protocol, which skips that check. The strictness test asserts there is no `'unsafe-eval'` instead.

## What a `<meta>` cannot do (needs response headers)

Not fixable on GitHub Pages; each needs a host or CDN in front of the site (for example Cloudflare, which D11 may already introduce for WordPress):

- `frame-ancestors` and `X-Frame-Options`: the site can be framed (clickjacking). Accepted: the booking form holds no account or payment data. A frame-buster script is not worth adding.
- `Strict-Transport-Security`: the HTTPS setting in Pages redirects HTTP, but no HSTS header is sent, so a first visit over `http://` can be intercepted. Pages' "Enforce HTTPS" is on (`gh api repos/joshua-algee/beautyofgreyy/pages`).
- `X-Content-Type-Options: nosniff`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy`.
- CSP `report-uri`/`report-to` and `sandbox`: meta ignores them, so violations are not reported anywhere.
- The `Referrer-Policy` header: the meta tag covers navigations from these pages, but not requests for non-HTML files.

## T26 review (2026-12-19)

The `security-reviewer` agent reviewed the policy, the booking form, the plugin, the CMS client and the workflows. Nothing critical or high; the policy is correct, enforced and breaks nothing. Its one tightening (`default-src 'none'`, no `'self'` in `connect-src`) is applied. Not applied: `require-trusted-types-for 'script'` (allowed in a meta tag and `script.js` has no HTML sinks, but it is untested and WebKit support is partial). Not verified: the no-JavaScript form fallback, where Formspree redirects after a native POST (no live submission was made).

Unrelated findings (the six below), tracked as roadmap T37. Items 2 to 6 were fixed on 2026-12-21 (see "T37 remediation"), item 1 on 2026-12-31 (see "Automatic publishing"):

1. _Medium, future design:_ the planned rebuild trigger ([cms.md](cms.md), "Next milestone") keeps a token with Contents read/write in `wp-config.php`; a compromised WordPress could push to the repository. Decide with D12 (a `workflow_dispatch` token with only Actions: write, or the off-WordPress timer). Check whether `main` requiring 0 approvals lets such a token merge its own pull request.
2. `bog_photos`, `bog_cover` and `bog_photo` (`includes/content.php`) ignore `post_password`, so a password-protected gallery is still published by the build. Return nothing when `post_password_required()`, or skip `protected` items in the build.
3. `includes/hardening.php` blocks routes by list, so anonymous visitors can still read `/wp/v2/posts`, `pages`, `types`, `taxonomies` and the `/wp-json/` index (default content, author IDs). Allow-list `bog-galleries` and `bog-slots` for anonymous requests instead.
4. The production checklist ([cms.md](cms.md)) should add a server rule denying PHP execution under `wp-content/uploads` (defence in depth: uploads are re-encoded images).
5. `ci.yml` checkout lacks `persist-credentials: false` (`deploy.yml` has it), and `deploy.yml` puts `needs.deploy.outputs.page_url` straight into `run:` instead of `env:`.
6. `config/cms.js` logs the WordPress-supplied `filename` unchanged (newlines or `::workflow-command::` in CI logs; strip to `[w.-]`), and `res.text()` has no size cap (worst case a failed build).

Checked and fine: plugin roles and capabilities, upload cleaning, REST exposure of media and users, app-password gating, CMS client redirects, size and hash checks, cache file naming, workflow permissions and SHA pins, `npm audit` (0, nothing from npm ships to visitors), no secrets in the tree or history. Not checked: Formspree dashboard settings, branch-protection review counts, the Docker files, ImageMagick's handling of unknown PNG chunks. `npm run test:wp` was not run because T26 changed no plugin or CMS-client code.

## T37 remediation (2026-12-21)

Each fix was test-first (red, then green). Finding numbers are from the list above.

| #   | Fix                                                                                                                                                       | Where                    | Test                                                                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------- |
| 2   | Password-protected galleries and page photos return no photos from the REST fields, judged on the stored password, so the build omits them                | `includes/content.php`   | `tests-wp/hardening.spec.js`                                            |
| 3   | Anonymous REST is an allow-list (the two build routes only); the index, posts, pages, types, taxonomies and the rest return 401                           | `includes/hardening.php` | `tests-wp/hardening.spec.js`                                            |
| 4   | Uploads never execute PHP: plugin-written `uploads/.htaccess` (Apache); nginx rule documented in [cms.md](cms.md) "Production requirements"               | `includes/hardening.php` | `tests-wp/hardening.spec.js` (a probe `.php` in uploads answers 403)    |
| 5   | `ci.yml` checkout sets `persist-credentials: false`; `deploy.yml` passes `page_url` through `env:`                                                        | `.github/workflows/`     | `tests/ci-config.spec.js` (every checkout; no `${{ }}` inside a `run:`) |
| 6   | WordPress-supplied filename, type, size and URL are reduced to `[\w.-]` and cut short before they reach an error; API responses over 8 MiB stop the build | `config/cms.js`          | `tests/cms.spec.js`                                                     |

The focused `security-reviewer` pass found no bypass. Applied from it: the duplicate-entry error now prints its slug through the same sanitiser, and the uploads `.htaccess` is appended to (not skipped) when one exists and also covers `.phps`. Checked and not reproducible on this WordPress: an anonymous `OPTIONS` request does not reveal other routes (kept as a test). Not tested: the 8 MiB cap's streaming path (gzip or chunked bodies) was only checked by hand by the reviewer.

Limits: the allow-list and the password check are enforced by the plugin, so they only protect a WordPress that runs it. The `.htaccess` rule does nothing on nginx (use the documented server rule). Photo downloads were already capped at 50 MB. Still open: `require actions pinned to a full SHA` in GitHub settings (needs approval).

## Dependency advisories (2026-12-31)

`npm audit` reported 11 packages (9 high, 2 moderate) from five root causes, all in development dependencies. `npm audit --omit=dev` reported 0: nothing from npm ships to visitors. They did run on developer machines and in the CI and deploy builds.

| Root cause                                                                                                                                          | Reached through (all transitive)      | Where it runs    | Exposure here                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `domutils` CPU and stack exhaustion on deeply nested markup (high); also flagged `htmlparser2`, `posthtml*`, `@11ty/eleventy` and its bundle plugin | `@11ty/eleventy` HTML post-processing | every build      | Low: it parses our own templates, and WordPress text is autoescaped, so it cannot create nesting                         |
| `ws` memory and CPU exhaustion from crafted WebSocket frames (high)                                                                                 | `@11ty/eleventy-dev-server`           | `npm run serve`  | The dev server listens on all interfaces, so another device on the same network could stall it. Not in CI or on the site |
| `js-yaml` CPU exhaustion (high)                                                                                                                     | `@11ty/eleventy`, its front matter    | every build      | None in practice: only front matter and data files from this repository                                                  |
| `minimatch` slow or memory-hungry patterns (moderate)                                                                                               | `eslint`                              | lint (local, CI) | None in practice: patterns come from our own config                                                                      |
| `@isaacs/nonrecursive-glob-match`, the same `minimatch` flaw (moderate)                                                                             | `eslint`'s `minimatch`                | lint (local, CI) | As above                                                                                                                 |

Fixed with `npm audit fix` (no `--force`, no major upgrade): `@11ty/eleventy` 3.1.8 → 3.2.0 (released to clear these; swaps `posthtml` for `@11ty/posthtml-core`), `ws` 8.23.4, `js-yaml` 4.3.3, `minimatch` 11.0.31. `npm audit` then reported 0, and the built site was byte-identical before and after. `main` keeps the old versions until the next merge.

## Automatic publishing (2026-12-31)

Closes finding 1. The GitHub token is not in WordPress at all: a separate container holds it, with only Actions read/write on this one repository, so neither it nor a broken-into WordPress can change code. Design and reasons: [publishing.md](publishing.md).

The `security-reviewer` pass found nothing critical or high, and no way for a broken-into WordPress to read the token, change the destination, or inject into the workflow or dashboard. Fixed from it: a deployment limit WordPress cannot influence, validation of the status record, `WP_ENVIRONMENT_TYPE` for local WP-CLI, builds only on `main`, pruning of the image cache, ignore rules for env and token files, and a digest pin for the publisher's image. Accepted: a hijacked Photo Manager account can change the live site within minutes, so two-factor and login protection are required before activation. Not verified: anything on GitHub itself (no run was started) and Cloudflare Access.
