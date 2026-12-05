// ARCHITECTURE: the kb-symbols check — one failure mode, reported by lib/model/checks.
// Wiring: check.mjs; src/model/checks.mjs (symbolFindings); modev.config.json's model paths.
// Invariants: a repo without model data skips; the finding is one row defect each.
import { loadModels } from "../model/load.mjs";
import { symbolFindings } from "../model/checks.mjs";

export const id = "kb-symbols";
export const description = "every model invariant row's symbol and file resolve";

export function run(root, config) {
  const model = loadModels(root, config);
  if (!model) return [];
  return symbolFindings(model);
}
