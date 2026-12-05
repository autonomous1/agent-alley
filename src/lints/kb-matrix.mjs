// ARCHITECTURE: the kb-matrix check — one failure mode, reported by lib/model/checks.
// Wiring: check.mjs; src/model/checks.mjs (matrixFindings); modev.config.json's model paths.
// Invariants: a repo without model data skips; the finding is one row defect each.
import { loadModels } from "../model/load.mjs";
import { matrixFindings } from "../model/checks.mjs";

export const id = "kb-matrix";
export const description = "agents/KB-TRACE.md matches the model sources";

export function run(root, config) {
  const model = loadModels(root, config);
  if (!model) return [];
  return matrixFindings(model);
}
