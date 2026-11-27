// Zooma web app: one small Hono server that shows the boards and runs checks.
//
// Routes
//   GET  /                 latest run, grouped by board, plus history
//   GET  /runs/:id         every step of one run, broken first, with before/after/diff
//   POST /run              run checks now (signed-in UI)
//   POST /runs/:id/accept  accept a changed screenshot as the new baseline
//   POST /api/run          run checks (for cron). No key needed, but rate limited:
//                          inside the cooldown it returns the latest run instead.
//   GET  /shots/:hash.png  screenshots
//
// Viewing needs ZOOMA_KEY when it is set (a cookie after /login).
import { createHash, timingSafeEqual } from "node:crypto";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { loadConfig } from "./config.js";
import { baselineKey, runAll } from "./runner.js";
import { createStore, getJson, putJson } from "./storage.js";
import { homePage, loginPage, messagePage, runPage } from "./views.js";

export function createApp({ config = loadConfig(), store = createStore(), key = process.env.ZOOMA_KEY, cooldownMs = 10 * 60_000, runner = runAll } = {}) {
  const app = new Hono();
  const keyHash = key ? sha(key) : null;
  let running = null; // one run at a time per instance (Cloud Run max-instances=1)

  const startRun = (trigger, baseUrl) => {
    running ??= runner({ config, store, trigger, baseUrl, log: (l) => console.log(l) }).finally(() => {
      running = null;
    });
    return running;
  };

  app.get("/health", (c) => c.text("ok"));

  app.post("/api/run", async (c) => {
    const index = await getJson(store, "runs/index.json", []);
    const last = index[0];
    const fresh = last && Date.now() - new Date(last.finishedAt).getTime() < cooldownMs;
    const run = fresh && !running ? last : await startRun(c.req.query("trigger") || "schedule", c.req.query("base_url") || undefined);
    return c.json({ id: run.id, status: run.status, counts: run.counts, reused: Boolean(fresh && run === last) });
  });

  app.get("/login", (c) => c.html(loginPage({ error: c.req.query("error") })));
  app.post("/login", async (c) => {
    const form = await c.req.parseBody();
    if (!keyHash || !safeEqual(sha(String(form.key ?? "")), keyHash)) return c.redirect("/login?error=1");
    setCookie(c, "zooma", keyHash, { httpOnly: true, secure: c.req.url.startsWith("https"), sameSite: "Lax", path: "/", maxAge: 60 * 60 * 24 * 180 });
    return c.redirect("/");
  });

  // Everything below needs the key.
  app.use("*", async (c, next) => {
    if (!keyHash) return next();
    const cookie = getCookie(c, "zooma");
    if (cookie && safeEqual(cookie, keyHash)) return next();
    return c.redirect("/login");
  });

  app.get("/", async (c) => {
    const history = await getJson(store, "runs/index.json", []);
    const latest = history[0] ? await getJson(store, `runs/${history[0].id}/run.json`) : null;
    return c.html(homePage({ latest, history, busy: Boolean(running), app: config.app }));
  });

  app.get("/runs/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^[\w-]+$/.test(id)) return c.notFound();
    const run = await getJson(store, `runs/${id}/run.json`);
    if (!run) return c.html(messagePage({ title: "Run not found", text: "It may have been cleaned up." }), 404);
    const accepted = await getJson(store, `runs/${id}/accepted.json`, []);
    return c.html(runPage({ run, busy: Boolean(running), acceptedKeys: new Set(accepted) }));
  });

  app.post("/run", async (c) => {
    const run = await startRun("manual");
    return c.redirect(`/runs/${run.id}`);
  });

  app.post("/runs/:id/accept", async (c) => {
    const id = c.req.param("id");
    const form = await c.req.parseBody();
    const run = /^[\w-]+$/.test(id) ? await getJson(store, `runs/${id}/run.json`) : null;
    const flow = run?.boards.flatMap((b) => b.flows).find((f) => f.id === form.flow);
    const step = flow?.steps.find((s) => s.index === Number(form.index));
    if (!step?.shot) return c.html(messagePage({ title: "Nothing to accept", text: "That step has no screenshot." }), 400);
    await putJson(store, baselineKey(flow.id, step.index), { hash: step.shot, runId: id, acceptedAt: new Date().toISOString(), reason: "accepted" });
    const accepted = await getJson(store, `runs/${id}/accepted.json`, []);
    await putJson(store, `runs/${id}/accepted.json`, [...new Set([...accepted, `${flow.id}/${step.index}`])]);
    return c.redirect(`/runs/${id}#${flow.id}`);
  });

  app.get("/shots/:file", async (c) => {
    const m = /^([0-9a-f]{32})\.png$/.exec(c.req.param("file"));
    if (!m) return c.notFound();
    const png = await store.get(`shots/${m[1]}.png`);
    if (!png) return c.notFound();
    return c.body(png, 200, { "content-type": "image/png", "cache-control": "private, max-age=31536000, immutable" });
  });

  return app;
}

const sha = (s) => createHash("sha256").update(s).digest("hex");
function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 8080);
  serve({ fetch: createApp().fetch, port }, () => console.log(`zooma listening on :${port}`));
}
