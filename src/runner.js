// Runs every flow in the config with a headless browser and records what it saw.
// One run = one pass over all boards. Results go to the store as JSON plus
// content-addressed screenshots (shots/<sha256>.png).
import { createHash, randomBytes } from "node:crypto";
import { chromium } from "playwright";
import { diffPng } from "./diff.js";
import { judgeChange, judgeEnabled } from "./judge.js";
import { getJson, putJson } from "./storage.js";

const NAV_TIMEOUT = 30_000;
const SETTLE_TIMEOUT = 5_000;
const PARALLEL_FLOWS = 3;
const FREEZE_CSS = `*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}`;
const NOT_FOUND_TITLE = /(^|\b)(404|page not found|not found)(\b|$)/i;

export function newRunId(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  return `${stamp}-${randomBytes(2).toString("hex")}`;
}

export async function runAll({ config, store, trigger = "manual", baseUrl, onlyFlowIds, log = () => {} }) {
  const runId = newRunId();
  const startedAt = new Date().toISOString();
  const target = (baseUrl || config.app.baseUrl).replace(/\/$/, "");
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--disable-dev-shm-usage", "--no-sandbox"],
  });

  const jobs = [];
  for (const board of config.boards) {
    for (const flow of board.flows) {
      if (onlyFlowIds && !onlyFlowIds.includes(flow.id)) continue;
      jobs.push({ board, flow });
    }
  }

  const results = new Map();
  try {
    await pool(jobs, PARALLEL_FLOWS, async ({ board, flow }) => {
      let result = await runFlow({ browser, config, store, flow, target, runId });
      // One retry before calling a page broken, so a network blip doesn't page anyone.
      if (result.status === "broken") {
        const retry = await runFlow({ browser, config, store, flow, target, runId });
        if (retry.status !== "broken") result = { ...retry, recovered: result.steps.flatMap((s) => s.problems)[0] ?? "broken" };
      }
      log(`${result.status.padEnd(7)} ${flow.id}`);
      results.set(flow.id, { ...result, boardId: board.id });
    });
  } finally {
    await browser.close();
  }

  const boards = config.boards
    .map((board) => ({
      id: board.id,
      name: board.name,
      flows: board.flows.filter((f) => results.has(f.id)).map((f) => results.get(f.id)),
    }))
    .filter((b) => b.flows.length);

  const steps = boards.flatMap((b) => b.flows.flatMap((f) => f.steps));
  const run = {
    id: runId,
    trigger,
    app: config.app.name,
    baseUrl: target,
    startedAt,
    finishedAt: new Date().toISOString(),
    counts: countStatuses(steps),
    flowCount: results.size,
    boards,
  };
  run.status = run.counts.broken ? "broken" : run.counts.changed ? "changed" : "passed";

  await putJson(store, `runs/${runId}/run.json`, run);
  await addToIndex(store, run);
  return run;
}

async function runFlow({ browser, config, store, flow, target, runId }) {
  const context = await browser.newContext({
    viewport: config.viewport,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    userAgent: undefined,
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const failedRequests = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300));
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err.message || err).slice(0, 300)));
  page.on("response", (res) => {
    if (res.status() >= 400 && res.url().startsWith(target)) {
      failedRequests.push({ url: res.url().slice(target.length) || "/", status: res.status() });
    }
  });

  const steps = [];
  try {
    for (const [index, step] of flow.steps.entries()) {
      consoleErrors.length = 0;
      failedRequests.length = 0;
      steps.push(await runStep({ page, step, index, flow, target, config, store, runId, consoleErrors, failedRequests }));
      if (steps.at(-1).status === "broken") break; // later steps depend on this one
    }
  } finally {
    await context.close();
  }

  return {
    id: flow.id,
    name: flow.name,
    status: worstStatus(steps.map((s) => s.status)),
    steps,
  };
}

