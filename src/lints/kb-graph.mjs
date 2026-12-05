// ARCHITECTURE: the kb-graph check — one failure mode, reported by lib/model/checks.
// Wiring: check.mjs; src/model/checks.mjs (graphFindings); modev.config.json's model paths.
// Invariants: a repo without model data skips; the finding is one row defect each.
import { loadModels } from "../model/load.mjs";
import { graphFindings } from "../model/checks.mjs";

export const id = "kb-graph";
export const description = "agents/KB-GRAPH.json matches the model sources";

export function run(root, config) {
  const model = loadModels(root, config);
  if (!model) return [];
  return graphFindings(model);
}
