// ARCHITECTURE: the kb-schema check — one failure mode, reported by lib/model/checks.
// Wiring: check.mjs; src/model/checks.mjs (schemaFindings); modev.config.json's model paths.
// Invariants: a repo without model data skips; the finding is one row defect each.
import { loadModels } from "../model/load.mjs";
import { schemaFindings } from "../model/checks.mjs";

export const id = "kb-schema";
export const description = "the model YAMLs validate against the schema";

export function run(root, config) {
  const model = loadModels(root, config);
  if (!model) return [];
  return schemaFindings(model);
}
