// ARCHITECTURE: the kb-cross-layer check — one failure mode, reported by lib/model/checks.
// Wiring: check.mjs; src/model/checks.mjs (crossLayerFindings); modev.config.json's model paths.
// Invariants: a repo without model data skips; the finding is one row defect each.
import { loadModels } from "../model/load.mjs";
import { crossLayerFindings } from "../model/checks.mjs";

export const id = "kb-cross-layer";
export const description = "every X row names a cross-layer relation";

export function run(root, config) {
  const model = loadModels(root, config);
  if (!model) return [];
  return crossLayerFindings(model);
}
