// ARCHITECTURE: the model checks — schema, trace links, generated blocks, matrix,
// graph, cross-layer X coverage, stale rows and symbol resolution — shared by the
// lints and the CLI.
// Wiring: lints/kb-schema|kb-trace|kb-generated|kb-matrix|kb-graph|kb-cross-layer|
// kb-stale|kb-symbols; cli.mjs trace; test/model.test.mjs.
// Order: each function reads the repo; none writes.
// Invariants: a finding is `{ file, line, message }`; a repo without model data
// skips; paths come from the config, never from a literal.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { readCodemap } from "../lib/parse-codemap.mjs";
import { loadModels } from "./load.mjs";
import { regenerate, renderGraph, renderMatrix } from "./generate.mjs";

const finding = (file, line, message) => ({ file, line: Math.max(1, line), message });

/** 1. Every record matches the schema, its id names its section, and the trace formats hold. */
export function schemaFindings(model) {
  const { docs, schema, config } = model;
  const out = [];
  const at = (doc, id, message) => finding(doc.yamlRel, doc.lineOfId.get(id) ?? 1, message);
  const kinds = schema.$defs.section.properties.kind.enum;
  const relationTypes = schema.$defs.relation.properties.type.enum;
  const idPattern = new RegExp(schema.$defs.id.pattern);
  const targetPattern = new RegExp(schema.$defs.relation.properties.target.pattern);
  const traceTest = new RegExp(schema.$defs.traceTest.pattern);
  const traceTag = new Set(schema.$defs.traceTag.enum);
  const traceDecision = new RegExp(schema.$defs.traceDecision.pattern);
  const traceVerified = new RegExp(schema.$defs.traceVerified.pattern);
  const required = {
    state: schema.$defs.stateRow.required,
    entity: schema.$defs.entityRow.required,
    invariant: schema.$defs.invariantRow.required,
    test_pin: schema.$defs.testPinRow.required,
  };
  const allowed = {
    state: Object.keys(schema.$defs.stateRow.properties),
    entity: Object.keys(schema.$defs.entityRow.properties),
    invariant: Object.keys(schema.$defs.invariantRow.properties),
    test_pin: Object.keys(schema.$defs.testPinRow.properties),
  };
  const allIds = new Set();
  for (const doc of docs) for (const section of doc.doc.sections ?? []) for (const row of section.rows ?? []) if (typeof row.id === "string") allIds.add(row.id);
  const known = (target) => {
    if (target.startsWith("KB-")) return allIds.has(target);
    const [layer, n] = target.split(":");
    if (!config.layers.includes(layer)) return false;
    const sections = docs.filter((doc) => doc.layer === layer).flatMap((doc) => doc.doc.sections.map((section) => section.n));
    return sections.some((section) => section === n || (!n.includes(".") && section.startsWith(`${n}.`)));
  };

  const ids = new Set();
  for (const doc of docs) {
    if (doc.doc.v !== 1) out.push(at(doc, null, `v must be 1, got ${JSON.stringify(doc.doc.v)}`));
    if (typeof doc.doc.layer !== "string" || !new RegExp(schema.properties.layer.pattern).test(doc.doc.layer)) out.push(at(doc, null, `bad layer ${JSON.stringify(doc.doc.layer)}`));
    if (doc.doc.layer !== doc.layer) out.push(at(doc, null, `layer ${JSON.stringify(doc.doc.layer)} does not match ${doc.layer}`));
    if (!Array.isArray(doc.doc.sections) || doc.doc.sections.length === 0) out.push(at(doc, null, "sections must be a non-empty array"));
    const seen = new Set();
    for (const section of doc.doc.sections ?? []) {
      if (!kinds.includes(section.kind)) out.push(at(doc, null, `§${section.n}: unknown kind ${JSON.stringify(section.kind)}`));
      if (seen.has(section.n)) out.push(at(doc, null, `§${section.n}: duplicate section`));
      seen.add(section.n);
      if (typeof section.title !== "string" || section.title.length === 0) out.push(at(doc, null, `§${section.n}: title is empty`));
      if (!Array.isArray(section.rows) || section.rows.length === 0) out.push(at(doc, null, `§${section.n}: rows is empty`));
      const expected = section.kind === "test_pin" ? `KB-${doc.layer}-${section.n.replace(/\.pins$/, "")}-pin-` : `KB-${doc.layer}-${section.n}-`;
      for (const [index, row] of (section.rows ?? []).entries()) {
        const where = `${section.n} row ${index + 1}`;
        if (typeof row.id !== "string" || !idPattern.test(row.id)) out.push(at(doc, null, `${where}: bad id ${JSON.stringify(row.id)}`));
        else if (!row.id.startsWith(`KB-${doc.layer}-`)) out.push(at(doc, row.id, `${where}: id layer does not match ${doc.layer}`));
        else if (!row.id.startsWith(expected)) out.push(at(doc, row.id, `${where}: id ${row.id} does not name §${section.n} (expected ${expected}…)`));
        else if (ids.has(row.id)) out.push(at(doc, row.id, `${where}: duplicate id ${row.id}`));
        else ids.add(row.id);
        for (const field of required[section.kind] ?? []) {
          const value = row[field];
          if (value === undefined || value === null) out.push(at(doc, row.id ?? null, `${where}: missing ${field}`));
          else if (field !== "class" && typeof value !== "string") out.push(at(doc, row.id ?? null, `${where}: ${field} must be a string`));
          else if (typeof value === "string" && value.length === 0) out.push(at(doc, row.id ?? null, `${where}: ${field} is empty`));
        }
        for (const field of Object.keys(row)) if (!(allowed[section.kind] ?? []).includes(field)) out.push(at(doc, row.id ?? null, `${where}: unknown field ${field}`));
        if (section.kind === "state" && !["S", "B", "X"].includes(row.class)) out.push(at(doc, row.id ?? null, `${where}: class must be S|B|X`));
        if (typeof row.test === "string" && !traceTest.test(row.test)) out.push(at(doc, row.id ?? null, `${where}: bad test ${JSON.stringify(row.test)}`));
        if (!traceTag.has(row.tag)) out.push(at(doc, row.id ?? null, `${where}: tag must be @invariant or —`));
        if (typeof row.decision === "string" && !traceDecision.test(row.decision)) out.push(at(doc, row.id ?? null, `${where}: bad decision ${JSON.stringify(row.decision)}`));
        if (typeof row.verified === "string" && !traceVerified.test(row.verified)) out.push(at(doc, row.id ?? null, `${where}: bad verified ${JSON.stringify(row.verified)}`));
        for (const relation of row.relations ?? []) {
          if (!relationTypes.includes(relation.type)) out.push(at(doc, row.id ?? null, `${where}: relation type ${JSON.stringify(relation.type)}`));
          if (typeof relation.target !== "string" || !targetPattern.test(relation.target)) out.push(at(doc, row.id ?? null, `${where}: target ${JSON.stringify(relation.target)} is not layer:§ or a KB row ID`));
          else if (!known(relation.target)) out.push(at(doc, row.id ?? null, `${where}: target ${relation.target} is not a known section or row`));
          if (relation.note !== undefined && (typeof relation.note !== "string" || relation.note.length === 0)) out.push(at(doc, row.id ?? null, `${where}: relation note must be a non-empty string`));
        }
      }
    }
  }
  return out;
}

