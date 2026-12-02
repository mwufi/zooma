// Server-rendered HTML. One small stylesheet, no build step, no client framework.
// Design rules (from the Paper mocks): white page, borderless cards, status shown
// by a coloured dot-free chip and a soft glow on cards that need attention.

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const STATUS_LABEL = { broken: "Broken", changed: "Changed", new: "New", passed: "Passed", running: "Running" };

const CSS = `
:root{--ink:#17181A;--muted:#6B6C70;--faint:#A3A4A8;--fill:#F4F4F2;--accent:#FF6A3D;--red:#E5484D;--green:#2E9E6A;--bg:#FFFFFF}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 "Inter",system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
.wrap{max-width:1180px;margin:0 auto;padding:40px 32px 96px}
header.top{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:40px}
.brand{font:700 20px/1 "Plus Jakarta Sans",system-ui,sans-serif;letter-spacing:-.02em}
.brand span{color:var(--accent)}
h1{font:700 34px/1.15 "Plus Jakarta Sans",system-ui,sans-serif;letter-spacing:-.025em;margin:0 0 8px}
h2{font:650 19px/1.3 "Plus Jakarta Sans",system-ui,sans-serif;letter-spacing:-.01em;margin:48px 0 16px}
.sub{color:var(--muted);margin:0}
.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.btn{appearance:none;border:0;border-radius:999px;padding:10px 18px;font-family:inherit;font-weight:600;font-size:14px;line-height:1;cursor:pointer;background:var(--fill);color:var(--ink)}
.btn.primary{background:var(--ink);color:#fff}
.btn:disabled{opacity:.5;cursor:default}
.chip{display:inline-block;border-radius:999px;padding:3px 10px;font-size:12.5px;font-weight:600;background:var(--fill);color:var(--muted);white-space:nowrap}
.chip.broken{background:#FDECEC;color:var(--red)}
.chip.changed{background:#FFF0EA;color:#D8501F}
.chip.new{background:#EEF3FF;color:#3B5BDB}
.chip.passed{background:#EAF6EF;color:var(--green)}
.stats{display:flex;gap:40px;margin:28px 0 0}
.stat b{display:block;font:700 30px/1 "Plus Jakarta Sans",system-ui,sans-serif;letter-spacing:-.02em}
.stat span{color:var(--muted);font-size:13px}
.stat.broken b{color:var(--red)} .stat.changed b{color:#D8501F}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:28px 24px}
.card{display:block;border-radius:16px;transition:transform .15s}
.card:hover{transform:translateY(-2px)}
.thumb{aspect-ratio:16/10;border-radius:14px;background:var(--fill) center top/cover no-repeat;box-shadow:0 1px 2px rgba(23,24,26,.06),0 8px 24px rgba(23,24,26,.06)}
.card.changed .thumb{box-shadow:0 18px 50px rgba(255,106,61,.32)}
.card.broken .thumb{box-shadow:0 18px 50px rgba(229,72,77,.30)}
.card .meta{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 4px 0}
.card .name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.card .why{color:var(--muted);font-size:13px;padding:2px 4px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.list{display:flex;flex-direction:column}
.list a{display:grid;grid-template-columns:150px 1fr auto;gap:16px;align-items:center;padding:12px 14px;border-radius:12px}
.list a:hover{background:var(--fill)}
.list .when{color:var(--muted);font-size:13.5px}
.step{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:28px;margin:0 0 40px}
.step .shot img{width:100%;border-radius:14px;display:block;box-shadow:0 1px 2px rgba(23,24,26,.06),0 8px 24px rgba(23,24,26,.08)}
.step.changed .shot img{box-shadow:0 18px 50px rgba(255,106,61,.28)}
.step.broken .shot img{box-shadow:0 18px 50px rgba(229,72,77,.26)}
.facts{font-size:14px}
.facts h3{font:650 17px/1.3 "Plus Jakarta Sans",system-ui,sans-serif;margin:0 0 6px}
.facts .path{color:var(--muted);word-break:break-all;margin-bottom:14px}
.facts dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:14px 0}
.facts dt{color:var(--muted)} .facts dd{margin:0}
.problem{background:#FDECEC;color:#B42318;border-radius:10px;padding:8px 12px;margin:6px 0;font-size:13.5px}
.note{background:var(--fill);border-radius:10px;padding:8px 12px;margin:6px 0;font-size:13px;color:var(--muted);word-break:break-word}
.tabs{display:inline-flex;background:var(--fill);border-radius:999px;padding:3px;margin-bottom:12px}
.tabs button{border:0;background:none;border-radius:999px;padding:6px 14px;font-family:inherit;font-weight:600;font-size:13px;line-height:1;color:var(--muted);cursor:pointer}
.tabs button.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(23,24,26,.12)}
.empty{padding:64px 0;text-align:center;color:var(--muted)}
.banner{border-radius:14px;padding:14px 18px;margin:0 0 28px;background:var(--fill)}
.banner.broken{background:#FDECEC;color:#B42318}
form.inline{display:inline}
.addform{display:grid;grid-template-columns:repeat(4,minmax(0,1fr)) auto;gap:10px;margin:28px 0 8px}
.addform input.key{width:100%}
.pagerow{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:10px 14px;border-radius:12px}
.pagerow:hover{background:var(--fill)}
.btn.small{padding:7px 12px;font-size:13px}
@media (max-width:760px){.addform{grid-template-columns:1fr}}
.shell{display:grid;grid-template-columns:248px minmax(0,1fr);min-height:100vh}
.side{position:sticky;top:0;height:100vh;overflow:auto;padding:40px 16px 24px;display:flex;flex-direction:column;gap:4px}
.side .brand{padding:9px 12px 31px;display:block}
.side a.item{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 12px;border-radius:12px;color:var(--muted);font-weight:500}
.side a.item:hover{background:var(--fill);color:var(--ink)}
.side a.item.on{background:var(--fill);color:var(--ink);font-weight:600}
.side .label{font-size:13px;font-weight:600;color:var(--faint);padding:22px 12px 6px;letter-spacing:.02em}
.side .n{font-size:13px;font-weight:600;color:var(--faint)}
.side .n.changed{color:#D8501F} .side .n.broken{color:var(--red)}
.side .foot{margin-top:auto;padding:20px 12px 0;font-size:13px;color:var(--faint);line-height:1.45;word-break:break-word}
.shell .wrap{margin:0;max-width:1180px}
.shell header.top .brand{visibility:hidden}
@media (max-width:900px){.shell{grid-template-columns:1fr}.side{position:static;height:auto;flex-direction:row;flex-wrap:wrap;padding:12px 16px}.side .label,.side .foot{display:none}.side .brand{padding:9px 12px 9px 0}.shell header.top .brand{display:none}}
input.key{border:0;background:var(--fill);border-radius:12px;padding:12px 14px;font:inherit;width:280px}
@media (max-width:760px){.wrap{padding:24px 16px 64px}.step{grid-template-columns:1fr}.list a{grid-template-columns:1fr auto}.list .when{display:none}.stats{gap:24px}}
`;

