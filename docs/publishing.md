# Automatic publishing

Miranda saves photos in WordPress and the website updates by itself. Built and tested locally on 2026-12-31 (roadmap T25). **It is off**: it needs the production WordPress and the [activation steps](#activation) below.

## How it works

```
WordPress (plugin)          publisher (own container)         GitHub Actions (deploy.yml on main)
save → content changed? ──▶ wait for 60 quiet seconds ──────▶ build: read WordPress, process photos
       write the change     start deploy.yml, get run ID      check: lint, html-validate, all tests
       record               ask how the run is going ◀─────── deploy: publish that same artifact
dashboard message ◀──────── write the status record           smoke: look at the live site
```

1. **Notice.** At the end of any request that touched a gallery, a page photo or a photo's details, the plugin ([`includes/publishing.php`](../wordpress/beautyofgreyy-cms/includes/publishing.php)) hashes everything the build reads: published galleries that have photos, their order, alt text, captions, covers and page photos. A different hash is a change. Autosaves, revisions, drafts, unused uploads, unchanged saves and the build's own requests give the same hash, so they do nothing.
2. **Wait.** The publisher ([`wordpress/publisher/publisher.php`](../wordpress/publisher/publisher.php)) checks the change record every 10 seconds and acts once 60 seconds (configurable) have passed without another change. It is a normal running container, so it needs no website visitor and no WP-Cron.
3. **Request.** It starts `deploy.yml` on `main` with `workflow_dispatch`. GitHub answers with the run's ID, which it follows until the run ends.
4. **Build, test, deploy.** The usual pipeline ([ci-cd.md](ci-cd.md)): one build, tests on that artifact, then that artifact is published. A content update forces `SITE_ENV=production`, so a missing WordPress or a placeholder photo fails the run.
5. **Report.** Only a run that GitHub reports as successful is shown to Miranda as "Website successfully updated".

One deployment runs at a time. A change made meanwhile gets its own deployment afterwards. If a merge to `main` replaces a waiting content run, the publisher sees it as cancelled and asks again after 5 minutes (up to 5 times). The publisher never starts more than one deployment a minute or 12 an hour.

### Why the plugin does not call GitHub itself (decision D12)

WordPress is the most exposed part of the system, so it never holds the token. The publisher runs in a separate container, loads no WordPress code and reads the database as untrusted data. The repository, workflow and branch are constants in its code. Someone who takes over WordPress can ask for rebuilds and change photos, but cannot read the token or deploy anything else. It also means that saving never waits for GitHub. The cost is one small extra container (about 10 MB of memory), using an image the stack already has.

### When things go wrong

| Problem                                                      | What happens                                                                                                                                              |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub unreachable, 5xx or rate limited                      | Tried again after 1, 2, 4 ... 60 minutes, or as long as GitHub asks. After 8 tries (about 2 hours): "failed".                                             |
| Token wrong or expired, permission missing, workflow missing | One try, then "failed". No repeats until someone clicks **Try again**, a new change is saved, or the publisher restarts.                                  |
| WordPress down, bad photo, failed test or failed build       | The run stops before `deploy`, so the live site stays as it was. Tried once more after 5 minutes, then "failed". GitHub emails you about each failed run. |
| Deployed, but the check of the live site afterwards failed   | Shown to Miranda as updated, because it is. GitHub emails you, and the technical line says `after`.                                                       |
| Server or container restarts                                 | Both records are in the database, so waiting changes are still sent and a running deployment is still followed.                                           |

Miranda's changes are saved in WordPress in every case.

## What Miranda sees

A "Website update" box on the dashboard and beside every gallery and page photo. It refreshes by itself: _Website update scheduled_, _requested_, _successfully updated_ (with the time), or _failed. Your changes are saved_, with a **Try again** button. While publishing is off, it says that changes appear after the next update. Administrators also see a technical line with the reason, HTTP code, run ID and token expiry date.

## Settings

On the server (the production stack's root-only env file, template in [`wordpress/publish.env.example`](../wordpress/publish.env.example)):

| Variable                       | Default  | Meaning                                                          |
| ------------------------------ | -------- | ---------------------------------------------------------------- |
| `BOG_PUBLISH_ENABLED`          | `false`  | Only the exact word `true` turns publishing on.                  |
| `BOG_PUBLISH_DEBOUNCE_SECONDS` | `60`     | Quiet seconds after the last change, 0 to 3600.                  |
| `BOG_PUBLISH_TOKEN_FILE`       | required | Path on the server of the file holding only the GitHub token.    |
| `WP_DB_PASSWORD`               | required | Already set for the stack; the publisher uses the same database. |

In GitHub (repository **Settings → Secrets and variables → Actions**):

| Name                                                | Kind     | Value                                                                                          |
| --------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------- |
| `WORDPRESS_URL`                                     | Variable | The public `https` address of WordPress, e.g. `https://cms.example.com`                        |
| `SITE_ENV`                                          | Variable | `production`: from then on no build can publish placeholders, including merges to `main`       |
| `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` | Secrets  | The Cloudflare Access service token, only if WordPress is behind Access (D11). Both or neither |

`BOG_PUBLISH_TEST_API` and `BOG_PUBLISH_TOKEN_PATH` exist for the tests only. Never set them on the server.

### Token: fine-grained personal access token (recommended)

|                           | Fine-grained token                                   | GitHub App                                                  |
| ------------------------- | ---------------------------------------------------- | ----------------------------------------------------------- |
| Scope                     | One repository, Actions only                         | The same                                                    |
| What sits on the server   | A token that expires                                 | A private key that does not                                 |
| Who hears of a failed run | You: GitHub emails the person whose token started it | Nobody: runs belong to a bot                                |
| Extra work                | Replace it once a year                               | Register and install an app; signing code for hourly tokens |

For one repository with one owner, the token is simpler and its failure emails matter. An app becomes the better choice if other people maintain the site or the yearly replacement gets forgotten.

Permissions: **only this repository**, **Actions: Read and write** (Metadata: Read is added automatically) and nothing else. It cannot change code, settings or secrets, and only `main` can deploy. It can start, re-run and cancel runs, delete logs, artifacts and caches, approve runs of outside pull requests and disable workflows, so treat it as a secret.

## Activation

Do these in order, once the production WordPress is online (roadmap T28).

1. **Merge** `redesign` into `main`, so the live `deploy.yml` accepts content updates. Before that, GitHub answers 422. Never re-run a Deploy run from before this merge: those lack the protection against publishing old versions. GitHub allows re-runs for 30 days, so delete those runs in Actions if you want to be certain.
2. **Fill WordPress**: the three page photos in use, alt text for the About portrait, and at least one gallery with photos. Otherwise the build fails on purpose.
3. **Protect the accounts.** From now on, whoever can sign in as Miranda can change the live website without anyone looking first. Two-factor on both WordPress accounts and the login protection in [cms.md](cms.md#production-requirements) must be in place, not planned.
4. **Cloudflare Access** (if D11 is decided that way). In Zero Trust, create a service token. Give it a **Service Auth** policy on an Access application covering only `/wp-json/wp/v2/bog-galleries`, `/wp-json/wp/v2/bog-slots` and `/wp-content/uploads/`, so it never opens the login page. That application also needs your and Miranda's normal Allow policy, because the dashboard uses those addresses too.
5. **GitHub**: add the variables and secrets from the table above. Also recommended, under Settings → Actions → General: require approval for all outside contributors, because their pull requests can read the image cache.
6. **Test the build alone**: Actions → **Deploy** → **Run workflow** on `main`, with the field left empty. Check that beautyofgreyy.com shows the real photos.
7. **Create the token**: GitHub → your profile picture → Settings → Developer settings → Personal access tokens → Fine-grained tokens → **Generate new token**. Resource owner `joshua-algee`, expiration up to one year, **Only select repositories** → `beautyofgreyy`, Repository permissions → **Actions: Read and write**. Put a reminder in your calendar two weeks before it expires.
8. **Put it on the server** (paste the token, press Enter, then Ctrl+D):

   ```sh
   sudo install -d -m 755 /etc/beautyofgreyy
   sudo sh -c 'umask 077; cat > /etc/beautyofgreyy/github-token'
   sudo chown 65532:65532 /etc/beautyofgreyy/github-token
   sudo chmod 400 /etc/beautyofgreyy/github-token
   ```

9. **Switch it on**: set `BOG_PUBLISH_ENABLED=true` and `BOG_PUBLISH_TOKEN_FILE=/etc/beautyofgreyy/github-token` in the stack's env file, then start the publisher by adding its Compose file to the usual command:

   ```sh
   docker compose --env-file <env file> -f compose.production.yaml -f compose.publish.yaml up -d
   docker compose --env-file <env file> -f compose.production.yaml -f compose.publish.yaml logs publisher
   ```

   The log must say `started: publishing to joshua-algee/beautyofgreyy main`. The production Compose file (T23, name assumed here) must sit in the same `wordpress/` folder, call its database service `db` and give it a health check, use the database name and user `wordpress`, and leave `WP_ENVIRONMENT_TYPE` at `production`.

10. **Verify** the whole chain, as below.

### Verifying the whole chain

1. As Miranda's account, change the order of two photos and click **Save**. The box says _scheduled_.
2. After about a minute it says _requested_, and Actions shows a run named "Content update ...".
3. When the run is green, the box says _successfully updated_ and the live gallery shows the new order.
4. Make three quick saves in a row. Only one new run may appear.
5. Failure check: open the About portrait's photo in the Media Library, clear its alternative text and save. The run must fail, the live site must stay as it was, and after the automatic second try the box must say _failed_. Put the text back and it recovers.
6. Reboot the server during a scheduled update. It must still go out.

## Everyday operations

- **Update the site by hand**: Actions → Deploy → **Run workflow** on `main`, field empty (or `gh workflow run deploy.yml --ref main`). From the server, `wp bog publish` in the WP-CLI container records a change even if nothing changed, and the publisher sends it.
- **Don't re-run old runs.** A re-run would bring back its old commit or artifact, so `deploy` is skipped on re-runs and the run says so. Use **Run workflow** instead, which always builds the current code and content.
- **Turn it off**: set `BOG_PUBLISH_ENABLED=false` and run the `up -d` command again. Changes keep being recorded and are sent when it is turned back on. To cut access at once, delete the token on GitHub.
- **Replace the token** (yearly, or if it may have leaked): create a new one (step 7), overwrite the file (step 8), run the `up -d` command with `--force-recreate publisher`, click **Try again** or run `wp bog publish`, check that a run starts, then delete the old token on GitHub.
- **Health**: `docker ps` shows the publisher as `unhealthy` when an update has failed for good or the loop has stopped. Hook the T30 monitoring to that.

## Troubleshooting

Look at the technical line in the box (as administrator) or at `docker compose ... logs publisher`.

| Reason shown                                   | Fix                                                                                                                                 |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `token`                                        | The file is missing, empty or not readable by user 65532. Repeat step 8 and recreate the container.                                 |
| `refused` (HTTP 401)                           | Token expired or deleted. Replace it.                                                                                               |
| `refused` (HTTP 403 or 404)                    | Token lacks Actions: Read and write, or access to this repository.                                                                  |
| `refused` (HTTP 422)                           | `main` has no `content_update` input yet (step 1), or the Deploy workflow is disabled.                                              |
| `unavailable`                                  | GitHub or the server's internet is down. It retries; later click **Try again**. See https://www.githubstatus.com.                   |
| `run`                                          | The run failed. Open it in Actions. Usually WordPress was unreachable or a photo lacks alt text ([cms.md](cms.md#troubleshooting)). |
| `cancelled`                                    | Five runs were cancelled in a row. Look at Actions for the reason, then **Try again**.                                              |
| `after`                                        | The update is live, but the smoke test of the live site failed. Look at the run in Actions.                                         |
| `unconfirmed`                                  | No result within 3 hours. Look at Actions, then **Try again**.                                                                      |
| `environment`                                  | WordPress does not say it is `production`. This is what stops a local copy from deploying.                                          |
| Box says _paused_                              | The publisher has not checked in for 10 minutes: `docker compose ... ps`, then `up -d`.                                             |
| Build: `WordPress is unreachable ... redirect` | Cloudflare Access refused the build: check the two `CF_ACCESS_*` secrets and the Service Auth policy.                               |

## Limits

- The first build downloads every original from the home connection. Later builds reuse the image cache, unless nothing was published for 7 days (GitHub then drops it). Even a failed first build keeps what it downloaded, so a second run continues from there.
- The image cache on GitHub holds the full-size originals of the photos on the site. A removed photo leaves it with the next deployment; older copies expire within 7 days.
- The publisher uses WordPress's own database password. It is the more trusted of the two, so a separate account would add little.
- With `SITE_ENV=production`, a merge to `main` also needs WordPress to be online. If the server is off, the deploy fails and the live site stays as it was.
- Changing the Commercial photo starts an update even while commercial work is hidden. Harmless.
- A gallery scheduled for a future date is published by WordPress's own cron, so the production stack needs real cron (T23).

## Tests

`npx playwright test -c playwright.wp.config.js publishing` runs the plugin and the publisher against real WordPress and MySQL with a mocked GitHub ([`tests-wp/publishing.spec.js`](../tests-wp/publishing.spec.js)). `tests/ci-config.spec.js` guards the workflow and the fixed destination; `tests/cms.spec.js` the Access headers. A local WordPress cannot deploy: the publisher is not in the local stack, it refuses a WordPress marked `local`, and a real token is never sent to a test server.
