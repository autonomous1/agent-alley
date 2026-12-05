// ARCHITECTURE: the kb-stale check — one failure mode, reported by lib/model/checks.
// Wiring: check.mjs; src/model/checks.mjs (staleFindings); modev.config.json's model paths.
// Invariants: a repo without model data skips; the finding is one row defect each.
import { loadModels } from "../model/load.mjs";
import { staleFindings } from "../model/checks.mjs";

export const id = "kb-stale";
export const description = "every model row's verified date is inside the window";

export function run(root, config) {
  const model = loadModels(root, config);
  if (!model) return [];
  return staleFindings(model);
}