/** 2. Every row's trace links resolve: test file/name, D#, and the code tag join. */
export function traceFindings(model) {
  const out = [];
  const decisionsPath = path.join(model.root, "agents/decisions.md");
  const decisions = existsSync(decisionsPath) ? readFileSync(decisionsPath, "utf8") : "";
  const hasDecision = (id) => new RegExp(`^## ${id}\\b`, "m").test(decisions);
  let codemap;
  try { codemap = readCodemap(model.root, model.config); } catch { codemap = { files: new Map(), symbols: [] }; }
  const byName = new Map(codemap.symbols.map((symbol) => [symbol.name, symbol]));
  const testNameIn = (file, name) => {
    try { return new RegExp(`\\btest\\(\\s*["']${name}["']`).test(readFileSync(file, "utf8")); } catch { return false; }
  };
  for (const doc of model.docs) {
    const at = (id, message) => finding(doc.yamlRel, doc.lineOfId.get(id) ?? 1, message);
    for (const section of doc.doc.sections ?? []) {
      for (const row of section.rows ?? []) {
        if (typeof row.test === "string" && row.test !== "—" && !row.test.startsWith("land")) {
          for (const ref of row.test.split(", ")) {
            const match = /^test\/(.+?)(?:::([A-Za-z0-9_]+))?$/.exec(ref);
            if (!match) { out.push(at(row.id, `bad test ref ${JSON.stringify(ref)}`)); continue; }
            const file = path.join(model.root, "test", match[1]);
            if (!existsSync(file)) { out.push(at(row.id, `test file test/${match[1]} does not exist`)); continue; }
            if (match[2] && !testNameIn(file, match[2])) out.push(at(row.id, `test/${match[1]} has no test named ${match[2]}`));
          }
        }
        if (row.decision !== "—" && !hasDecision(row.decision)) out.push(at(row.id, `decision ${row.decision} is not in agents/decisions.md`));
        if (section.kind !== "invariant") continue;
        const symbol = byName.get(row.symbol);
        const tag = symbol?.tags.find((item) => item.tag === "@invariant");
        if (row.tag === "@invariant") {
          if (!symbol) out.push(at(row.id, `symbol ${row.symbol} is not in the codemap`));
          else if (!tag) out.push(at(row.id, `symbol ${row.symbol} has no @invariant tag in the codemap`));
          else {
            const pin = /\(test:\s*([A-Za-z0-9_]+)\)/.exec(tag.text)?.[1];
            const lands = /\(test lands ([^)]+)\)/.exec(tag.text)?.[1];
            const rowName = row.test === "—" ? undefined : row.test.split("::")[1];
            if (pin && rowName && pin !== rowName) out.push(at(row.id, `row test pin ${rowName} disagrees with the code's ${pin}`));
            if (pin && !rowName && !/^land/.test(row.test ?? "")) out.push(at(row.id, `row has no test pin but the code's tag names ${pin}`));
            if (lands && !/^land/.test(row.test ?? "")) out.push(at(row.id, `row does not record the code's deferral (${lands})`));
          }
        } else if (tag) out.push(at(row.id, `row says tag — but ${row.symbol} carries @invariant`));
      }
    }
  }
  return out;
}

