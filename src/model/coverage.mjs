// ARCHITECTURE: the coverage/staleness/health computations — the codemap's
// exported symbols joined to the graph's row symbols via the config's layer roots,
// the tag coverage, the stale rows, the line budgets and the ratchet baseline.
// Wiring: lints/kb-coverage|kb-stale|kb-symbols; check.mjs (health); cli.mjs
// coverage; test/model.test.mjs.
// Invariants: coverage is per-layer through `model.roots`; a repo without roots
// has no coverage (the feature is opt-in); the baseline is written only by the CLI.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadIndex } from "../lib/index.mjs";
import { loadModels } from "./load.mjs";

export const WINDOW_DAYS = 120;
const finding = (file, line, message) => ({ file, line: Math.max(1, line), message });

function lineCount(root, rel) {
  return readFileSync(path.join(root, rel), "utf8").split("\n").length - 1;
}

function layerOfFile(file, roots) {
  for (const [layer, rootDir] of Object.entries(roots)) {
    const prefix = rootDir.endsWith("/") ? rootDir : `${rootDir}/`;
    if (file.startsWith(prefix)) return layer;
  }
  return undefined;
}

/** The coverage, tag, stale, budget and health numbers, or undefined when absent. */
export function computeCoverage(root, config) {
  const model = loadModels(root, config);
  if (!model) return undefined;
  const roots = config.model.roots;
  if (Object.keys(roots).length === 0) return undefined;
  let index;
  try { index = loadIndex(root, config); } catch { return undefined; }
  if (!index.graph || !index.codemap) return undefined;

  const rowsByLayer = Object.fromEntries(config.layers.map((layer) => [layer, new Set()]));
  for (const node of index.graph.nodes ?? []) {
    if (node.symbol && rowsByLayer[node.layer]) rowsByLayer[node.layer].add(node.symbol);
  }
  const totals = Object.fromEntries(config.layers.map((layer) => [layer, 0]));
  const coveredByLayer = Object.fromEntries(config.layers.map((layer) => [layer, []]));
  const uncoveredByLayer = Object.fromEntries(config.layers.map((layer) => [layer, []]));
  for (const symbol of index.codemap.symbols) {
    if (symbol.local) continue;
    const layer = layerOfFile(symbol.file, roots);
    if (!layer) continue;
    totals[layer] += 1;
    if (rowsByLayer[layer].has(symbol.name)) coveredByLayer[layer].push(symbol.name);
    else uncoveredByLayer[layer].push(symbol.name);
  }
  const layers = {};
  for (const layer of config.layers) {
    if (!roots[layer]) continue;
    layers[layer] = { exports: totals[layer], covered: coveredByLayer[layer].length, uncovered: uncoveredByLayer[layer].sort() };
  }

  const rowText = model.docs.flatMap((doc) => doc.doc.sections.flatMap((section) => section.rows.map((row) => JSON.stringify(row)))).join("\n");
  const tags = index.codemap.symbols.filter((symbol) => symbol.tags.some((tag) => tag.tag === "@invariant"));
  const tagCovered = tags.filter((symbol) => new RegExp(`\\b${symbol.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(rowText));
  const tagUncovered = tags.filter((symbol) => !tagCovered.includes(symbol));

  let rows = 0;
  let staleRows = 0;
  const now = Date.now();
  for (const doc of model.docs) {
    for (const section of doc.doc.sections) {
      for (const row of section.rows) {
        rows += 1;
        const match = /^(\d{4}-\d{2}-\d{2})/.exec(row.verified ?? "");
        if (!match) continue;
        const at = Date.parse(`${match[1]}T00:00:00Z`);
        if (!Number.isNaN(at) && Math.floor((now - at) / 86_400_000) > WINDOW_DAYS) staleRows += 1;
      }
    }
  }

  const files = new Set();
  for (const layer of config.layers) {
    files.add(`agents/${layer}-flow.md`);
    if (config.modelFiles[layer]) files.add(config.modelFiles[layer]);
  }
  for (const view of config.model.views) files.add(view);
  let worst = null;
  let nearCap = 0;
  for (const file of files) {
    if (!existsSync(path.join(root, file))) continue;
    const lines = lineCount(root, file);
    if (!worst || lines > worst.lines) worst = { file, lines, cap: config.maxLines, free: config.maxLines - lines };
    if (lines / config.maxLines >= 0.82) nearCap += 1;
  }

  const exportsTotal = Object.values(layers).reduce((sum, layer) => sum + layer.exports, 0);
  const coveredTotal = Object.values(layers).reduce((sum, layer) => sum + layer.covered, 0);
  return {
    layers,
    tags: { total: tags.length, covered: tagCovered.length, uncovered: tagUncovered.map((symbol) => symbol.name).sort() },
    taggedRows: model.docs.reduce((sum, doc) => sum + doc.doc.sections.reduce((n, section) => n + section.rows.filter((row) => row.tag === "@invariant").length, 0), 0),
    rows,
    staleRows,
    worst,
    nearCap,
    exportsTotal,
    coveredTotal,
    percent: exportsTotal === 0 ? 0 : Number(((coveredTotal / exportsTotal) * 100).toFixed(1)),
  };
}

/** The one-line health summary. */
export function healthLine(coverage) {
  const worst = coverage.worst
    ? `worst ${coverage.worst.file.replace(/^agents\//, "").replace(/\.md$/, "")} ${coverage.worst.lines}/${coverage.worst.cap} (${coverage.worst.free} free)`
    : "worst —";
  return `modev: KB health — ${coverage.coveredTotal}/${coverage.exportsTotal} exports (${coverage.percent}%), ${coverage.taggedRows} tagged rows / ${coverage.tags.uncovered.length} tag gaps, ${coverage.staleRows} stale rows, ${worst}, ${coverage.nearCap} near the cap`;
}

/** The committed ratchet: the allowed gaps per layer + the tag numbers. */
export function baselineData(coverage, verifiedAt) {
  const layers = {};
  for (const [layer, data] of Object.entries(coverage.layers)) layers[layer] = { exports: data.exports, covered: data.covered, uncovered: data.uncovered };
  return { v: 1, verifiedAt, layers, tags: { total: coverage.tags.total, covered: coverage.tags.covered, taggedRows: coverage.taggedRows, uncovered: coverage.tags.uncovered } };
}

export function readBaseline(root, config) {
  const file = path.join(root, config.model.baseline);
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, "utf8"));
}

export function writeBaseline(root, config, coverage, verifiedAt) {
  const data = baselineData(coverage, verifiedAt);
  writeFileSync(path.join(root, config.model.baseline), `${JSON.stringify(data, null, 2)}\n`);
  return data;
}

/** The ratchet: a current uncovered export outside the baseline's set is a new gap. */
export function coverageFindings(root, config) {
  const coverage = computeCoverage(root, config);
  if (!coverage) return [];
  const baseline = readBaseline(root, config);
  if (!baseline) return [finding(config.model.baseline, 1, "the coverage baseline is missing — run: modev coverage --write")];
  const out = [];
  for (const [layer, current] of Object.entries(coverage.layers)) {
    const base = baseline.layers?.[layer];
    if (!base) { out.push(finding(config.model.baseline, 1, `${layer}: the baseline has no layer`)); continue; }
    const allowed = new Set(base.uncovered ?? []);
    const gaps = current.uncovered.filter((name) => !allowed.has(name));
    if (gaps.length > 0) {
      const shown = gaps.slice(0, 6).join(", ") + (gaps.length > 6 ? " …" : "");
      out.push(finding(config.model.baseline, 1, `${layer}: ${gaps.length} uncovered export(s) outside the baseline: ${shown}`));
    }
  }
  return out;
}
