// ARCHITECTURE: the kb-generated check — one failure mode, reported by lib/model/checks.
// Wiring: check.mjs; src/model/checks.mjs (generatedFindings); modev.config.json's model paths.
// Invariants: a repo without model data skips; the finding is one row defect each.
import { loadModels } from "../model/load.mjs";
import { generatedFindings } from "../model/checks.mjs";

export const id = "kb-generated";
export const description = "the generated model tables match their YAML sources";

export function run(root, config) {
  const model = loadModels(root, config);
  if (!model) return [];
  return generatedFindings(model);
}