// Sidebar: overview, runs, pages, then one row per board with how many pages need a look.
function sidebar(side) {
  const item = (href, label, key, extra = "") => `<a class="item${side.active === key ? " on" : ""}" href="${href}"><span>${esc(label)}</span>${extra}</a>`;
  const count = (b) => {
    const bad = b.flows.filter((f) => f.status === "broken").length;
    const changed = b.flows.filter((f) => f.status === "changed").length;
    if (bad) return `<span class="n broken">${bad} broken</span>`;
    if (changed) return `<span class="n changed">${changed}</span>`;
    return `<span class="n">${b.flows.length}</span>`;
  };
  return `<aside class="side"><a class="brand" href="/">zooma<span>.</span></a>
${item("/", "Overview", "home")}${item("/runs", "Runs", "runs")}${item("/pages", "Pages", "pages")}
${side.boards.length ? `<div class="label">Boards</div>${side.boards.map((b) => item(`/boards/${esc(b.id)}`, b.name, `board:${b.id}`, count(b))).join("")}` : ""}
<div class="foot">${esc(side.app?.name ?? "")}<br>${esc(side.app?.baseUrl ?? "")}${side.user ? `<br><br>${esc(side.user)}` : ""}</div></aside>`;
}

export function layout({ title, body, nav = "", side }) {
  const main = `<div class="wrap">
<header class="top"><a class="brand" href="/">zooma<span>.</span></a><div class="row">${nav}</div></header>
${body}
</div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Zooma</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Plus+Jakarta+Sans:wght@600;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>${side ? `<div class="shell">${sidebar(side)}<main>${main}</main></div>` : main}
<script>
document.addEventListener("click",(e)=>{const b=e.target.closest("[data-view]");if(!b)return;const step=b.closest(".step");step.querySelectorAll("[data-view]").forEach(x=>x.classList.toggle("on",x===b));step.querySelector("img").src=b.dataset.src;});
document.addEventListener("submit",(e)=>{const b=e.target.querySelector("button[data-busy]");if(b){b.disabled=true;b.textContent=b.dataset.busy;}});
</script></body></html>`;
}

