// ARCHITECTURE: the exported-symbol coverage ratchet — the baseline allows the
// known gaps; a new uncovered export (or a covered symbol that lost its row) fails.
// Wiring: check.mjs; src/model/coverage.mjs (coverageFindings).
// Invariants: the lint never writes; the baseline is the model developer's.
import { coverageFindings } from "../model/coverage.mjs";

export const id = "kb-coverage";
export const description = "the exported-symbol coverage has not regressed";

export function run(root, config) {
  return coverageFindings(root, config);
}
