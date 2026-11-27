import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { normalizeConfig } from "../src/config.js";
import { runAll } from "../src/runner.js";
import { createStore, getJson } from "../src/storage.js";
import { fixtureConfig, startFixture } from "./fixture.js";

let fixture, dir, store, config;
before(async () => {
  fixture = await startFixture();
  dir = await mkdtemp(join(tmpdir(), "zooma-"));
  store = createStore({ ZOOMA_DATA_DIR: dir });
  config = normalizeConfig(fixtureConfig(fixture.url));
});
after(async () => {
  await fixture.close();
  await rm(dir, { recursive: true, force: true });
});

const byId = (run) => Object.fromEntries(run.boards.flatMap((b) => b.flows).map((f) => [f.id, f]));

test("first run: catches 404s and soft 404s, records baselines", async () => {
  const run = await runAll({ config, store });
  const f = byId(run);
  assert.equal(run.status, "broken");
  assert.equal(f.home.status, "new");
  assert.equal(f.missing.status, "broken");
  assert.match(f.missing.steps[0].problems[0], /HTTP 404/);
  assert.equal(f.soft.status, "broken");
  assert.match(f.soft.steps[0].problems[0], /Page not found/);
  assert.equal(f.throws.status, "new"); // console errors are shown, not failures
  assert.ok(f.throws.steps[0].consoleErrors.some((e) => e.includes("boom")));
  assert.equal(f.click.steps.length, 2);
  assert.equal(f.click.steps[1].finalUrl, "/next");
  assert.ok(f.missing.steps[0].shot, "broken pages still get a screenshot");
  assert.ok(await getJson(store, "baselines/home/0.json"));
  assert.equal((await getJson(store, "runs/index.json")).length, 1);
});

test("second run: unchanged pages pass, a changed look is flagged with a diff", async () => {
  fixture.state.color = "#ff0000";
  const run = await runAll({ config, store });
  const f = byId(run);
  assert.equal(f.home.status, "passed");
  assert.equal(f.click.status, "passed");
  assert.equal(f.look.status, "changed");
  assert.ok(f.look.steps[0].diffRatio > 0.5);
  assert.ok(f.look.steps[0].diffShot);
  assert.ok(await store.exists(`shots/${f.look.steps[0].diffShot}.png`));
  assert.equal(run.counts.changed, 1);
});

test("onlyFlowIds and baseUrl override", async () => {
  const run = await runAll({ config, store, onlyFlowIds: ["home"], baseUrl: fixture.url + "/" });
  assert.equal(run.flowCount, 1);
  assert.equal(run.status, "passed");
});
