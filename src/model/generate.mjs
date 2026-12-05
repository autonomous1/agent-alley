// ARCHITECTURE: the model generator — renders the layer YAMLs into the marked
// blocks of agents/<layer>-model.md and writes agents/KB-TRACE.md and
// agents/KB-GRAPH.json, so the tables and the graph cannot drift from the data.
// Wiring: cli.mjs (`generate`), checks.mjs, lints/kb-generated|kb-matrix|kb-graph.
// Order: parse the YAML, replace each marker block, then render the matrix and
// the graph; a missing marker/file is an error, not a silent skip.
// Invariants: a block is a pure function of its YAML; prose between blocks is
// never touched; a table cell escapes `|`; the output paths come from the config.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readCodemap } from "../lib/parse-codemap.mjs";
import { loadModels } from "./load.mjs";

const STATE_COLUMNS = ["tag", "state", "container / owner", "element type", "key → value", "written by", "lifetime"];
const ENTITY_COLUMNS = ["entity", "shared factory / type", "host container", "client copy", "test"];

function cell(value) {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** Render one row set to its Markdown block (no markers). */
export function renderBlock(section) {
  const lines = [];
  if (section.kind === "invariant") {
    lines.push("| ID | symbol | statement | test | tag | D# | verified |");
    lines.push("|---|---|---|---|---|---|---|");
    for (const row of section.rows) {
      const statement = String(row.statement).replace(/\.$/, "");
      lines.push(
        `| ${cell(row.id)} | \`${row.symbol}\` | ${cell(statement)} | ${cell(row.test)} | ${cell(row.tag)} | ${cell(row.decision)} | ${cell(row.verified)} |`,
      );
    }
    return lines.join("\n");
  }
  if (section.kind === "test_pin") {
    lines.push("| ID | Convention | Test pins the pair | verified |");
    lines.push("|---|---|---|---|");
    for (const row of section.rows) {
      lines.push(`| ${cell(row.id)} | ${cell(row.convention)} | ${cell(row.pinned)} | ${cell(row.verified)} |`);
    }
    return lines.join("\n");
  }
  if (section.kind === "state") {
    lines.push(`| ID | ${STATE_COLUMNS.join(" | ")} |`);
    lines.push("|---|---|---|---|---|---|---|---|");
    for (const row of section.rows) {
      lines.push(
        `| ${cell(row.id)} | ${cell(row.class)} | ${cell(row.state)} | ${cell(row.owner)} | ${cell(row.element)} | ${cell(row.keyValue)} | ${cell(row.writer)} | ${cell(row.lifetime)} |`,
      );
    }
    return lines.join("\n");
  }
  if (section.kind === "entity") {
    lines.push(`| ID | ${ENTITY_COLUMNS.join(" | ")} |`);
    lines.push("|---|---|---|---|---|---|");
    for (const row of section.rows) {
      lines.push(
        `| ${cell(row.id)} | ${cell(row.entity)} | ${cell(row.factory)} | ${cell(row.hostContainer)} | ${cell(row.clientCopy)} | ${cell(row.test)} |`,
      );
    }
    return lines.join("\n");
  }
  throw new Error(`generate: unknown section kind ${section.kind} (${section.n})`);
}

/** Every section key a Markdown file must carry a marker for. */
export function sectionKeys(doc) {
  return doc.sections.map((section) => `${doc.layer}.${section.n}`);
}

/** Replace the content between each marker pair. */
export function regenerate(markdown, doc) {
  let out = markdown;
  for (const section of doc.sections) {
    const key = `${doc.layer}.${section.n}`;
    const begin = `<!-- generated: ${key} -->`;
    const end = "<!-- /generated -->";
    const start = out.indexOf(begin);
    if (start < 0) throw new Error(`generate: missing marker ${begin}`);
    const finish = out.indexOf(end, start);
    if (finish < 0) throw new Error(`generate: missing end marker after ${begin}`);
    out = out.slice(0, start + begin.length) + "\n" + renderBlock(section) + "\n" + out.slice(finish);
  }
  return out;
}

/** The codemap is optional in a fixture; an absent map means no gap rows. */
function loadCodemap(root, config) {
  try {
    return readCodemap(root, config);
  } catch {
    return { files: new Map(), symbols: [] };
  }
}

function pinOf(symbol) {
  const tag = symbol.tags.find((item) => item.tag === "@invariant");
  if (!tag) return "—";
  const test = /\(test:\s*([A-Za-z0-9_]+)\)/.exec(tag.text)?.[1];
  if (test) return test;
  const lands = /\(test lands ([^)]+)\)/.exec(tag.text)?.[1];
  return lands ? `lands ${lands}` : "—";
}