async function runStep({ page, step, index, flow, target, config, store, runId, consoleErrors, failedRequests }) {
  const started = Date.now();
  const out = { index, name: step.name, path: step.path ?? null, problems: [] };
  try {
    if (step.path != null) {
      const response = await page.goto(target + step.path, { waitUntil: "load", timeout: NAV_TIMEOUT });
      out.httpStatus = response?.status() ?? null;
      if (out.httpStatus >= 400) out.problems.push(`HTTP ${out.httpStatus}`);
    }
    if (step.click) {
      await clickTarget(page, step.click);
    }
    await page.waitForLoadState("networkidle", { timeout: SETTLE_TIMEOUT }).catch(() => {});
    await page.addStyleTag({ content: FREEZE_CSS }).catch(() => {});
    await page.waitForTimeout(400);

    out.loadMs = Date.now() - started;
    out.finalUrl = page.url().startsWith(target) ? page.url().slice(target.length) || "/" : page.url();
    out.title = (await page.title()).slice(0, 200);
    if (NOT_FOUND_TITLE.test(out.title) && !out.problems.length) out.problems.push(`Page says "${out.title}"`);
    if (step.expectText) {
      const found = await page.getByText(step.expectText, { exact: false }).first().isVisible().catch(() => false);
      if (!found) out.problems.push(`Missing text "${step.expectText}"`);
    }
  } catch (err) {
    out.loadMs = Date.now() - started;
    out.problems.push(shortError(err));
  }

  out.consoleErrors = consoleErrors.slice(0, 10);
  out.failedRequests = dedupeRequests(failedRequests).slice(0, 10);

  // Screenshot even when broken: seeing the error page is the fastest diagnosis.
  try {
    const masks = (step.mask ?? []).map((sel) => page.locator(sel));
    const png = await page.screenshot({ type: "png", fullPage: false, mask: masks, maskColor: "#EBEBE9", timeout: 15_000 });
    out.shot = await saveShot(store, png);
    if (!out.problems.length) {
      Object.assign(out, await compareToBaseline({ store, flowId: flow.id, pageName: flow.name, path: step.path ?? out.finalUrl, index, png, hash: out.shot, runId, threshold: step.changeThreshold ?? config.changeThreshold }));
    }
  } catch (err) {
    out.problems.push(`Screenshot failed: ${shortError(err)}`);
  }

  out.status = out.problems.length ? "broken" : out.status || "passed";
  return out;
}

async function clickTarget(page, target) {
  const locator = /^[.#\[]|^[a-z]+[\[.#:]/i.test(target) ? page.locator(target) : page.getByText(target, { exact: false });
  await locator.first().click({ timeout: 10_000 });
}

export async function compareToBaseline({ store, flowId, pageName = flowId, path = "", index, png, hash, runId, threshold }) {
  const key = baselineKey(flowId, index);
  const baseline = await getJson(store, key);
  if (!baseline) {
    await putJson(store, key, { hash, runId, acceptedAt: new Date().toISOString(), reason: "first run" });
    return { status: "new", baseline: hash, diffRatio: 0 };
  }
  if (baseline.hash === hash) return { status: "passed", baseline: hash, diffRatio: 0 };
  const before = await store.get(`shots/${baseline.hash}.png`);
  if (!before) return { status: "passed", baseline: baseline.hash, diffRatio: 0 };
  const { ratio, png: diff } = diffPng(before, png);
  const changed = ratio > threshold;
  const diffHash = changed ? await saveShot(store, diff) : null;
  let ai = null;
  if (changed && judgeEnabled()) {
    ai = await judgeChange({ pageName, path, before, after: png }).catch((e) => ({ verdict: "error", summary: shortError(e) }));
  }
  return {
    ai,
    status: changed ? "changed" : "passed",
    baseline: baseline.hash,
    diffRatio: Math.round(ratio * 10000) / 10000,
    diffShot: diffHash,
  };
}

export function baselineKey(flowId, index) {
  return `baselines/${flowId}/${index}.json`;
}

async function saveShot(store, png) {
  const hash = createHash("sha256").update(png).digest("hex").slice(0, 32);
  const key = `shots/${hash}.png`;
  if (!(await store.exists(key))) await store.put(key, png, "image/png");
  return hash;
}

async function addToIndex(store, run) {
  const index = await getJson(store, "runs/index.json", []);
  const summary = {
    id: run.id,
    trigger: run.trigger,
    baseUrl: run.baseUrl,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    status: run.status,
    counts: run.counts,
    flowCount: run.flowCount,
  };
  await putJson(store, "runs/index.json", [summary, ...index.filter((r) => r.id !== run.id)].slice(0, 500));
}

const ORDER = ["broken", "changed", "new", "passed"];
export function worstStatus(statuses) {
  return ORDER.find((s) => statuses.includes(s)) ?? "passed";
}

function countStatuses(steps) {
  const counts = { broken: 0, changed: 0, new: 0, passed: 0 };
  for (const s of steps) counts[s.status] = (counts[s.status] ?? 0) + 1;
  return counts;
}

function dedupeRequests(list) {
  const seen = new Set();
  return list.filter((r) => {
    const k = `${r.status} ${r.url}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function shortError(err) {
  return String(err?.message || err).split("\n")[0].slice(0, 200);
}

async function pool(items, size, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  });
  await Promise.all(workers);
}
