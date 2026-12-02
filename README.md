# Zooma

Zooma opens the important pages of an app in a real browser, takes a screenshot of each, and tells you
when one is **broken** (HTTP 4xx/5xx, a "Page not found" page, a crash, missing text) or **changed**
(the screenshot differs from the accepted baseline by more than 1% of pixels).

v0 watches the public pages of https://cosign.co.

## How it works

- `zooma.config.json` lists boards, and each board lists flows. A flow is one or more steps:
  `{ "name", "path" }` opens a page, `"click"` clicks text or a CSS selector, `"expectText"` must be visible,
  `"mask"` hides moving parts (CSS selectors) before the screenshot.
- `src/runner.js` runs every flow in headless Chromium (3 at a time), saves screenshots by content hash,
  and compares each to its baseline. The first screenshot of a step becomes its baseline.
- `src/server.js` is the web app: boards, run details with before/after/diff, "use as baseline", and
  `POST /api/run` for the scheduler.
- Storage is one GCS bucket of JSON and PNG files (or `.data/` locally). There is no database.

Statuses, worst first: **broken**, **changed**, **new** (first screenshot), **passed**.
Console errors and failed requests are shown on each step but do not fail it.

## Run it locally

```sh
npm install
npm run run-checks            # one pass, writes to .data/
npm run dev                   # http://localhost:8080
npm test                      # runs against a tiny local fixture site
```

`node src/cli.js run --base-url https://some-preview.vercel.app --flows landing,jobs` checks another deploy
or a subset. It exits 1 when anything is broken.

## Deploy (Google Cloud)

Zooma is an internal service. It runs on Cloud Run behind IAP, so only signed-in a16z Google accounts can
open it, and it has no public endpoint.

- **Service:** `cosign-ci-zooma` in us-central1, min 0 instances, max 1, 2 vCPU and 2 GiB, IAP on, no public invoker.
- **Identity:** it runs as `cosign-ci-zooma-run`, which can read and write the Zooma bucket and nothing else.
- **Access:** `domain:a16z.com` has `roles/iap.httpsResourceAccessor` on the service.
- **Schedule:** Cloud Scheduler job `cosign-ci-zooma-check` starts the Cloud Run job `cosign-ci-zooma-job`
  (same image, runs `node src/cli.js run`) every 6 hours through the Cloud Run Admin API, as
  `cosign-ci-zooma-run`. The job has no URL, so the scheduler never has to get through IAP. (IAP with
  Google's managed OAuth client doesn't accept service-account tokens.)
- **Alerts:** a broken run logs a structured `ERROR` line. A log-based Cloud Monitoring alert emails the owner.

Ship a new version:

```sh
gcloud builds submit --region=us-central1 --tag us-central1-docker.pkg.dev/$PROJECT/cosign-ci/zooma:<tag> .
gcloud run deploy cosign-ci-zooma --region=us-central1 --image=us-central1-docker.pkg.dev/$PROJECT/cosign-ci/zooma:<tag>
```

`gcloud run deploy` keeps the existing service account, IAP setting and environment. Update the job too:
`gcloud run jobs update cosign-ci-zooma-job --region=us-central1 --image=<same image>`.

## Phases

- **v0 (live):** 13 public Cosign pages, checked every 6 hours by Cloud Scheduler. Catches 404s, "Page not found" pages,
  navigation errors and missing text, and flags visual changes over 1%. Broken pages are retried once before alerting.
- **v1 (live):** add and remove pages from the Pages screen, before/after/diff on changed screenshots,
  "use as baseline", flows with clicks, and checking another deploy (`POST /api/run?base_url=...`).
- **v2 (built, off):** set `ANTHROPIC_API_KEY` on the service and every changed screenshot gets a
  one-line verdict from Claude ("looks fine" / "worth a look" / "looks broken").

Not built on purpose, to keep it simple: signed-in pages (needs a test account and secret storage),
Slack alerts (the Cloud Monitoring email covers v0), per-branch boards.

## Cost

Each run is about 35 seconds on one Cloud Run instance (2 vCPU, 2 GiB). Four runs a day is about
4,500 vCPU-seconds a month, inside Cloud Run's free tier. Screenshots are deduplicated by hash, so
storage grows only when pages change (about 2 MB per full set). The container image is about $0.10 a
month in Artifact Registry. With the AI judge on, each changed page costs roughly one or two cents.
