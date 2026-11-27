import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { normalizeConfig } from "../src/config.js";
import { runAll } from "../src/runner.js";
import { createApp } from "../src/server.js";
import { createStore, getJson } from "../src/storage.js";
import { fixtureConfig, startFixture } from "./fixture.js";

let fixture, dir, store, config;
before(async () => {
  fixture = await startFixture();
  dir = await mkdtemp(join(tmpdir(), "zooma-srv-"));
  store = createStore({ ZOOMA_DATA_DIR: dir });
  config = normalizeConfig(fixtureConfig(fixture.url));
});
after(async () => {
  await fixture.close();
  await rm(dir, { recursive: true, force: true });
});

test("key gate, run via api with cooldown, pages render, accept baseline", async () => {
  let calls = 0;
  const runner = (opts) => (calls++, runAll(opts));
  const app = createApp({ config, store, key: "secret", runner });

  assert.equal((await app.request("/")).headers.get("location"), "/login");
  const bad = await app.request("/login", { method: "POST", body: new URLSearchParams({ key: "nope" }) });
  assert.match(bad.headers.get("location"), /error/);
  const ok = await app.request("/login", { method: "POST", body: new URLSearchParams({ key: "secret" }) });
  const cookie = ok.headers.get("set-cookie").split(";")[0];
  const get = (p) => app.request(p, { headers: { cookie } });

  assert.match(await (await get("/")).text(), /No runs yet/);

  const first = await (await app.request("/api/run", { method: "POST" })).json();
  assert.equal(first.status, "broken");
  const again = await (await app.request("/api/run", { method: "POST" })).json();
  assert.equal(again.reused, true, "inside the cooldown the latest run is returned");
  assert.equal(calls, 1);

  fixture.state.color = "#00ff00";
  const manual = await app.request("/run", { method: "POST", headers: { cookie } });
  const runPath = manual.headers.get("location");
  assert.match(runPath, /^\/runs\//);
  const html = await (await get(runPath)).text();
  assert.match(html, /HTTP 404/);
  assert.match(html, /use as baseline/);
  assert.match(await (await get("/")).text(), /Needs a look/);

  const runId = runPath.split("/")[2];
  const run = await getJson(store, `runs/${runId}/run.json`);
  const look = run.boards[0].flows.find((f) => f.id === "look");
  assert.equal(look.status, "changed");
  await app.request(`/runs/${runId}/accept`, { method: "POST", headers: { cookie }, body: new URLSearchParams({ flow: "look", index: "0" }) });
  assert.equal((await getJson(store, "baselines/look/0.json")).hash, look.steps[0].shot);
  assert.doesNotMatch(await (await get(runPath)).text(), /use as baseline/);

  const shot = await get(`/shots/${look.steps[0].shot}.png`);
  assert.equal(shot.headers.get("content-type"), "image/png");
  assert.equal((await app.request(`/shots/${look.steps[0].shot}.png`)).status, 302, "shots need the key too");
});

test("pages can be added and removed in the app", async () => {
  const app = createApp({ config, store, key: undefined, runner: async () => ({ id: "x", status: "passed", counts: {} }) });
  const post = (fields) => app.request("/pages", { method: "POST", body: new URLSearchParams(fields) });
  await post({ name: "Pricing page", path: "https://example.com/pricing?x=1", board: "Money" });
  await post({ name: "Pricing page", path: "/pricing2", board: "money" });
  let saved = await getJson(store, "config.json");
  const money = saved.boards.find((b) => b.name === "Money");
  assert.deepEqual(money.flows.map((f) => [f.id, f.steps[0].path]), [["pricing-page", "/pricing?x=1"], ["pricing-page-2", "/pricing2"]]);
  assert.match((await post({ name: "", path: "nope" })).headers.get("location"), /error/);
  await post({ remove: "pricing-page" });
  await post({ remove: "pricing-page-2" });
  saved = await getJson(store, "config.json");
  assert.equal(saved.boards.find((b) => b.name === "Money"), undefined);
  assert.match(await (await app.request("/pages")).text(), /Pages to watch/);
});
