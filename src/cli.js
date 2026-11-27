// Command line entry: `node src/cli.js run [--base-url URL] [--flows a,b]`.
// Exits 1 when any page is broken, so CI or a cron wrapper can alert.
import { loadConfig } from "./config.js";
import { runAll } from "./runner.js";
import { createStore } from "./storage.js";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args[0] !== "run") {
  console.log("usage: node src/cli.js run [--base-url URL] [--flows id1,id2]");
  process.exit(2);
}

const run = await runAll({
  config: loadConfig(),
  store: createStore(),
  trigger: "cli",
  baseUrl: flag("--base-url"),
  onlyFlowIds: flag("--flows")?.split(","),
  log: (line) => console.log(line),
});
console.log(`run ${run.id}: ${run.status}`, run.counts);
process.exit(run.counts.broken ? 1 : 0);
