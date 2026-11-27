import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DEFAULT_PATH = fileURLToPath(new URL("../zooma.config.json", import.meta.url));

export function loadConfig(path = process.env.ZOOMA_CONFIG || DEFAULT_PATH) {
  const config = JSON.parse(readFileSync(path, "utf8"));
  return normalizeConfig(config);
}

export function normalizeConfig(config) {
  const ids = new Set();
  for (const board of config.boards) {
    for (const flow of board.flows) {
      if (ids.has(flow.id)) throw new Error(`Duplicate flow id: ${flow.id}`);
      ids.add(flow.id);
      if (!flow.steps?.length) throw new Error(`Flow ${flow.id} has no steps`);
    }
  }
  return {
    viewport: { width: 1440, height: 900 },
    changeThreshold: 0.01,
    ...config,
  };
}

export function allFlows(config) {
  return config.boards.flatMap((board) => board.flows.map((flow) => ({ ...flow, boardId: board.id })));
}
