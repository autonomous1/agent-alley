// ARCHITECTURE: the entry map is only useful if it is complete and its line
// budgets are true. One failure mode: the map does not account for a KB file.
// Wiring: lints/kb-index.mjs; modev.config.json (the layer files + the views);
// agents/KB-INDEX.md (the map itself).
// Invariants: the budget is the file's current line count; every layer half and
// view is linked with a description; the three recipes name a § section.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const RECIPES = ["Adding a state field", "Adding a wire frame", "Adding a bot goal"];
const finding = (line, message) => ({ file: "KB-INDEX.md", line: Math.max(1, line), message });

function normalize(target) {
  return target.startsWith("agents/") ? target : `agents/${target}`;
}

export function indexFindings(root, config) {
  const indexRel = config.model.index;
  const indexFull = path.join(root, indexRel);
  if (!existsSync(indexFull)) return [];
  const text = readFileSync(indexFull, "utf8");
  const lines = text.split("\n");
  const count = lines.length - 1;
  const out = [];
  if (count > config.maxLines) out.push(finding(config.maxLines + 1, `${count} lines > ${config.maxLines}`));
  if (lines.filter((line) => /^# [^#]/.test(line)).length !== 1) out.push(finding(1, "the entry map must have exactly one H1"));
  if (lines.filter((line) => /^> \S/.test(line)).length === 0) out.push(finding(1, "the entry map has no blockquote summary"));

  const required = new Set();
  for (const layer of config.layers) {
    required.add(`agents/${layer}-flow.md`);
    required.add(config.modelFiles[layer]);
  }
  for (const view of config.model.views) required.add(view);

  const rows = new Map();
  lines.forEach((line, index) => {
    if (!line.startsWith("|")) return;
    const cells = line.replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
    if (cells.length !== 4) return;
    const link = /\[[^\]]*\]\(([^)]+)\)/.exec(cells[1]);
    if (!link) return;
    rows.set(normalize(link[1]), { line: index + 1, lines: Number(cells[2]), description: cells[3] });
  });
  for (const rel of required) {
    const row = rows.get(rel);
    if (!row) { out.push(finding(1, `${rel} is not linked from the entry map`)); continue; }
    if (!existsSync(path.join(root, rel))) { out.push(finding(row.line, `${rel} is linked but does not exist`)); continue; }
    const actual = readFileSync(path.join(root, rel), "utf8").split("\n").length - 1;
    if (!Number.isFinite(row.lines) || row.lines !== actual) out.push(finding(row.line, `${rel}: budget ${row.lines} != ${actual} current lines`));
    if (row.description.length === 0) out.push(finding(row.line, `${rel}: no one-line description`));
  }
  for (const recipe of RECIPES) {
    const start = lines.findIndex((line) => /^### /.test(line) && line.toLowerCase().includes(recipe.toLowerCase()));
    if (start < 0) { out.push(finding(1, `task recipe "${recipe}" is missing`)); continue; }
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) if (/^#{2,3} /.test(lines[i])) { end = i; break; }
    if (!lines.slice(start + 1, end).some((line) => /§\d/.test(line))) out.push(finding(start + 1, `task recipe "${recipe}" names no § section`));
  }
  return out;
}
