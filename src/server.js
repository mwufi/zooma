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
// In production the service sits behind IAP (a16z Google accounts only), so there is no
// login here. ZOOMA_KEY adds a simple shared-key gate for other deployments.
import { createHash, timingSafeEqual } from "node:crypto";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { loadConfig, normalizeConfig } from "./config.js";
import { baselineKey, runAll } from "./runner.js";
import { createStore, getJson, putJson } from "./storage.js";
import { boardPage, homePage, loginPage, messagePage, pagesPage, runPage, runsPage } from "./views.js";

export function createApp({ config: fileConfig = loadConfig(), store = createStore(), key = process.env.ZOOMA_KEY, cooldownMs = 10 * 60_000, runner = runAll } = {}) {
  const app = new Hono();
  const keyHash = key ? sha(key) : null;
  let running = null; // one run at a time per instance (Cloud Run max-instances=1)

  // Pages edited in the app live in the bucket (config.json) and win over the repo file.
  const currentConfig = async () => {
    const saved = await getJson(store, "config.json");
    return saved ? normalizeConfig(saved) : fileConfig;
  };

  const startRun = (trigger, baseUrl) => {
    running ??= currentConfig().then((config) => runner({ config, store, trigger, baseUrl, log: (l) => console.log(l) }))
      .then((run) => {
        // A structured ERROR line; a Cloud Monitoring log alert turns it into an email.
        if (run.status === "broken") console.error(JSON.stringify({ severity: "ERROR", message: `zooma: ${run.counts.broken} broken page(s) in run ${run.id}`, zoomaRun: run.id }));
        return run;
      })
      .finally(() => {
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

  // Sidebar data for every signed-in page: boards from the config, statuses from the latest run.
  const pageData = async (c, active) => {
    const config = await currentConfig();
    const history = await getJson(store, "runs/index.json", []);
    const latest = history[0] ? await getJson(store, `runs/${history[0].id}/run.json`) : null;
    // Newest result per page, looking back a few runs, so a partial run (one page, another
    // URL) doesn't blank the rest of a board.
    const results = new Map();
    const wanted = config.boards.flatMap((b) => b.flows.map((f) => f.id));
    for (const r of history.slice(0, 10)) {
      if (wanted.every((id) => results.has(id))) break;
      const run = r.id === latest?.id ? latest : await getJson(store, `runs/${r.id}/run.json`);
      for (const f of run?.boards.flatMap((b) => b.flows) ?? []) if (!results.has(f.id)) results.set(f.id, { ...f, runId: run.id });
    }
    const status = new Map([...results].map(([id, f]) => [id, f.status]));
    const side = {
      active,
      app: config.app,
      user: (c.req.header("x-goog-authenticated-user-email") ?? "").replace(/^accounts\.google\.com:/, ""),
      boards: config.boards.map((b) => ({ id: b.id, name: b.name, flows: b.flows.map((f) => ({ id: f.id, status: status.get(f.id) })) })),
    };
    return { config, history, latest, results, side };
  };

  // Everything below needs the key.
  app.use("*", async (c, next) => {
    if (!keyHash) return next();
    const cookie = getCookie(c, "zooma");
    if (cookie && safeEqual(cookie, keyHash)) return next();
    return c.redirect("/login");
  });

  app.get("/", async (c) => {
    const { history, latest, side, config } = await pageData(c, "home");
    return c.html(homePage({ latest, history, busy: Boolean(running), app: config.app, side }));
  });

  app.get("/runs", async (c) => {
    const { history, side } = await pageData(c, "runs");
    return c.html(runsPage({ history, busy: Boolean(running), side }));
  });

  app.get("/boards/:id", async (c) => {
    const { config, latest, results, side } = await pageData(c, `board:${c.req.param("id")}`);
    const board = config.boards.find((b) => b.id === c.req.param("id"));
    if (!board) return c.html(messagePage({ title: "Board not found", text: "It may have been removed.", side }), 404);
    return c.html(boardPage({ board, latest, results, busy: Boolean(running), side }));
  });

  app.get("/runs/:id", async (c) => {
    const id = c.req.param("id");
    if (!/^[\w-]+$/.test(id)) return c.notFound();
    const run = await getJson(store, `runs/${id}/run.json`);
    const { side } = await pageData(c, "runs");
    if (!run) return c.html(messagePage({ title: "Run not found", text: "It may have been cleaned up.", side }), 404);
    const accepted = await getJson(store, `runs/${id}/accepted.json`, []);
    return c.html(runPage({ run, busy: Boolean(running), acceptedKeys: new Set(accepted), side }));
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

  app.get("/pages", async (c) => {
    const { config, side } = await pageData(c, "pages");
    return c.html(pagesPage({ config, error: c.req.query("error"), side }));
  });

  app.post("/pages", async (c) => {
    const form = await c.req.parseBody();
    const config = structuredClone(await currentConfig());
    if (form.remove) {
      for (const b of config.boards) b.flows = b.flows.filter((f) => f.id !== form.remove);
      config.boards = config.boards.filter((b) => b.flows.length);
    } else {
      const name = String(form.name ?? "").trim();
      let path = String(form.path ?? "").trim();
      try {
        if (/^https?:/i.test(path)) path = new URL(path).pathname + new URL(path).search;
      } catch {}
      if (!name || !path.startsWith("/")) return c.redirect("/pages?error=" + encodeURIComponent("Give the page a name and a path like /jobs."));
      const boardName = String(form.board ?? "").trim() || "Other";
      let board = config.boards.find((b) => b.name.toLowerCase() === boardName.toLowerCase());
      if (!board) config.boards.push((board = { id: uniqueId(slug(boardName), new Set(config.boards.map((b) => b.id))), name: boardName, flows: [] }));
      const ids = new Set(config.boards.flatMap((b) => b.flows.map((f) => f.id)));
      const step = { name: "Open", path };
      if (String(form.expectText ?? "").trim()) step.expectText = String(form.expectText).trim();
      board.flows.push({ id: uniqueId(slug(name), ids), name, steps: [step] });
    }
    await putJson(store, "config.json", normalizeConfig(config));
    return c.redirect("/pages");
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

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "page";
function uniqueId(base, taken) {
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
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
