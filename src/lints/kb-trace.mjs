// ARCHITECTURE: the kb-trace check — one failure mode, reported by lib/model/checks.
// Wiring: check.mjs; src/model/checks.mjs (traceFindings); modev.config.json's model paths.
// Invariants: a repo without model data skips; the finding is one row defect each.
import { loadModels } from "../model/load.mjs";
import { traceFindings } from "../model/checks.mjs";

export const id = "kb-trace";
export const description = "every model row's test/tag/decision trace link resolves";

export function run(root, config) {
  const model = loadModels(root, config);
  if (!model) return [];
  return traceFindings(model);
}
