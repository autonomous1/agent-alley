// ARCHITECTURE: the entry map must link every layer half/view with its current
// line count; one failure mode: the map is incomplete or mis-budgeted.
// Wiring: check.mjs; src/model/index-checks.mjs.
// Invariants: a repo without an entry map skips; the budgets are line counts.
import { indexFindings } from "../model/index-checks.mjs";

export const id = "kb-index";
export const description = "the entry map links every KB file with its true line budget";

export function run(root, config) {
  return indexFindings(root, config);
}
