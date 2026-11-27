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

One Cloud Run service with no minimum instances, so it costs nothing while idle.

```sh
gcloud builds submit --region=us-central1 --tag us-central1-docker.pkg.dev/$PROJECT/cosign-ci/zooma:v0 .
gcloud run deploy cosign-ci-zooma --region=us-central1 --image=us-central1-docker.pkg.dev/$PROJECT/cosign-ci/zooma:v0 \
  --memory=2Gi --cpu=2 --concurrency=4 --min-instances=0 --max-instances=1 --timeout=900 \
  --service-account=ci-runner@$PROJECT.iam.gserviceaccount.com \
  --set-env-vars=ZOOMA_BUCKET=cosign-ci-zooma-$PROJECT,ZOOMA_KEY=<access key> --allow-unauthenticated
```

`.github/workflows/check.yml` calls `POST /api/run` every 6 hours. A broken page fails the workflow,
which emails the repo's watchers. The endpoint needs no key, but inside a 10 minute cooldown it returns the
latest run instead of starting a new one, so it can't be used to run up cost. Viewing the boards needs the
access key.