/** Render the traceability matrix from the docs + the codemap. */
export function renderMatrix(docs, codemap, config) {
  const rows = docs.flatMap((entry) =>
    entry.doc.sections.flatMap((section) =>
      section.rows.map((row) => ({ ...row, layer: entry.layer, section: section.n, kind: section.kind })),
    ),
  );
  const invariants = rows.filter((row) => row.kind === "invariant");
  const tagged = rows.filter((row) => row.tag === "@invariant");
  const tested = rows.filter((row) => row.test && row.test !== "—" && !/^land/.test(row.test));
  const deferred = rows.filter((row) => /^land/.test(row.test ?? ""));
  const decided = rows.filter((row) => row.decision !== "—");
  const verified = rows.filter((row) => row.verified !== "—");
  const rowText = rows.map((row) => JSON.stringify(row)).join("\n");
  const covered = (name) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(rowText);
  const gaps = (codemap.symbols ?? []).filter(
    (symbol) => symbol.tags.some((tag) => tag.tag === "@invariant") && !covered(symbol.name),
  );
  const lines = [
    "# KB traceability matrix",
    "",
    "Generated by `modev generate --write` from",
    `\`${config.model.dataDir}/*.yaml\` plus \`${config.codemap.out}\`. Do not edit by hand:`,
    "`kb-matrix` fails when this file is stale. A tagged symbol is covered when any",
    "KB row names it.",
    "",
    `**Summary:** ${rows.length} rows (${invariants.length} invariants); ${tagged.length} tagged; ${tested.length} tested; ${deferred.length} deferred; ${decided.length} decided; ${verified.length} verified; ${gaps.length} code \`@invariant\` tags without a KB row.`,
    "",
    "## Invariant rows",
    "",
    "| ID | layer § | symbol | file | @invariant | test | D# | verified |",
    "|---|---|---|---|---|---|---|---|",
    ...invariants.map(
      (row) =>
        `| ${cell(row.id)} | ${cell(`${row.layer} §${row.section}`)} | \`${row.symbol}\` | ${cell(row.file)} | ${cell(row.tag)} | ${cell(row.test)} | ${cell(row.decision)} | ${cell(row.verified)} |`,
    ),
    "",
    "## Gaps — code `@invariant` tags with no KB row",
    "",
  ];
  if (gaps.length === 0) lines.push("Every code `@invariant` tag has a KB row.");
  else {
    lines.push("| symbol | file | test pin |");
    lines.push("|---|---|---|");
    for (const symbol of gaps) lines.push(`| \`${symbol.name}\` | ${cell(symbol.file)} | ${cell(pinOf(symbol))} |`);
  }
  lines.push("");
  return lines.join("\n");
}

/** A section's `**Owns:**` line; a subsection inherits its chapter's. */
function ownsFor(markdown, n) {
  if (!markdown) return "";
  const lines = markdown.split("\n");
  const heading = new RegExp(`^#{2,3} ${n.replace(/\./g, "\\.")}(?:\\.|\\s)`);
  const start = lines.findIndex((line) => heading.test(line));
  if (start < 0) return "";
  for (let i = start + 1; i < lines.length && !/^#{2,3} /.test(lines[i]); i++) {
    const match = /^\*\*Owns:\*\*\s*(.*)$/.exec(lines[i]);
    if (match) return match[1].trim();
  }
  return "";
}

function ownsOf(markdown, n) {
  const direct = ownsFor(markdown, n);
  if (direct) return direct;
  const parent = n.split(".")[0];
  return parent === n ? "" : ownsFor(markdown, parent);
}

/** Render the typed graph: nodes, section summaries and edges. */
export function renderGraph(docs) {
  const nodes = [];
  const sections = [];
  const edges = [];
  for (const entry of docs) {
    for (const section of entry.doc.sections) {
      const counts = { S: 0, B: 0, X: 0 };
      const invariants = [];
      let edgeCount = 0;
      for (const row of section.rows) {
        if (row.class) counts[row.class] += 1;
        if (section.kind === "invariant") invariants.push(row.id);
        nodes.push({
          id: row.id,
          layer: entry.layer,
          section: section.n,
          kind: section.kind,
          symbol: row.symbol ?? row.entity ?? row.state ?? row.convention ?? null,
          class: row.class ?? null,
          file: row.file ?? null,
        });
        for (const relation of row.relations ?? []) {
          const targetLayer = relation.target.startsWith("KB-") ? relation.target.split("-")[1] : relation.target.split(":")[0];
          edges.push({
            from: row.id,
            to: relation.target,
            type: relation.type,
            note: relation.note ?? "",
            crossLayer: targetLayer !== entry.layer,
          });
          edgeCount += 1;
        }
      }
      sections.push({ layer: entry.layer, n: section.n, title: section.title, owns: ownsOf(entry.markdown, section.n), counts, invariants, edges: edgeCount });
    }
  }
  return { v: 1, nodes, sections, edges };
}

/** Check or write every generated file; returns the stale paths (empty = current). */
export function runGenerate({ root, config, write = false, log = () => {} } = {}) {
  const model = loadModels(root, config);
  if (!model) throw new Error("generate: no model data — expected " + config.model.dataDir + "/<layer>-model.yaml");
  const stale = [];
  for (const doc of model.docs) {
    if (doc.markdown === undefined) {
      stale.push(doc.markdownRel);
      continue;
    }
    const after = regenerate(doc.markdown, doc.doc);
    if (write) {
      if (after !== doc.markdown) writeFileSync(path.join(root, doc.markdownRel), after);
      log(`generate: wrote ${sectionKeys(doc.doc).length} blocks to ${doc.markdownRel}`);
    } else if (after !== doc.markdown) stale.push(doc.markdownRel);
  }
  const codemap = loadCodemap(root, config);
  const matrix = renderMatrix(model.docs, codemap, config);
  const matrixPath = path.join(root, config.model.matrix);
  const currentMatrix = existsSync(matrixPath) ? readFileSync(matrixPath, "utf8") : undefined;
  if (write) {
    if (currentMatrix !== matrix) writeFileSync(matrixPath, matrix);
    log(`generate: wrote ${config.model.matrix}`);
  } else if (currentMatrix !== matrix) stale.push(config.model.matrix);
  const graph = `${JSON.stringify(renderGraph(model.docs), null, 2)}\n`;
  const graphPath = path.join(root, config.model.graph);
  const currentGraph = existsSync(graphPath) ? readFileSync(graphPath, "utf8") : undefined;
  if (write) {
    if (currentGraph !== graph) writeFileSync(graphPath, graph);
    log(`generate: wrote ${config.model.graph}`);
  } else if (currentGraph !== graph) stale.push(config.model.graph);
  return stale;
}
