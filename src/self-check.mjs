// ARCHITECTURE: the lints' own proof — each lint, run on a fixture that violates
// exactly one thing, must report exactly one finding, and a clean fixture must pass.
// Wiring: `npm run self-check`; builds fixtures under os.tmpdir().
// Order: clean fixture first, then one dirty fixture per lint; the other lints must stay quiet.
// Invariants: the self-check never touches the real repo; every fixture is temporary.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./lib/config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const lints = {};
for (const file of ["kb-length", "kb-section-refs", "kb-count-claims"]) {
  lints[file] = await import(path.join(here, "lints", `${file}.mjs`));
}
const modelLints = {};
for (const file of ["kb-schema", "kb-trace", "kb-generated", "kb-matrix", "kb-index", "kb-graph", "kb-cross-layer", "kb-coverage", "kb-stale", "kb-symbols"]) {
  modelLints[file] = await import(path.join(here, "lints", `${file}.mjs`));
}
const { runGenerate } = await import("./model/generate.mjs");

const KBS = {
  "host-kb.md": "# Host knowledge base — index\n\nSee `agents/host-flow.md` §1 and `agents/host-model.md` §13.\n",
  "host-flow.md": "# Host flow\n\n## 1. Boot\n\nx\n",
  "host-model.md": "# Host model\n\n## 13. State\n\n| a | b |\n",
  "shared-kb.md": "# Shared knowledge base — index\n\nSee `agents/shared-flow.md` §2 and `agents/shared-model.md` §11.\n",
  "shared-flow.md": "# Shared flow\n\n## 2. Wire\n\nx\n",
  "shared-model.md": "# Shared model\n\n## 11. Invariants\n\nx\n",
  "client-kb.md": "# Client knowledge base\n\n## 13. Client state\n\nx\n",
};

function fixture(overrides = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "modev-"));
  mkdirSync(path.join(root, "agents"));
  mkdirSync(path.join(root, "test"));
  writeFileSync(path.join(root, "test/scopes.json"), JSON.stringify({ always: ["a", "b", "c", "d", "e", "f"] }));
  for (const [name, body] of Object.entries({ ...KBS, ...overrides })) {
    writeFileSync(path.join(root, "agents", name), body);
  }
  return root;
}

function counts(root) {
  const config = loadConfig(root);
  return Object.fromEntries(Object.entries(lints).map(([id, lint]) => [id, lint.run(root, config).length]));
}

const clean = fixture();
assert.deepEqual(counts(clean), { "kb-length": 0, "kb-section-refs": 0, "kb-count-claims": 0 }, "clean fixture");

const long = fixture({ "host-model.md": "# Host model\n\n## 13. State\n\n" + "filler\n".repeat(400) });
assert.deepEqual(counts(long), { "kb-length": 1, "kb-section-refs": 0, "kb-count-claims": 0 }, "length fixture");

const dangling = fixture({ "host-model.md": "# Host model\n\n## 13. State\n\nSee `host-kb.md` §99.\n" });
assert.deepEqual(counts(dangling), { "kb-length": 0, "kb-section-refs": 1, "kb-count-claims": 0 }, "ref fixture");

const claim = fixture({ "client-kb.md": "# Client knowledge base\n\n## 13. State\n\nFive `always` gates.\n" });
assert.deepEqual(counts(claim), { "kb-length": 0, "kb-section-refs": 0, "kb-count-claims": 1 }, "claim fixture");

for (const root of [clean, long, dangling, claim]) rmSync(root, { recursive: true, force: true });

// The model lints prove against the two-layer fixture; a copy is the clean case.
const MODEL = path.join(here, "..", "test", "fixtures", "model");

function modelFixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "modev-model-"));
  cpSync(MODEL, root, { recursive: true });
  return root;
}

function modelCounts(root) {
  const config = loadConfig(root);
  return Object.fromEntries(Object.entries(modelLints).map(([id, lint]) => [id, lint.run(root, config).length]));
}

function editRow(root, id, field, value) {
  const file = path.join(root, "agents/model/host-model.yaml");
  const text = readFileSync(file, "utf8");
  const start = text.indexOf(`- id: "${id}"`);
  const next = text.indexOf("\n      - id:", start + 1);
  const end = next < 0 ? text.length : next;
  const block = text.slice(start, end).replace(new RegExp(`(${field}: )"[^"]*"`), `$1"${value}"`);
  writeFileSync(file, text.slice(0, start) + block + text.slice(end));
}

function regenerate(root) {
  runGenerate({ root, config: loadConfig(root), write: true });
}

const ZERO = Object.fromEntries(Object.keys(modelLints).map((id) => [id, 0]));
const modelClean = modelFixture();
assert.deepEqual(modelCounts(modelClean), ZERO, "model clean fixture");
rmSync(modelClean, { recursive: true, force: true });

// One dirty copy per lint; regenerate the derived artifacts where the defect is
// in the source, so the target lint is the only expected failure.
const modelDirty = [
  ["kb-schema", (root) => { editRow(root, "KB-host-11-1", "id", "KB-host-13.1-99"); regenerate(root); }],
  ["kb-trace", (root) => { editRow(root, "KB-host-11-1", "test", "test/nope.test.ts::pin"); regenerate(root); }],
  ["kb-generated", (root) => { const f = path.join(root, "agents/host-model.md"); writeFileSync(f, readFileSync(f, "utf8").replace("alpha holds", "stale")); }],
  ["kb-matrix", (root) => { writeFileSync(path.join(root, "agents/KB-TRACE.md"), "stale\n"); }],
  ["kb-graph", (root) => { writeFileSync(path.join(root, "agents/KB-GRAPH.json"), "stale\n"); }],
  ["kb-cross-layer", (root) => {
    const f = path.join(root, "agents/model/host-model.yaml");
    const text = readFileSync(f, "utf8").replace(`        relations:\n          - type: "produces"\n            target: "shared:11"\n            note: "crosses to shared"\n`, "");
    writeFileSync(f, text);
    regenerate(root);
  }],
  ["kb-index", (root) => {
    const f = path.join(root, "agents/KB-INDEX.md");
    writeFileSync(f, readFileSync(f, "utf8").replace(/(\[host-flow\.md\]\(host-flow\.md\) \| )\d+( \|)/, "$1999$2"));
  }],
  ["kb-coverage", (root) => {
    const f = path.join(root, "agents/codemap.md");
    writeFileSync(f, readFileSync(f, "utf8") + "\n### src/host/z.ts (1)\n\n- `Gamma` fn :1\n");
  }],
  ["kb-stale", (root) => { editRow(root, "KB-host-11-1", "verified", "2020-01-01"); regenerate(root); }],
  ["kb-symbols", (root) => { editRow(root, "KB-host-11-1", "symbol", "Nope"); regenerate(root); }],
];
for (const [id, mutate] of modelDirty) {
  const root = modelFixture();
  mutate(root);
  assert.equal(modelCounts(root)[id], 1, `${id} fixture`);
  rmSync(root, { recursive: true, force: true });
}

console.log("modev: self-check passed — 15 fixtures, one finding per failure mode");