export const chip = (status, text) => `<span class="chip ${esc(status)}">${esc(text ?? STATUS_LABEL[status] ?? status)}</span>`;
const shotUrl = (hash) => (hash ? `/shots/${hash}.png` : "");

export function ago(iso, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

function summaryLine(counts) {
  const parts = [];
  if (counts.broken) parts.push(`${counts.broken} broken`);
  if (counts.changed) parts.push(`${counts.changed} changed`);
  if (counts.new) parts.push(`${counts.new} new`);
  parts.push(`${counts.passed} passed`);
  return parts.join(" · ");
}

function runButton({ busy, label = "Run checks now" }) {
  return `<form class="inline" method="post" action="/run"><button class="btn primary" data-busy="Running… about a minute" ${busy ? "disabled" : ""}>${busy ? "Running…" : esc(label)}</button></form>`;
}

// Why a step needs attention, in a few words.
function why(step, flow) {
  if (flow?.recovered && step.status !== "broken") return `Flaky: passed on retry (${flow.recovered})`;
  if (step.status === "broken") return step.problems[0] ?? "Broken";
  if (step.status === "changed") return step.ai?.summary || `${pct(step.diffRatio)} of pixels changed`;
  if (step.status === "new") return "First screenshot, now the baseline";
  return step.loadMs != null ? `${(step.loadMs / 1000).toFixed(1)} s` : "";
}
const pct = (r) => `${(Math.max(r ?? 0, 0.0001) * 100).toFixed(r >= 0.1 ? 0 : 1)}%`;

function flowCard(run, flow, inRun = false) {
  const step = flow.steps.find((s) => s.status === flow.status) ?? flow.steps.at(-1);
  const label = flow.status === "changed" ? pct(step.diffRatio) : undefined;
  const href = inRun ? shotUrl(step?.shot) : `/runs/${run.id}#${esc(flow.id)}`;
  return `<a class="card ${flow.status}" href="${href}"${inRun ? ` id="${esc(flow.id)}"` : ""}>
<div class="thumb" style="background-image:url('${shotUrl(step?.shot)}')"></div>
<div class="meta"><span class="name">${esc(flow.name)}</span>${chip(flow.status, label)}</div>
<div class="why">${esc(why(step, flow))}</div></a>`;
}

export function homePage({ latest, history, busy, app, side }) {
  if (!latest) {
    return layout({
      side,
      title: "Home",
      body: `<h1>${esc(app.name)}</h1><p class="sub">${esc(app.baseUrl)}</p>
<div class="empty"><p>No runs yet. The first run takes a screenshot of every page and keeps it as the baseline.</p>${runButton({ busy, label: "Run the first check" })}</div>`,
    });
  }
  const c = latest.counts;
  const attention = latest.boards.flatMap((b) => b.flows).filter((f) => f.status === "broken" || f.status === "changed");
  const banner = c.broken
    ? `<div class="banner broken"><b>${c.broken} ${c.broken === 1 ? "page is" : "pages are"} broken.</b> Open a card to see the error and screenshot.</div>`
    : "";
  return layout({
    side,
    title: "Home",
    nav: runButton({ busy }),
    body: `${banner}<h1>${esc(app.name)}</h1>
<p class="sub">${esc(latest.baseUrl)} · last checked ${ago(latest.finishedAt)} · <a href="/runs/${latest.id}"><u>run details</u></a></p>
<div class="stats">
<div class="stat broken"><b>${c.broken}</b><span>Broken</span></div>
<div class="stat changed"><b>${c.changed}</b><span>Changed</span></div>
<div class="stat"><b>${c.passed + c.new}</b><span>Fine</span></div>
<div class="stat"><b>${latest.flowCount}</b><span>Pages checked</span></div>
</div>
${attention.length ? `<h2>Needs a look</h2><div class="grid">${attention.map((f) => flowCard(latest, f)).join("")}</div>` : `<h2>Nothing needs a look</h2><p class="sub">Every page loaded and matches its baseline. Open a board on the left to see the screenshots.</p>`}
<h2>Recent runs</h2>${historyList(history.slice(0, 5))}<p><a class="btn small" href="/runs">All runs</a></p>`,
  });
}

export function historyList(history) {
  if (!history.length) return `<p class="sub">No runs yet.</p>`;
  return `<div class="list">${history
    .slice(0, 100)
    .map(
      (r) => `<a href="/runs/${esc(r.id)}"><span class="when">${esc(new Date(r.startedAt).toISOString().slice(0, 16).replace("T", " "))} UTC</span>
<span>${esc(summaryLine(r.counts))}<span class="sub"> · ${esc(r.trigger)}${r.baseUrl ? " · " + esc(r.baseUrl) : ""}</span></span>${chip(r.status)}</a>`,
    )
    .join("")}</div>`;
}

function stepBlock(run, flow, step, accepted) {
  const views = [];
  if (step.shot) views.push(["After", step.shot]);
  if (step.status === "changed" && step.baseline) views.push(["Before", step.baseline]);
  if (step.diffShot) views.push(["Diff", step.diffShot]);
  const tabs =
    views.length > 1
      ? `<div class="tabs">${views.map(([l, h], i) => `<button type="button" class="${i === 0 ? "on" : ""}" data-view data-src="${shotUrl(h)}">${l}</button>`).join("")}</div>`
      : "";
  const problems = step.problems.map((p) => `<div class="problem">${esc(p)}</div>`).join("");
  const notes = [
    ...step.consoleErrors.slice(0, 3).map((e) => `Console: ${e}`),
    ...step.failedRequests.slice(0, 3).map((r) => `Request ${r.status}: ${r.url}`),
  ]
    .map((n) => `<div class="note">${esc(n)}</div>`)
    .join("");
  const AI = { looks_fine: "Claude: looks fine", needs_a_look: "Claude: worth a look", looks_broken: "Claude: looks broken" };
  const ai = step.ai && step.ai.verdict !== "error" ? `<div class="note"><b>${esc(AI[step.ai.verdict] ?? "Claude")}.</b> ${esc(step.ai.summary)}</div>` : "";
  const canAccept = step.status === "changed" && !accepted;
  return `<div class="step ${step.status}" id="${esc(flow.id)}${step.index ? "-" + step.index : ""}">
<div class="shot">${tabs}${step.shot ? `<img loading="lazy" src="${shotUrl(step.shot)}" alt="">` : `<div class="thumb"></div>`}</div>
<div class="facts"><div class="row" style="justify-content:space-between"><h3>${esc(flow.name)}${flow.steps.length > 1 ? ` · ${esc(step.name)}` : ""}</h3>${chip(step.status, step.status === "changed" ? pct(step.diffRatio) : undefined)}</div>
<div class="path">${esc(step.finalUrl ?? step.path ?? "")}</div>
${problems}${ai}
<dl>${step.httpStatus != null ? `<dt>HTTP</dt><dd>${step.httpStatus}</dd>` : ""}<dt>Load</dt><dd>${step.loadMs != null ? (step.loadMs / 1000).toFixed(1) + " s" : "–"}</dd><dt>Title</dt><dd>${esc(step.title || "–")}</dd></dl>
${notes}
${canAccept ? `<form method="post" action="/runs/${run.id}/accept"><input type="hidden" name="flow" value="${esc(flow.id)}"><input type="hidden" name="index" value="${step.index}"><button class="btn" data-busy="Saving…">Looks right, use as baseline</button></form>` : ""}
${accepted ? `<p class="sub">Accepted as the new baseline.</p>` : ""}
</div></div>`;
}

export function runPage({ run, busy, acceptedKeys, side }) {
  const order = { broken: 0, changed: 1, new: 2, passed: 3 };
  const flows = run.boards.flatMap((b) => b.flows).sort((a, b) => order[a.status] - order[b.status]);
  // Steps that need a look get full detail; passing pages collapse into a grid.
  const loud = flows.filter((f) => f.status === "broken" || f.status === "changed" || acceptedKeys.size && f.steps.some((s) => acceptedKeys.has(`${f.id}/${s.index}`)));
  const quiet = flows.filter((f) => !loud.includes(f));
  const body =
    loud.map((f) => f.steps.map((s) => stepBlock(run, f, s, acceptedKeys.has(`${f.id}/${s.index}`))).join("")).join("") +
    (quiet.length ? `<h2>${loud.length ? "Everything else" : "All pages"} · ${quiet.length}</h2><div class="grid">${quiet.map((f) => flowCard(run, f, true)).join("")}</div>` : "");
  return layout({
    side,
    title: `Run ${run.id}`,
    nav: runButton({ busy }),
    body: `<h1>${esc(summaryLine(run.counts))}</h1>
<p class="sub">${esc(run.baseUrl)} · ${esc(new Date(run.startedAt).toISOString().slice(0, 16).replace("T", " "))} UTC · ${esc(run.trigger)} · took ${Math.round((new Date(run.finishedAt) - new Date(run.startedAt)) / 1000)} s</p>
<div style="height:36px"></div>${body}`,
  });
}

export function loginPage({ error }) {
  return layout({
    title: "Sign in",
    body: `<h1>Zooma</h1><p class="sub">Enter the access key to see the boards.</p>
<form method="post" action="/login" class="row" style="margin-top:28px"><input class="key" type="password" name="key" placeholder="Access key" autofocus><button class="btn primary">Continue</button></form>
${error ? `<p class="problem" style="display:inline-block;margin-top:16px">That key didn't match.</p>` : ""}`,
  });
}

export function messagePage({ title, text, side }) {
  return layout({ side, title, body: `<h1>${esc(title)}</h1><p class="sub">${esc(text)}</p><p style="margin-top:24px"><a class="btn" href="/">Back</a></p>` });
}

export function pagesPage({ config, error, side }) {
  const boards = config.boards
    .map(
      (b) => `<h2>${esc(b.name)}</h2><div class="list">${b.flows
        .map(
          (f) => `<div class="pagerow"><span><b>${esc(f.name)}</b> <span class="sub">${esc(f.steps.map((s) => s.path ?? `click “${s.click}”`).join(" → "))}</span></span>
<form method="post" action="/pages" class="inline"><input type="hidden" name="remove" value="${esc(f.id)}"><button class="btn small" data-busy="Removing…">Remove</button></form></div>`,
        )
        .join("")}</div>`,
    )
    .join("");
  return layout({
    side,
    title: "Pages",
    nav: "",
    body: `<h1>Pages to watch</h1><p class="sub">Zooma opens each one on ${esc(config.app.baseUrl)}, checks it loads, and compares the screenshot to the last accepted one.</p>
<form method="post" action="/pages" class="addform">
<input class="key" name="name" placeholder="Name, e.g. Pricing" required>
<input class="key" name="path" placeholder="Path or URL, e.g. /pricing" required>
<input class="key" name="board" placeholder="Board (optional)" list="boards">
<input class="key" name="expectText" placeholder="Text that must show (optional)">
<datalist id="boards">${config.boards.map((b) => `<option value="${esc(b.name)}">`).join("")}</datalist>
<button class="btn primary" data-busy="Adding…">Add page</button></form>
${error ? `<p class="problem" style="display:inline-block">${esc(error)}</p>` : ""}
${boards}`,
  });
}

export function boardPage({ board, latest, results, busy, side }) {
  const flows = board.flows.map((f) => ({ cfg: f, res: results.get(f.id) }));
  const order = { broken: 0, changed: 1, new: 2, passed: 3 };
  const checked = flows.filter((f) => f.res).sort((a, b) => order[a.res.status] - order[b.res.status]);
  const unchecked = flows.filter((f) => !f.res);
  const bad = checked.filter((f) => f.res.status === "broken").length;
  const changed = checked.filter((f) => f.res.status === "changed").length;
  const line = [bad && `${bad} broken`, changed && `${changed} changed`, `${checked.length - bad - changed} fine`].filter(Boolean).join(" · ");
  return layout({
    side,
    title: board.name,
    nav: runButton({ busy }),
    body: `<h1>${esc(board.name)}</h1><p class="sub">${esc(line)}${latest ? ` · last checked ${ago(latest.finishedAt)}` : ""}</p>
<div style="height:36px"></div><div class="grid">${checked.map((f) => flowCard({ id: f.res.runId }, f.res)).join("")}
${unchecked.map((f) => `<div class="card"><div class="thumb"></div><div class="meta"><span class="name">${esc(f.cfg.name)}</span>${chip("new", "Not checked yet")}</div><div class="why">${esc(f.cfg.steps[0]?.path ?? "")}</div></div>`).join("")}</div>`,
  });
}

export function runsPage({ history, busy, side }) {
  return layout({ side, title: "Runs", nav: runButton({ busy }), body: `<h1>Runs</h1><p class="sub">Every check, newest first.</p><div style="height:28px"></div>${historyList(history)}` });
}
