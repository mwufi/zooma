// Command line entry: `node src/cli.js run [--base-url URL] [--flows a,b]`.
// Exits 1 when any page is broken, so CI or a cron wrapper can alert.
import { loadConfig, normalizeConfig } from "./config.js";
import { runAll } from "./runner.js";
import { createStore, getJson } from "./storage.js";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args[0] !== "run") {
  console.log("usage: node src/cli.js run [--base-url URL] [--flows id1,id2]");
  process.exit(2);
}

const store = createStore();
// Pages edited in the app (config.json in the bucket) win over the repo file, like the server.
const saved = await getJson(store, "config.json");
const run = await runAll({
  config: saved ? normalizeConfig(saved) : loadConfig(),
  store,
  trigger: "cli",
  baseUrl: flag("--base-url"),
  onlyFlowIds: flag("--flows")?.split(","),
  log: (line) => console.log(line),
});
console.log(`run ${run.id}: ${run.status}`, run.counts);
// Structured ERROR line; the Cloud Monitoring log alert turns it into an email.
if (run.counts.broken) console.error(JSON.stringify({ severity: "ERROR", message: `zooma: ${run.counts.broken} broken page(s) in run ${run.id}`, zoomaRun: run.id }));
process.exit(run.counts.broken ? 1 : 0);