/** 3. The marked blocks in each layer's model file equal its YAML render. */
export function generatedFindings(model) {
  const out = [];
  for (const doc of model.docs) {
    if (doc.markdown === undefined) { out.push(finding(doc.markdownRel, 1, "generated file is missing")); continue; }
    try {
      if (regenerate(doc.markdown, doc.doc) !== doc.markdown) out.push(finding(doc.markdownRel, 1, "generated blocks are stale — run: modev generate --write"));
    } catch (error) { out.push(finding(doc.markdownRel, 1, error.message)); }
  }
  return out;
}

/** 4. agents/KB-TRACE.md is the matrix rendered from the models. */
export function matrixFindings(model) {
  const rel = model.config.model.matrix;
  const full = path.join(model.root, rel);
  if (!existsSync(full)) return [finding(rel, 1, "the matrix is missing — run: modev generate --write")];
  let codemap;
  try { codemap = readCodemap(model.root, model.config); } catch { codemap = { files: new Map(), symbols: [] }; }
  let expected;
  try { expected = renderMatrix(model.docs, codemap, model.config); } catch (error) { return [finding(rel, 1, error.message)]; }
  if (readFileSync(full, "utf8") !== expected) return [finding(rel, 1, "the matrix is stale — run: modev generate --write")];
  return [];
}

/** 5. agents/KB-GRAPH.json is the graph rendered from the models. */
export function graphFindings(model) {
  const rel = model.config.model.graph;
  const full = path.join(model.root, rel);
  if (!existsSync(full)) return [finding(rel, 1, "the graph is missing — run: modev generate --write")];
  let expected;
  try { expected = `${JSON.stringify(renderGraph(model.docs), null, 2)}\n`; } catch (error) { return [finding(rel, 1, error.message)]; }
  if (readFileSync(full, "utf8") !== expected) return [finding(rel, 1, "the graph is stale — run: modev generate --write")];
  return [];
}

/** 6. Every X row names at least one relation whose target is in another layer. */
export function crossLayerFindings(model) {
  const out = [];
  for (const doc of model.docs) {
    for (const section of doc.doc.sections ?? []) {
      for (const row of section.rows ?? []) {
        if (row.class !== "X") continue;
        const cross = (row.relations ?? []).some((relation) => {
          const layer = relation.target.startsWith("KB-") ? relation.target.split("-")[1] : relation.target.split(":")[0];
          return layer !== doc.layer;
        });
        if (!cross) out.push(finding(doc.yamlRel, doc.lineOfId.get(row.id) ?? 1, `${row.id} is an X row with no cross-layer relation`));
      }
    }
  }
  return out;
}

/** 7. A row's `verified` date is inside the 120-day window. */
export function staleFindings(model, now = Date.now()) {
  const out = [];
  for (const doc of model.docs) {
    for (const section of doc.doc.sections) {
      for (const row of section.rows) {
        const match = /^(\d{4}-\d{2}-\d{2})/.exec(row.verified ?? "");
        if (!match) continue;
        const at = Date.parse(`${match[1]}T00:00:00Z`);
        if (Number.isNaN(at)) continue;
        const days = Math.floor((now - at) / 86_400_000);
        if (days > 120) out.push({ file: doc.yamlRel, line: doc.lineOfId.get(row.id) ?? 1, message: `${row.id}: verified ${days} days ago (> 120); re-read the row` });
      }
    }
  }
  return out;
}

/** 8. An invariant row's symbol resolves and its file exists under the layer root. */
export function symbolFindings(model) {
  let codemap;
  try { codemap = readCodemap(model.root, model.config); } catch { return []; }
  const names = new Set(codemap.symbols.map((symbol) => symbol.name));
  const out = [];
  for (const doc of model.docs) {
    const rootDir = model.config.model.roots[doc.layer];
    for (const section of doc.doc.sections) {
      if (section.kind !== "invariant") continue;
      for (const row of section.rows) {
        const rootName = String(row.symbol).split(".")[0];
        if (!names.has(rootName)) out.push({ file: doc.yamlRel, line: doc.lineOfId.get(row.id) ?? 1, message: `${row.id}: symbol ${row.symbol} does not resolve in the codemap` });
        if (row.file && rootDir) {
          const rel = path.join(rootDir, row.file);
          if (!existsSync(path.join(model.root, rel))) out.push({ file: doc.yamlRel, line: doc.lineOfId.get(row.id) ?? 1, message: `${row.id}: file ${rel} does not exist` });
        }
      }
    }
  }
  return out;
}

/** Load the model or return undefined (the lints' common guard). */
export function load(root, config) {
  return loadModels(root, config);
}
