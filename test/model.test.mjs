// ARCHITECTURE: the K2–K5 model contract — the schema, the trace links, the
// generated tables/matrix/graph, the index, the cross-layer X coverage, the
// ratchet, the stale window and the symbol resolution, plus the model CLI.
// Wiring: node --test; the fixture is test/fixtures/model (two layers).
// Invariants: the clean fixture passes every check; a clone/copy isolates one defect.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/lib/config.mjs";
import { loadModels } from "../src/model/load.mjs";
import { runGenerate } from "../src/model/generate.mjs";
import {
  schemaFindings,
  traceFindings,
  generatedFindings,
  matrixFindings,
  graphFindings,
  crossLayerFindings,
  staleFindings,
  symbolFindings,
} from "../src/model/checks.mjs";
import { coverageFindings } from "../src/model/coverage.mjs";
import { indexFindings } from "../src/model/index-checks.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, "fixtures", "model");
const CLI = path.join(HERE, "..", "src", "cli.mjs");
const CACHE = path.join(os.tmpdir(), "modev-model-cache");
const config = loadConfig(FIXTURE, {});
const model = loadModels(FIXTURE, config);

function copyFixture() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "modev-model-"));
  cpSync(FIXTURE, tmp, { recursive: true });
  return tmp;
}

function mutateRow(m, id, field, value) {
  for (const doc of m.docs) for (const section of doc.doc.sections) for (const row of section.rows) {
    if (row.id === id) row[field] = value;
  }
}

function cli(args) {
  return spawnSync(process.execPath, [CLI, ...args, "--root", FIXTURE], {
    encoding: "utf8",
    env: { ...process.env, MODEV_CACHE: CACHE },
  });
}

test("the_model_fixture_passes_every_check", () => {
  assert.ok(model);
  assert.deepEqual(schemaFindings(model), []);
  assert.deepEqual(traceFindings(model), []);
  assert.deepEqual(generatedFindings(model), []);
  assert.deepEqual(matrixFindings(model), []);
  assert.deepEqual(graphFindings(model), []);
  assert.deepEqual(crossLayerFindings(model), []);
  assert.deepEqual(staleFindings(model), []);
  assert.deepEqual(symbolFindings(model), []);
  assert.deepEqual(indexFindings(FIXTURE, config), []);
  assert.deepEqual(coverageFindings(FIXTURE, config), []);
  assert.deepEqual(runGenerate({ root: FIXTURE, config }), []);
});

test("a_section_mismatched_id_is_one_schema_finding", () => {
  const m = structuredClone(model);
  mutateRow(m, "KB-host-11-1", "id", "KB-host-13.1-99");
  const findings = schemaFindings(m);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /does not name §11/);
});

test("a_missing_test_file_is_one_trace_finding", () => {
  const m = structuredClone(model);
  mutateRow(m, "KB-host-11-1", "test", "test/nope.test.ts::pin");
  const findings = traceFindings(m);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /test\/nope\.test\.ts does not exist/);
});

test("a_stale_generated_table_is_one_finding", () => {
  const tmp = copyFixture();
  try {
    const file = path.join(tmp, "agents/host-model.md");
    writeFileSync(file, readFileSync(file, "utf8").replace("alpha holds", "stale"));
    const findings = generatedFindings(loadModels(tmp, loadConfig(tmp, {})));
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /stale/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("a_stale_matrix_or_graph_is_one_finding", () => {
  const tmp = copyFixture();
  try {
    writeFileSync(path.join(tmp, "agents/KB-TRACE.md"), "stale\n");
    assert.equal(matrixFindings(loadModels(tmp, loadConfig(tmp, {}))).length, 1);
    writeFileSync(path.join(tmp, "agents/KB-GRAPH.json"), "stale\n");
    assert.equal(graphFindings(loadModels(tmp, loadConfig(tmp, {}))).length, 1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("an_uncovered_x_row_is_one_cross_layer_finding", () => {
  const m = structuredClone(model);
  for (const doc of m.docs) for (const section of doc.doc.sections) for (const row of section.rows) {
    if (row.id === "KB-host-13.1-1") delete row.relations;
  }
  const findings = crossLayerFindings(m);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /KB-host-13\.1-1/);
});

test("a_wrong_index_budget_is_one_finding", () => {
  const tmp = copyFixture();
  try {
    const file = path.join(tmp, "agents/KB-INDEX.md");
    const text = readFileSync(file, "utf8").replace(/(\[host-flow\.md\]\(host-flow\.md\) \| )\d+( \|)/, "$1999$2");
    writeFileSync(file, text);
    const findings = indexFindings(tmp, loadConfig(tmp, {}));
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /budget 999/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("a_new_uncovered_export_is_one_coverage_finding", () => {
  const tmp = copyFixture();
  try {
    const file = path.join(tmp, "agents/codemap.md");
    writeFileSync(file, readFileSync(file, "utf8") + "\n### src/host/z.ts (1)\n\n- `Gamma` fn :1\n");
    const findings = coverageFindings(tmp, loadConfig(tmp, {}));
    assert.equal(findings.length, 1);
    assert.match(findings[0].message, /Gamma|outside the baseline/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("a_stale_row_and_an_unresolved_symbol_are_one_finding_each", () => {
  const tmp = copyFixture();
  try {
    const file = path.join(tmp, "agents/model/host-model.yaml");
    const text = readFileSync(file, "utf8")
      .replace('verified: "2026-12-05 @ a5d6c6b"', 'verified: "2020-01-01"')
      .replace('symbol: "Alpha"', 'symbol: "Nope"');
    writeFileSync(file, text);
    const m = loadModels(tmp, loadConfig(tmp, {}));
    assert.equal(staleFindings(m).length, 1);
    assert.equal(symbolFindings(m).length, 1);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("the_model_cli_answers_and_an_unknown_id_exits_1", () => {
  const trace = cli(["trace", "KB-host-11-1"]);
  assert.equal(trace.status, 0, trace.stderr);
  assert.match(trace.stdout, /Alpha/);
  assert.equal(cli(["trace", "KB-nope"]).status, 1);

  const relation = cli(["query", "relation", "KB-host-13.1-1"]);
  assert.equal(relation.status, 0, relation.stderr);
  assert.match(relation.stdout, /produces/);
  assert.match(relation.stdout, /shared:11/);

  const summary = cli(["query", "summary", "host", "13"]);
  assert.equal(summary.status, 0, summary.stderr);
  assert.match(summary.stdout, /host §13/);

  const coverage = cli(["coverage"]);
  assert.equal(coverage.status, 0, coverage.stderr);
  assert.match(coverage.stdout, /KB health/);

  const generate = cli(["generate"]);
  assert.equal(generate.status, 0, generate.stderr);
});
